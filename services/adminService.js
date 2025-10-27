"use strict";

const mongoose = require("mongoose");
const mariaDb = require("../models/mariadb");
const logger = require("../utils/logger");
const { AuctionItem } = require("../models/mongo");
const authService = require("./authService");

const paginate = (page, pageSize, maxSize = 50) => {
  const limit = Math.min(Math.max(Number(pageSize) || 20, 1), maxSize);
  const currentPage = Math.max(Number(page) || 1, 1);
  const offset = (currentPage - 1) * limit;
  return { limit, currentPage, offset };
};

const CATEGORY_DISPLAY = Object.freeze({
  USER_CONDUCT: "USER_CONDUCT",
  CONTENT: "CONTENT",
  FRAUD: "FRAUD",
  OTHER: "OTHER",
});

const ALLOWED_CATEGORIES = new Set(Object.values(CATEGORY_DISPLAY));

const normaliseCategory = (category = "OTHER") => {
  const candidate = String(category || "OTHER").trim().toUpperCase();
  if (ALLOWED_CATEGORIES.has(candidate)) {
    return candidate;
  }
  return CATEGORY_DISPLAY.OTHER;
};

const resolveNicknameToUser = async (nickname) => {
  const trimmed = typeof nickname === "string" ? nickname.trim() : "";
  if (!trimmed) {
    return { userId: null, nickname: null };
  }

  const rows = await mariaDb.query(
    `SELECT id, nickname
     FROM users
     WHERE nickname = ?
     LIMIT 1`,
    [trimmed]
  );

  const user = rows[0];
  if (!user) {
    const error = new Error("Target nickname not found");
    error.status = 404;
    throw error;
  }
  return { userId: Number(user.id), nickname: user.nickname };
};

const resolveAuctionReference = async (auctionId) => {
  const trimmed = typeof auctionId === "string" ? auctionId.trim() : "";
  if (!trimmed) {
    return { auctionId: null, auction: null };
  }
  if (!mongoose.Types.ObjectId.isValid(trimmed)) {
    const error = new Error("Invalid auctionId supplied");
    error.status = 400;
    throw error;
  }
  const auction = await AuctionItem.findById(trimmed)
    .select({
      title: 1,
      status: 1,
      sellerNickname: 1,
      sellerUserId: 1,
    })
    .lean();
  if (!auction) {
    const error = new Error("Auction not found");
    error.status = 404;
    throw error;
  }
  return {
    auctionId: auction._id.toString(),
    auction,
  };
};

const listReports = async (page = 1, pageSize = 20) => {
  const { limit, currentPage, offset } = paginate(page, pageSize, 50);

  const [rows, totalRows] = await Promise.all([
    mariaDb.query(
      `SELECT r.id,
              r.reporter_user_id,
              reporter.nickname AS reporter_nickname,
              r.reported_user_id,
              reported.nickname AS reported_nickname,
              r.target_nickname,
              r.auction_mongo_id,
              r.category,
              r.description,
              r.status,
              r.resolution,
              r.created_at,
              r.updated_at,
              r.resolved_by,
              resolver.nickname AS resolved_by_nickname,
              r.resolved_at
       FROM reports r
       LEFT JOIN users reporter ON reporter.id = r.reporter_user_id
       LEFT JOIN users reported ON reported.id = r.reported_user_id
       LEFT JOIN users resolver ON resolver.id = r.resolved_by
       ORDER BY r.created_at DESC
       LIMIT ? OFFSET ?`,
      [limit, offset]
    ),
    mariaDb.query("SELECT COUNT(1) AS total FROM reports"),
  ]);

  const total = totalRows[0]?.total || 0;

  const auctionIds = Array.from(
    new Set(
      rows
        .map((row) => row.auction_mongo_id)
        .filter((id) => typeof id === "string" && id.length > 0)
    )
  );

  let auctionsMap = new Map();
  if (auctionIds.length > 0) {
    const validIds = auctionIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length > 0) {
      const auctions = await AuctionItem.find({ _id: { $in: validIds } })
        .select({ title: 1, status: 1, sellerNickname: 1 })
        .lean();
      auctionsMap = new Map(
        auctions.map((auction) => [
          auction._id.toString(),
          {
            title: auction.title,
            status: auction.status,
            sellerNickname: auction.sellerNickname,
          },
        ])
      );
    }
  }

  const items = rows.map((row) => {
    const auctionInfo = row.auction_mongo_id
      ? auctionsMap.get(row.auction_mongo_id) || null
      : null;

    return {
      id: row.id,
      category: row.category,
      description: row.description,
      status: row.status,
      resolution: row.resolution,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      reporter: {
        userId: row.reporter_user_id,
        nickname: row.reporter_nickname || null,
      },
      reportedUser: row.reported_user_id
        ? {
            userId: row.reported_user_id,
            nickname: row.reported_nickname || row.target_nickname || null,
          }
        : row.target_nickname
        ? { userId: null, nickname: row.target_nickname }
        : null,
      auction: row.auction_mongo_id
        ? {
            id: row.auction_mongo_id,
            title: auctionInfo?.title || null,
            status: auctionInfo?.status || null,
            sellerNickname: auctionInfo?.sellerNickname || null,
          }
        : null,
      resolvedBy: row.resolved_by
        ? {
            userId: row.resolved_by,
            nickname: row.resolved_by_nickname || null,
            at: row.resolved_at,
          }
        : null,
    };
  });

  return {
    items,
    page: currentPage,
    pageSize: limit,
    total,
  };
};

const createReport = async ({
  reporterUserId,
  targetNickname,
  auctionId,
  category,
  description,
}) => {
  if (!reporterUserId) {
    const error = new Error("Reporter information missing");
    error.status = 400;
    throw error;
  }
  if (!description || !description.trim()) {
    const error = new Error("description is required");
    error.status = 400;
    throw error;
  }

  const normalizedCategory = normaliseCategory(category);
  const trimmedNickname = typeof targetNickname === "string" ? targetNickname.trim() : "";

  let reportedUserId = null;
  let resolvedNickname = trimmedNickname;

  if (trimmedNickname) {
    const resolvedUser = await resolveNicknameToUser(trimmedNickname);
    reportedUserId = resolvedUser.userId;
    resolvedNickname = resolvedUser.nickname;
  }

  let auctionMongoId = null;
  let auctionSnapshot = null;

  if (auctionId) {
    const { auctionId: resolvedAuctionId, auction } = await resolveAuctionReference(auctionId);
    auctionMongoId = resolvedAuctionId;
    auctionSnapshot = auction;
    if (!reportedUserId && auction?.sellerUserId !== undefined && auction?.sellerUserId !== null) {
      reportedUserId = auction.sellerUserId;
    }
    if (!resolvedNickname && auction?.sellerNickname) {
      resolvedNickname = auction.sellerNickname;
    }
  }

  // Prevent duplicate reports for the same auction by the same reporter
  if (auctionMongoId) {
    const duplicates = await mariaDb.query(
      `SELECT id, status
       FROM reports
       WHERE reporter_user_id = ? AND auction_mongo_id = ?
       LIMIT 1`,
      [reporterUserId, auctionMongoId]
    );
    if (duplicates && duplicates.length > 0) {
      const error = new Error("이미 동일한 경매에 대한 신고가 존재합니다.");
      error.status = 409;
      throw error;
    }
  } else if (resolvedNickname) {
    // If no auction context, avoid duplicate nickname-only reports by same reporter
    const duplicates = await mariaDb.query(
      `SELECT id, status
       FROM reports
       WHERE reporter_user_id = ? AND target_nickname = ? AND auction_mongo_id IS NULL
       LIMIT 1`,
      [reporterUserId, resolvedNickname]
    );
    if (duplicates && duplicates.length > 0) {
      const error = new Error("이미 동일한 사용자에 대한 신고가 존재합니다.");
      error.status = 409;
      throw error;
    }
  }

  if (!resolvedNickname) {
    const error = new Error("Either targetNickname or auction seller information is required");
    error.status = 400;
    throw error;
  }

  if (reportedUserId && Number(reportedUserId) === Number(reporterUserId)) {
    const error = new Error("Cannot file a report against yourself");
    error.status = 400;
    throw error;
  }

  const result = await mariaDb.execute(
    `INSERT INTO reports
       (reporter_user_id, reported_user_id, auction_mongo_id, target_nickname, category, description)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [reporterUserId, reportedUserId, auctionMongoId, resolvedNickname, normalizedCategory, description]
  );

  logger.info("Report filed", {
    reportId: result.insertId,
    reporterUserId,
    targetNickname: resolvedNickname,
    auctionMongoId,
  });

  return {
    id: result.insertId,
    category: normalizedCategory,
    description,
    status: "PENDING",
    createdAt: new Date().toISOString(),
    reporter: { userId: reporterUserId },
    reportedUser: reportedUserId
      ? { userId: reportedUserId, nickname: resolvedNickname }
      : { userId: null, nickname: resolvedNickname },
    auction: auctionMongoId
      ? {
          id: auctionMongoId,
          title: auctionSnapshot?.title || null,
          status: auctionSnapshot?.status || null,
          sellerNickname: auctionSnapshot?.sellerNickname || null,
        }
      : null,
  };
};

const resolveReport = async (reportId, resolutionPayload = {}, adminUserId) => {
  const resolution = resolutionPayload.resolution || "Processed";
  let status = (resolutionPayload.status || "RESOLVED").toUpperCase();
  const allowedStatus = new Set(["PENDING", "RESOLVED", "DISMISSED"]);
  if (!allowedStatus.has(status)) {
    status = "RESOLVED";
  }

  // Pre-compute penalty from resolution text; default -3, supports "?됲뙋 源띻린 -1|-2|-3"
  let penaltyFromResolution = -3;
  try {
    const text = String(resolution || "").trim();
    const m = text.match(/감점\s*-\s*([123])/i);
    if (m) {
      const n = Number(m[1]);
      if (n === 1 || n === 2 || n === 3) {
        penaltyFromResolution = -n;
      }
    }
  } catch (_) {
    penaltyFromResolution = -3;
  }

  const reportRows = await mariaDb.query(
    `SELECT reported_user_id, auction_mongo_id
     FROM reports
     WHERE id = ?
     LIMIT 1`,
    [reportId]
  );
  const report = reportRows[0] || null;

  // For RESOLVED, require BOTH reported_user_id and auction_mongo_id to match
  if (status === "RESOLVED") {
    const providedAuctionId = String(
      resolutionPayload.auctionId || resolutionPayload.auction_mongo_id || ""
    ).trim();
    const providedReportedUserIdRaw =
      resolutionPayload.reportedUserId ?? resolutionPayload.reported_user_id;
    const providedReportedUserId = Number(providedReportedUserIdRaw);

    const storedAuctionId = report?.auction_mongo_id
      ? String(report.auction_mongo_id).trim()
      : "";
    const storedReportedUserId =
      report?.reported_user_id !== undefined && report?.reported_user_id !== null
        ? Number(report.reported_user_id)
        : NaN;

    const invalid =
      !storedAuctionId ||
      !Number.isFinite(storedReportedUserId) ||
      !providedAuctionId ||
      !Number.isFinite(providedReportedUserId) ||
      providedAuctionId !== storedAuctionId ||
      Number(providedReportedUserId) !== Number(storedReportedUserId);

    if (invalid) {
      const error = new Error(
        "?좉퀬 泥섎━?먮뒗 怨좉컼 ID(reported_user_id)? 議깅낫 ID(auction_mongo_id)媛 紐⑤몢 ?쇱튂?댁빞 ?⑸땲??"
      );
      error.status = 400;
      throw error;
    }
  }

  const result = await mariaDb.execute(
    `UPDATE reports
     SET status = ?, resolution = ?, resolved_by = ?, resolved_at = NOW(), updated_at = NOW()
     WHERE id = ?`,
    [status, resolution, adminUserId || null, reportId]
  );

  if (result.affectedRows === 0) {
    const error = new Error("Report not found");
    error.status = 404;
    throw error;
  }

  logger.info("Report resolved", { reportId, status, adminUserId });

  if (status === "RESOLVED" && report?.reported_user_id) {
    await authService.addReputationEvent({
      userId: Number(report.reported_user_id),
      delta: penaltyFromResolution,
      reason: "?좉퀬 ?뱀씤", // Report upheld
      source: "report",
      referenceId: String(reportId),
    });
  }

  // Return a compact confirmation payload
  return {
    reportId,
    status,
    resolution,
    resolvedBy: adminUserId || null,
    resolvedAt: new Date().toISOString(),
  };
};

const revealUserIdentity = async (adminUserId, targetNickname, reason) => {
  if (!targetNickname || !reason) {
    const error = new Error("nickname and reason are required");
    error.status = 400;
    throw error;
  }

  const rows = await mariaDb.query(
    `SELECT id, student_id, real_name, email, reputation
     FROM users
     WHERE nickname = ?
     LIMIT 1`,
    [targetNickname]
  );

  const user = rows[0];
  if (!user) {
    const error = new Error("User not found");
    error.status = 404;
    throw error;
  }

  await mariaDb.execute(
    `INSERT INTO admin_access_logs (admin_user_id, target_user_id, action, reason)
     VALUES (?, ?, ?, ?)`,
    [adminUserId, user.id, "REVEAL_IDENTITY", reason]
  );

  return {
    studentId: user.student_id,
    realName: user.real_name,
    email: user.email,
    reputation: user.reputation,
  };
};

const getAuditLogs = async ({ type = "bids", page = 1, pageSize = 50 }) => {
  const { limit, currentPage, offset } = paginate(page, pageSize, 100);
  let tableName;
  let orderBy = "created_at DESC";

  switch (type) {
    case "admin":
      tableName = "admin_access_logs";
      break;
    case "file":
      tableName = "file_access_logs";
      break;
    case "bids":
    default:
      tableName = "auction_audit_logs";
      break;
  }

  const [items, totalRows] = await Promise.all([
    mariaDb.query(
      `SELECT *
       FROM ${tableName}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      [limit, offset]
    ),
    mariaDb.query(`SELECT COUNT(1) AS total FROM ${tableName}`),
  ]);

  const total = totalRows[0]?.total || 0;

  return {
    items,
    page: currentPage,
    pageSize: limit,
    total,
    type,
  };
};

module.exports = {
  listReports,
  createReport,
  resolveReport,
  revealUserIdentity,
  getAuditLogs,
};

// --- Admin destructive operations (DB-backed) ---
const deleteAuctionById = async (auctionId) => {
  const id = String(auctionId || '');
  if (!id) { const e = new Error('auctionId is required'); e.status = 400; throw e; }
  if (!mongoose.Types.ObjectId.isValid(id)) { const e = new Error('Invalid auction id'); e.status = 400; throw e; }
  const res = await AuctionItem.deleteOne({ _id: id });
  if (!res || res.deletedCount === 0) { const e = new Error('Auction not found'); e.status = 404; throw e; }
  return { deleted: true };
};

const deleteReportById = async (reportId) => {
  const id = Number(reportId);
  if (!Number.isFinite(id)) { const e = new Error('Invalid report id'); e.status = 400; throw e; }
  const execRes = await mariaDb.execute('DELETE FROM reports WHERE id = ?', [id]);
  const result = Array.isArray(execRes) ? execRes[0] : execRes;
  const affected = Number(result?.affectedRows ?? 0);
  if (affected === 0) { const e = new Error('Report not found'); e.status = 404; throw e; }
  return { deleted: true };
};

const deleteUserById = async (userId) => {
  const id = Number(userId);
  if (!Number.isFinite(id)) { const e = new Error('Invalid user id'); e.status = 400; throw e; }
  const execRes = await mariaDb.execute('DELETE FROM users WHERE id = ?', [id]);
  const result = Array.isArray(execRes) ? execRes[0] : execRes;
  const affected = Number(result?.affectedRows ?? 0);
  if (affected === 0) { const e = new Error('User not found'); e.status = 404; throw e; }
  return { deleted: true };
};

const cleanupEndedAuctions = async (days = 10) => {
  const threshold = new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000);
  const r = await AuctionItem.deleteMany({ status: 'ended', endAt: { $lt: threshold } });
  return { removed: r?.deletedCount ?? 0 };
};

module.exports.deleteAuctionById = deleteAuctionById;
module.exports.deleteReportById = deleteReportById;
module.exports.deleteUserById = deleteUserById;
module.exports.cleanupEndedAuctions = cleanupEndedAuctions;
