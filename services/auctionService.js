"use strict";

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const logger = require("../utils/logger");
const { resolveUploadPath } = require("../utils/storage");
const { AuctionItem, Bid } = require("../models/mongo");
const mariaDb = require("../models/mariadb");
const authService = require("./authService");
const { emitWatchlistUpdated } = require("../utils/socketEvents");
const { fetchReputationMap } = require("./reputationService");

const {
  Types: { ObjectId },
} = mongoose;

const MAX_PAGE_SIZE = 20;
const DEFAULT_PAGE_SIZE = 10;
const MAX_ATTACHMENTS = 5;

const createHttpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const toNumber = (value, fallback = 0) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const resolvePageSize = (value) => {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_PAGE_SIZE;
  }
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_PAGE_SIZE;
  }
  return Math.min(numeric, MAX_PAGE_SIZE);
};

const normaliseTags = (tags) => {
  if (!tags) {
    return [];
  }
  if (Array.isArray(tags)) {
    return tags
      .flatMap((tag) => normaliseTags(tag))
      .filter((tag) => tag.length > 0)
      .slice(0, 15);
  }
  if (typeof tags === "string") {
    const trimmed = tags.trim();
    if (!trimmed) {
      return [];
    }
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        return normaliseTags(parsed);
      } catch {
        // fall back to comma separated parsing
      }
    }
    return trimmed
      .split(",")
      .map((tag) => tag.trim().toLowerCase())
      .filter((tag) => tag.length > 0)
      .slice(0, 15);
  }
  return [];
};

const formatAttachment = (attachment) => ({
  id: (attachment._id || attachment.id || attachment.storageKey || "").toString(),
  originalName: attachment.originalName,
  storageKey: attachment.storageKey,
  mimeType: attachment.mimeType,
  size: attachment.size,
  checksum: attachment.checksum,
  uploadedAt: attachment.uploadedAt,
});

const sanitiseAttachmentPayload = (attachments = []) => {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return [];
  }
  if (attachments.length > MAX_ATTACHMENTS) {
    throw createHttpError(
      400,
      `Maximum of ${MAX_ATTACHMENTS} attachments is allowed`
    );
  }
  return attachments.map((attachment) => {
    if (
      !attachment ||
      !attachment.originalName ||
      !attachment.storageKey ||
      !attachment.mimeType
    ) {
      throw createHttpError(400, "Invalid attachment payload received");
    }
    return {
      originalName: attachment.originalName,
      storageKey: attachment.storageKey,
      mimeType: attachment.mimeType,
      size: toNumber(attachment.size, 0),
      checksum: attachment.checksum || null,
    };
  });
};

const resolveAttachmentAbsolutePath = (storageKey) =>
  resolveUploadPath(storageKey || "");

const ensureObjectId = (value, label = "identifier") => {
  if (!value) {
    throw createHttpError(400, `Missing ${label}`);
  }
  if (value instanceof ObjectId) {
    return value;
  }
  if (!ObjectId.isValid(value)) {
    throw createHttpError(400, `Invalid ${label}`);
  }
  return new ObjectId(value);
};

// Remove a single attachment from a scheduled auction (seller or admin only)
const removeAttachment = async ({ auctionId, attachmentId, userContext }) => {
  if (!userContext?.userId) {
    throw createHttpError(401, "Authentication required");
  }
  const id = ensureObjectId(auctionId, "auction id");
  const attachmentObjectId = ensureObjectId(attachmentId, "attachment id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const numericUserId = Number(userContext.userId);
  const isOwner = Number(auction.sellerUserId) === numericUserId;
  const isAdmin = Boolean(userContext.isAdmin);
  if (!isOwner && !isAdmin) {
    throw createHttpError(403, "판매자 또는 관리자만 첨부를 삭제할 수 있습니다.");
  }
  if (String(auction.status).toLowerCase() !== "scheduled") {
    throw createHttpError(400, "시작 전 상태에서만 첨부를 삭제할 수 있습니다.");
  }
  const before = (auction.attachments || []).length;
  auction.attachments = (auction.attachments || []).filter((item) => {
    const raw = item && typeof item.toObject === "function" ? item.toObject() : item;
    return raw._id.toString() !== attachmentObjectId.toString();
  });
  const after = auction.attachments.length;
  if (after === before) {
    throw createHttpError(404, "Attachment not found");
  }
  await auction.save();
  return { success: true };
};

const recordFileAccess = async ({
  userId,
  auctionMongoId,
  attachmentId,
  action,
}) => {
  if (!userId || !auctionMongoId || !attachmentId) {
    return;
  }
  // Coerce action to schema-allowed values (ENUM('UPLOAD','DOWNLOAD'))
  const allowed = new Set(["UPLOAD", "DOWNLOAD"]);
  const normalized = typeof action === "string" ? action.toUpperCase() : "DOWNLOAD";
  const persistedAction = allowed.has(normalized)
    ? normalized
    : normalized === "PREVIEW"
    ? "DOWNLOAD"
    : "DOWNLOAD";

  await mariaDb.execute(
    `INSERT INTO file_access_logs (user_id, auction_mongo_id, attachment_id, action)
     VALUES (?, ?, ?, ?)`,
    [userId, auctionMongoId, attachmentId, persistedAction]
  );
};

const removeStaleAttachments = async (attachments = []) => {
  await Promise.all(
    attachments.map(async (attachment) => {
      try {
        const absolutePath = resolveAttachmentAbsolutePath(attachment.storageKey);
        await fs.promises.unlink(absolutePath);
      } catch (error) {
        logger.warn("Failed to delete attachment file", {
          storageKey: attachment.storageKey,
          error: error.message,
        });
      }
    })
  );
};

const toAuctionResponse = (auction, { reputations } = {}) => {
  if (!auction) {
    return null;
  }
  const doc = auction instanceof mongoose.Model ? auction.toObject() : auction;
  const attachments = Array.isArray(doc.attachments)
    ? doc.attachments.map((attachment) => {
        const raw =
          attachment && typeof attachment.toObject === "function"
            ? attachment.toObject()
            : attachment;
        return formatAttachment(raw);
      })
    : [];

  return {
    id: doc._id.toString(),
    title: doc.title,
    description: doc.description,
    sellerUserId: doc.sellerUserId,
    sellerNickname: doc.sellerNickname,
    sellerReputation:
      reputations?.get(Number(doc.sellerUserId))?.reputation ?? doc.sellerReputation ?? null,
    startingPrice: doc.startingPrice,
    currentPrice: doc.currentPrice,
    currency: doc.currency,
    bidCount: doc.bidCount,
    status: doc.status,
    tags: doc.tags || [],
    attachments,
    startAt: doc.startAt,
    endAt: doc.endAt,
    extendedUntil: doc.extendedUntil,
    pinnedUntil: doc.pinnedUntil,
    watchersCount: Array.isArray(doc.watchers) ? doc.watchers.length : 0,
    recommendationsCount: Array.isArray(doc.recommendations)
      ? doc.recommendations.length
      : 0,
    likeCount: Number(doc.likeCount || 0),
    winnerUserId: doc.winnerUserId,
    winnerNickname: doc.winnerNickname,
    winnerReputation:
      doc.winnerUserId !== undefined && doc.winnerUserId !== null
        ? reputations?.get(Number(doc.winnerUserId))?.reputation ??
          doc.winnerReputation ??
          null
        : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

const validateAuctionWindow = (startAt, endAt) => {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    const error = new Error("Invalid startAt or endAt timestamp");
    error.status = 400;
    throw error;
  }
  if (end <= start) {
    const error = new Error("endAt must be later than startAt");
    error.status = 400;
    throw error;
  }
  return { start, end };
};

const createAuction = async (payload) => {
  const {
    title,
    description,
    sellerUserId,
    sellerNickname,
    startingPrice,
    currency = "KRW",
    tags,
    startAt,
    endAt,
    attachments,
  } = payload;

  if (!sellerUserId || !sellerNickname) {
    throw createHttpError(400, "Seller information missing");
  }
  if (!title || !description) {
    throw createHttpError(400, "Title and description are required");
  }
  const price = Number(startingPrice);
  if (!Number.isFinite(price) || price < 0) {
    throw createHttpError(400, "startingPrice must be a positive number");
  }

  const { start, end } = validateAuctionWindow(startAt, endAt);
  const now = new Date();
  const status =
    now >= start && now < end ? "active" : now >= end ? "ended" : "scheduled";
  const normalisedTags = normaliseTags(tags);
  const normalisedAttachments = sanitiseAttachmentPayload(attachments);

  const auction = await AuctionItem.create({
    title,
    description,
    sellerUserId,
    sellerNickname,
    startingPrice: price,
    currentPrice: price,
    currency,
    tags: normalisedTags,
    attachments: normalisedAttachments,
    startAt: start,
    endAt: end,
    status,
    watchers: [],
  });

  const auctionId = auction._id.toString();

  if (normalisedAttachments.length > 0) {
    await Promise.all(
      auction.attachments.map((attachment) =>
        recordFileAccess({
          userId: sellerUserId,
          auctionMongoId: auctionId,
          attachmentId: attachment._id.toString(),
          action: "UPLOAD",
        })
      )
    );
  }

  logger.info("Auction created", { auctionId, sellerUserId });

  const reputations = await fetchReputationMap([sellerUserId]);

  return toAuctionResponse(auction, { reputations });
};

// Update starting price (seller/admin). Allowed only before auction start and when there are no bids.
const updateStartingPrice = async (auctionId, startingPrice, context = {}) => {
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const isOwner = Number(auction.sellerUserId) === Number(context.userId);
  if (!isOwner && !context.isAdmin) {
    throw createHttpError(403, "You do not have permission to modify this auction");
  }
  const now = new Date();
  if (now >= auction.startAt && !context.isAdmin) {
    throw createHttpError(400, "Cannot change starting price after auction start");
  }
  const bids = await Bid.countDocuments({ auction: auction._id });
  if (bids > 0 && !context.isAdmin) {
    throw createHttpError(409, "Cannot change starting price after any bids have been placed");
  }
  const value = Number(startingPrice);
  if (!Number.isFinite(value) || value <= 0) {
    throw createHttpError(400, "Invalid starting price");
  }
  auction.startingPrice = value;
  if (!auction.currentPrice || auction.currentPrice < value) {
    auction.currentPrice = value;
  }
  await auction.save();
  const reputations = await fetchReputationMap(
    [auction.sellerUserId, auction.winnerUserId].filter((v) => v !== undefined && v !== null)
  );
  return toAuctionResponse(auction, { reputations });
};

// Update startAt (seller/admin). Allowed only before current start time and new start must be in future and before endAt.
const updateStartAt = async (auctionId, startAt, context = {}) => {
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const isOwner = Number(auction.sellerUserId) === Number(context.userId);
  if (!isOwner && !context.isAdmin) {
    throw createHttpError(403, "You do not have permission to modify this auction");
  }
  const now = new Date();
  if (now >= auction.startAt && !context.isAdmin) {
    throw createHttpError(400, "Cannot change start time after auction has started");
  }
  const nextStart = new Date(startAt);
  if (Number.isNaN(nextStart.getTime())) {
    throw createHttpError(400, "Invalid startAt timestamp");
  }
  if (!(nextStart.getTime() > now.getTime())) {
    throw createHttpError(400, "startAt must be in the future");
  }
  if (auction.endAt && !(nextStart.getTime() < new Date(auction.endAt).getTime())) {
    throw createHttpError(400, "startAt must be earlier than endAt");
  }
  auction.startAt = nextStart;
  await auction.save();
  const reputations = await fetchReputationMap(
    [auction.sellerUserId, auction.winnerUserId].filter((v) => v !== undefined && v !== null)
  );
  return toAuctionResponse(auction, { reputations });
};
const listAuctions = async ({ page = 1, pageSize = DEFAULT_PAGE_SIZE, status, sellerUserId, tag, q, sort }) => {
  const limit = resolvePageSize(pageSize);
  const currentPage = Math.max(toNumber(page, 1), 1);
  const skip = (currentPage - 1) * limit;

  const query = { isDeleted: { $ne: true } };
  if (status && ["scheduled", "active", "ended", "cancelled"].includes(status)) {
    query.status = status;
  }
  if (sellerUserId !== undefined && sellerUserId !== null && sellerUserId !== "") {
    const numericSeller = Number(sellerUserId);
    if (!Number.isFinite(numericSeller)) {
      throw createHttpError(400, "Invalid sellerUserId");
    }
    query.sellerUserId = numericSeller;
  }
  if (tag) {
    query.tags = tag.toLowerCase();
  }
  if (q && typeof q === "string") {
    try {
      const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.title = regex;
    } catch {
      // ignore invalid regex and skip title filter
    }
  }

  // Resolve sorting
  let sortSpec = { endAt: 1 };
  if (typeof sort === "string") {
    switch (sort) {
      case "latest":
        sortSpec = { createdAt: -1 };
        break;
      case "price_asc":
        sortSpec = { currentPrice: 1 };
        break;
      case "price_desc":
        sortSpec = { currentPrice: -1 };
        break;
      default:
        // keep default
        break;
    }
  }

  const [items, total] = await Promise.all([
    AuctionItem.find(query).sort(sortSpec).skip(skip).limit(limit).lean(),
    AuctionItem.countDocuments(query),
  ]);

  const reputationIds = new Set();
  items.forEach((item) => {
    if (item?.sellerUserId !== undefined && item?.sellerUserId !== null) {
      reputationIds.add(Number(item.sellerUserId));
    }
    if (item?.winnerUserId !== undefined && item?.winnerUserId !== null) {
      reputationIds.add(Number(item.winnerUserId));
    }
  });
  const reputations = await fetchReputationMap(Array.from(reputationIds));

  return {
    items: items.map((item) => toAuctionResponse(item, { reputations })),
    page: currentPage,
    pageSize: limit,
    total,
  };
};

const getAuction = async (auctionId, context = {}) => {
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id).lean();
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }

  const bids = await Bid.find({ auction: id })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  const reputationIds = new Set();
  if (auction?.sellerUserId !== undefined && auction?.sellerUserId !== null) {
    reputationIds.add(Number(auction.sellerUserId));
  }
  if (auction?.winnerUserId !== undefined && auction?.winnerUserId !== null) {
    reputationIds.add(Number(auction.winnerUserId));
  }
  bids.forEach((bid) => {
    if (bid?.bidderUserId !== undefined && bid?.bidderUserId !== null) {
      reputationIds.add(Number(bid.bidderUserId));
    }
  });

  const reputations = await fetchReputationMap(Array.from(reputationIds));

  const blockedBidders = new Set(
    (auction.blockedBidders || []).map((value) => Number(value))
  );

  let userHasBid = false;
  let canDownloadAttachments = false;
  let userHasActiveBid = false;
  const numericUserId =
    context?.userId !== undefined && context?.userId !== null
      ? Number(context.userId)
      : NaN;
    if (Number.isFinite(numericUserId)) {
      const isSeller = Number(auction.sellerUserId) === numericUserId;
      const isWinner = Number(auction.winnerUserId) === numericUserId;
      if (!isSeller && !isWinner) {
        userHasActiveBid =
          bids.some((bid) => Number(bid.bidderUserId) === numericUserId) ||
          Boolean(
            await Bid.exists({
              auction: id,
              bidderUserId: numericUserId,
            })
          );
        userHasBid = userHasActiveBid || blockedBidders.has(numericUserId);
      }
      const now = new Date();
      const isEnded = auction.status === "ended" || now >= auction.endAt;
      canDownloadAttachments = Boolean(
        context?.isAdmin ||
          isSeller ||
          (isWinner && isEnded)
      );
    }
  if (context?.isAdmin) {
    canDownloadAttachments = true;
  }

  // If soft-deleted, allow only admin/seller/winner or users who have actively bid to view
  if (auction.isDeleted) {
    const viewerId =
      context?.userId !== undefined && context?.userId !== null
        ? Number(context.userId)
        : NaN;
    const isSeller = Number(auction.sellerUserId) === viewerId;
    const isWinner = Number(auction.winnerUserId) === viewerId;
    if (!context?.isAdmin && !isSeller && !isWinner && !userHasActiveBid) {
      throw createHttpError(404, "Auction not found");
    }
  }

  return {
    ...toAuctionResponse(auction, { reputations }),
    recentBids: bids.map((bid) => ({
      id: bid._id.toString(),
      amount: bid.amount,
      bidderNickname: bid.bidderNickname,
      bidderReputation:
        reputations.get(Number(bid.bidderUserId))?.reputation ?? null,
      createdAt: bid.createdAt,
    })),
    userHasBid,
    canDownloadAttachments,
  };
};

const updateAuction = async (auctionId, payload, context) => {
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }

  const isOwner = auction.sellerUserId === context.userId;
  if (!isOwner && !context.isAdmin) {
    throw createHttpError(403, "You do not have permission to modify this auction");
  }

  if (auction.status !== "scheduled" && !context.isAdmin) {
    throw createHttpError(400, "Only scheduled auctions can be edited");
  }

  if (payload.title) {
    auction.title = payload.title;
  }
  if (payload.description) {
    auction.description = payload.description;
  }
  if (payload.currency) {
    auction.currency = payload.currency;
  }
  if (payload.tags !== undefined) {
    auction.tags = normaliseTags(payload.tags);
  }

  if (payload.startAt || payload.endAt) {
    const nextStart = payload.startAt || auction.startAt;
    const nextEnd = payload.endAt || auction.endAt;
    const { start, end } = validateAuctionWindow(nextStart, nextEnd);
    auction.startAt = start;
    auction.endAt = end;
  }

  const keepIdsRaw = Array.isArray(payload.keepAttachmentIds)
    ? payload.keepAttachmentIds
    : [];
  const keepIds =
    keepIdsRaw.length > 0
      ? new Set(keepIdsRaw.map((value) => value.toString()))
      : null;

  let existingAttachments = auction.attachments || [];
  let removedAttachments = [];

  if (keepIds) {
    const partition = existingAttachments.reduce(
      (acc, attachment) => {
        const raw =
          attachment && typeof attachment.toObject === "function"
            ? attachment.toObject()
            : attachment;
        const attachmentId = (
          raw._id || raw.id || raw.storageKey || ""
        ).toString();
        if (keepIds.has(attachmentId)) {
          acc.keep.push(attachment);
        } else {
          acc.drop.push(raw);
        }
        return acc;
      },
      { keep: [], drop: [] }
    );
    existingAttachments = partition.keep;
    removedAttachments = partition.drop;
  } else if (payload.keepAttachmentIds !== undefined) {
    removedAttachments = existingAttachments.map((attachment) =>
      typeof attachment.toObject === "function" ? attachment.toObject() : attachment
    );
    existingAttachments = [];
  }

  const newAttachments = sanitiseAttachmentPayload(payload.attachments);
  existingAttachments.push(...newAttachments);
  auction.attachments = existingAttachments;

  await auction.save();

  if (removedAttachments.length > 0) {
    await removeStaleAttachments(removedAttachments);
  }

  if (newAttachments.length > 0) {
    const savedAttachments = auction.attachments.slice(-newAttachments.length);
    await Promise.all(
      savedAttachments.map((attachment) =>
        recordFileAccess({
          userId: context.userId,
          auctionMongoId: auction._id.toString(),
          attachmentId: attachment._id.toString(),
          action: "UPLOAD",
        })
      )
    );
  }

  const reputations = await fetchReputationMap(
    [auction.sellerUserId, auction.winnerUserId].filter(
      (value) => value !== undefined && value !== null
    )
  );

  return toAuctionResponse(auction, { reputations });
};

const cancelAuction = async (auctionId, userContext) => {
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }

  const isOwner = auction.sellerUserId === userContext.userId;
  if (!isOwner && !userContext.isAdmin) {
    throw createHttpError(
      403,
      "You do not have permission to cancel this auction"
    );
  }

  if (auction.status === "cancelled") {
    const reputations = await fetchReputationMap(
      [auction.sellerUserId, auction.winnerUserId].filter(
        (value) => value !== undefined && value !== null
      )
    );
    return toAuctionResponse(auction, { reputations });
  }

  const wasEnded = auction.status === "ended";

  auction.status = "cancelled";
  if (!wasEnded) {
    auction.endAt = new Date();
  }
  await auction.save();

  if (!userContext.isAdmin) {
    await authService.addReputationEvent({
      userId: auction.sellerUserId,
      delta: -3,
      reason: "경매 취소", // Auction cancelled
      source: "auction",
      referenceId: auction._id.toString(),
    });
  }

  const reputations = await fetchReputationMap(
    [auction.sellerUserId, auction.winnerUserId].filter(
      (value) => value !== undefined && value !== null
    )
  );

  return toAuctionResponse(auction, { reputations });
};

const deleteAuctionHard = async (auctionId, userContext) => {
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const isOwner = Number(auction.sellerUserId) === Number(userContext.userId);
  if (!isOwner && !userContext.isAdmin) {
    throw createHttpError(403, "You do not have permission to delete this auction");
  }
  // Soft delete: mark as deleted but keep data for bidders/winners
  if (!auction.isDeleted) {
    auction.isDeleted = true;
    await auction.save();
  }
  return { success: true, isDeleted: true };
};

const recommendAuction = async (auctionId, userId) => {
  if (!userId) {
    throw createHttpError(401, "Authentication required");
  }
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId)) {
    throw createHttpError(400, "Invalid user id supplied");
  }
  // Only winner can recommend, and only after auction ended
  const now = new Date();
  const isEnded = auction.status === "ended" || now >= auction.endAt;
  if (!isEnded) {
    throw createHttpError(400, "경매 종료 후에만 추천할 수 있습니다.");
  }
  if (Number(auction.winnerUserId) !== numericUserId) {
    throw createHttpError(403, "구매자만 추천할 수 있습니다.");
  }

  const set = new Set((auction.recommendations || []).map(Number));
  const before = set.size;
  set.add(numericUserId);
  auction.recommendations = Array.from(set);
  await auction.save();

  if (set.size > before && auction.sellerUserId) {
    // Give seller +3 reputation when their jokbo is recommended
    try {
      await authService.addReputationEvent({
        userId: Number(auction.sellerUserId),
        delta: 3,
        reason: "RECOMMENDED_JOKBO",
        source: "auction",
        referenceId: auction._id.toString(),
      });
    } catch (_) {}
  }

  return {
    recommendationsCount: auction.recommendations.length,
  };
};

const likeAuction = async (auctionId, userId) => {
  if (!userId) {
    throw createHttpError(401, "Authentication required");
  }
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId)) {
    throw createHttpError(400, "Invalid user id supplied");
  }
  // Only users who have placed a bid can like
  const hasBid = await Bid.exists({ auction: id, bidderUserId: numericUserId });
  if (!hasBid) {
    throw createHttpError(403, "입찰한 사용자만 추천할 수 있습니다.");
  }
  const set = new Set((auction.likedUsers || []).map(Number));
  const beforeSize = set.size;
  set.add(numericUserId);
  auction.likedUsers = Array.from(set);
  if (set.size !== beforeSize) {
    auction.likeCount = set.size;
    await auction.save();
  } else if (auction.likeCount !== set.size) {
    auction.likeCount = set.size;
    await auction.save();
  }
  return { likeCount: auction.likeCount };
};

const setRecommend = async (auctionId, userId, recommended) => {
  if (!userId) {
    throw createHttpError(401, "Authentication required");
  }
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId)) {
    throw createHttpError(400, "Invalid user id supplied");
  }
  // Winner only, after end
  const now = new Date();
  const isEnded = auction.status === "ended" || now >= auction.endAt;
  if (!isEnded) {
    throw createHttpError(400, "경매 종료 후에만 추천을 변경할 수 있습니다.");
  }
  if (Number(auction.winnerUserId) !== numericUserId) {
    throw createHttpError(403, "구매자만 추천을 변경할 수 있습니다.");
  }
  const set = new Set((auction.recommendations || []).map(Number));
  const before = set.size;
  if (recommended) {
    set.add(numericUserId);
  } else {
    set.delete(numericUserId);
  }
  auction.recommendations = Array.from(set);
  await auction.save();

  // Reputation side-effect only on new recommend (consistent with recommendAuction)
  if (recommended && set.size > before && auction.sellerUserId) {
    try {
      await authService.addReputationEvent({
        userId: Number(auction.sellerUserId),
        delta: 3,
        reason: "RECOMMENDED_JOKBO",
        source: "auction",
        referenceId: auction._id.toString(),
      });
    } catch (_) {}
  }

  return { recommendationsCount: auction.recommendations.length };
};

const getSellerDashboard = async (sellerUserId, page = 1, pageSize = DEFAULT_PAGE_SIZE) => {
  if (!sellerUserId && sellerUserId !== 0) {
    throw createHttpError(400, "sellerUserId is required");
  }
  const numericSeller = Number(sellerUserId);
  if (!Number.isFinite(numericSeller)) {
    throw createHttpError(400, "Invalid sellerUserId");
  }
  const limit = resolvePageSize(pageSize);
  const currentPage = Math.max(toNumber(page, 1), 1);
  const skip = (currentPage - 1) * limit;

  const [items, aggregates, purchasedItems] = await Promise.all([
    AuctionItem.find({ sellerUserId: numericSeller, isDeleted: { $ne: true } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AuctionItem.aggregate([
      { $match: { sellerUserId: numericSeller, isDeleted: { $ne: true } } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          revenue: {
            $sum: {
              $cond: [{ $eq: ["$status", "ended"] }, "$currentPrice", 0],
            },
          },
        },
      },
    ]),
    AuctionItem.find({ winnerUserId: numericSeller })
      .sort({ endAt: -1 })
      .limit(limit)
      .lean(),
  ]);

  const reputationIds = new Set([numericSeller]);
  items.forEach((item) => {
    if (item?.winnerUserId !== undefined && item?.winnerUserId !== null) {
      reputationIds.add(Number(item.winnerUserId));
    }
  });
  purchasedItems.forEach((item) => {
    if (item?.sellerUserId !== undefined && item?.sellerUserId !== null) {
      reputationIds.add(Number(item.sellerUserId));
    }
  });
  const reputations = await fetchReputationMap(Array.from(reputationIds));

  const summary = aggregates.reduce(
    (acc, row) => {
      acc.totals[row._id] = row.count;
      acc.total += row.count;
      if (row._id === "ended") {
        acc.totalRevenue = toNumber(row.revenue, 0);
      }
      return acc;
    },
    {
      total: 0,
      totals: { active: 0, scheduled: 0, ended: 0, cancelled: 0 },
      totalRevenue: 0,
    }
  );

  return {
    summary,
    items: items.map((item) => toAuctionResponse(item, { reputations })),
    page: currentPage,
    pageSize: limit,
    total: summary.total,
    purchases: purchasedItems.map((item) => toAuctionResponse(item, { reputations })),
  };
};

const getWatchlist = async (userId, page = 1, pageSize = DEFAULT_PAGE_SIZE) => {
  const numericUser = Number(userId);
  if (!Number.isFinite(numericUser)) {
    throw createHttpError(400, "Invalid user id for watchlist");
  }
  const limit = resolvePageSize(pageSize);
  const currentPage = Math.max(toNumber(page, 1), 1);
  const skip = (currentPage - 1) * limit;

  const query = { watchers: numericUser };
  const [items, total] = await Promise.all([
    AuctionItem.find(query).sort({ endAt: 1 }).skip(skip).limit(limit).lean(),
    AuctionItem.countDocuments(query),
  ]);

  const reputationIds = new Set();
  items.forEach((item) => {
    if (item?.sellerUserId !== undefined && item?.sellerUserId !== null) {
      reputationIds.add(Number(item.sellerUserId));
    }
    if (item?.winnerUserId !== undefined && item?.winnerUserId !== null) {
      reputationIds.add(Number(item.winnerUserId));
    }
  });
  const reputations = await fetchReputationMap(Array.from(reputationIds));

  return {
    items: items.map((item) => toAuctionResponse(item, { reputations })),
    page: currentPage,
    pageSize: limit,
    total,
  };
};

const getUserBidAuctions = async (userId, page = 1, pageSize = DEFAULT_PAGE_SIZE, status) => {
  const numericUser = Number(userId);
  if (!Number.isFinite(numericUser)) {
    throw createHttpError(400, "Invalid user id for bids");
  }

  const limit = resolvePageSize(pageSize);
  const currentPage = Math.max(toNumber(page, 1), 1);
  const skip = (currentPage - 1) * limit;

  const match = { bidderUserId: numericUser };

  const [distinctAuctionIds, aggregated] = await Promise.all([
    Bid.distinct("auction", match),
    Bid.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: "$auction",
          bid: { $first: "$$ROOT" },
        },
      },
      { $sort: { "bid.createdAt": -1 } },
      { $skip: skip },
      { $limit: limit },
    ]),
  ]);

  const auctionIds = aggregated
    .map((row) => row._id)
    .filter((id) => id !== undefined && id !== null);

  const statusFilter = (() => {
    const key = typeof status === "string" ? status.trim().toUpperCase() : "";
    if (key === "ONGOING") {
      return { status: { $in: ["scheduled", "active"] } };
    }
    if (key === "ENDED") {
      return { status: "ended" };
    }
    return {};
  })();

  const auctions = auctionIds.length
    ? await AuctionItem.find({ _id: { $in: auctionIds }, ...statusFilter }).lean()
    : [];
  const auctionMap = new Map(
    auctions.map((auction) => [auction._id.toString(), auction])
  );

  const reputationIds = new Set([numericUser]);
  auctions.forEach((auction) => {
    if (auction?.sellerUserId !== undefined && auction?.sellerUserId !== null) {
      reputationIds.add(Number(auction.sellerUserId));
    }
    if (auction?.winnerUserId !== undefined && auction?.winnerUserId !== null) {
      reputationIds.add(Number(auction.winnerUserId));
    }
  });
  const reputations = await fetchReputationMap(Array.from(reputationIds));

  const items = aggregated
    .map((row) => {
      const auctionId = row._id?.toString();
      if (!auctionId) {
        return null;
      }
      const auction = auctionMap.get(auctionId);
      if (!auction) {
        return null;
      }
      const normalisedAuction = toAuctionResponse(auction, { reputations });
      const bid = row.bid;
      return {
        auctionId,
        title: normalisedAuction.title,
        status: normalisedAuction.status,
        endAt: normalisedAuction.endAt,
        currentPrice: normalisedAuction.currentPrice,
        bidCount: normalisedAuction.bidCount,
        sellerNickname: normalisedAuction.sellerNickname,
        description: normalisedAuction.description,
        latestBidAmount: bid.amount,
        latestBidAt: bid.createdAt,
        currency: bid.currency,
        attachments: normalisedAuction.attachments,
        canDownloadAttachments: true,
        winnerUserId: normalisedAuction.winnerUserId,
        winnerNickname: normalisedAuction.winnerNickname,
        recommendationsCount: normalisedAuction.recommendationsCount,
        recommendedByMe: Array.isArray(auction.recommendations)
          ? auction.recommendations.map(Number).includes(numericUser)
          : false,
      };
    })
    .filter(Boolean);

  return {
    items,
    page: currentPage,
    pageSize: limit,
    total: items.length,
  };
};

const toggleWatch = async (auctionId, userId) => {
  if (!userId) {
    throw createHttpError(400, "userId is required to watch auctions");
  }
  const id = ensureObjectId(auctionId, "auction id");
  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }

  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId)) {
    throw createHttpError(400, "Invalid user id supplied");
  }
  if (auction.sellerUserId === numericUserId) {
    throw createHttpError(400, "Sellers cannot watch their own auctions");
  }
  const watchers = new Set((auction.watchers || []).map(Number));
  let watched;
  if (watchers.has(numericUserId)) {
    watchers.delete(numericUserId);
    watched = false;
  } else {
    watchers.add(numericUserId);
    watched = true;
  }
  auction.watchers = Array.from(watchers);
  await auction.save();

  const payload = {
    watched,
    watchersCount: auction.watchers.length,
  };

  emitWatchlistUpdated({
    auctionId: auction._id.toString(),
    watchersCount: payload.watchersCount,
    userId: numericUserId,
    watched,
  });

  return { watched, watchersCount: auction.watchers.length };
};

const getAttachmentForDownload = async ({
  auctionId,
  attachmentId,
  userContext,
}) => {
  if (!userContext?.userId) {
    throw createHttpError(401, "Authentication required");
  }
  const id = ensureObjectId(auctionId, "auction id");
  const attachmentObjectId = ensureObjectId(attachmentId, "attachment id");

  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }

  const attachment =
    typeof auction.attachments.id === "function"
      ? auction.attachments.id(attachmentObjectId)
      : (auction.attachments || []).find((item) => {
          const raw =
            item && typeof item.toObject === "function" ? item.toObject() : item;
          return raw._id.toString() === attachmentObjectId.toString();
        });

  if (!attachment) {
    throw createHttpError(404, "Attachment not found");
  }

  const rawAttachment =
    typeof attachment.toObject === "function" ? attachment.toObject() : attachment;
  const absolutePath = resolveAttachmentAbsolutePath(rawAttachment.storageKey);

  const numericUserId =
    userContext?.userId !== undefined && userContext?.userId !== null
      ? Number(userContext.userId)
      : NaN;
  const isSeller = Number(auction.sellerUserId) === numericUserId;
  const isWinner = Number(auction.winnerUserId) === numericUserId;
  const now = new Date();
  const isEnded = auction.status === "ended" || now >= auction.endAt;

  // Download policy for exam materials:
  // - Admin and seller: always allowed
  // - Others: only the winner, and only after auction has ended
  if (!userContext?.isAdmin && !isSeller) {
    if (!isEnded) {
      throw createHttpError(403, "경매 종료 후에만 다운로드할 수 있습니다.");
    }
    if (!isWinner) {
      throw createHttpError(403, "낙찰자만 다운로드할 수 있습니다.");
    }
  }

  try {
    await fs.promises.access(absolutePath, fs.constants.R_OK);
  } catch (error) {
    logger.error("Attachment file missing on disk", {
      storageKey: rawAttachment.storageKey,
      error: error.message,
    });
    throw createHttpError(404, "Attachment file not found");
  }

  await recordFileAccess({
    userId: userContext.userId,
    auctionMongoId: auction._id.toString(),
    attachmentId: rawAttachment._id.toString(),
    action: "DOWNLOAD",
  });

  return {
    absolutePath,
    originalName: rawAttachment.originalName,
    mimeType: rawAttachment.mimeType,
  };
};

// Inline preview of image/PDF attachments. Less restrictive than download:
// - Admin and seller: always allowed
// - Others: allow preview for image/* and application/pdf regardless of auction status
//   (client overlays a preview-only notice; this does not use Content-Disposition attachment)
const getAttachmentForPreview = async ({ auctionId, attachmentId, userContext }) => {
  const id = ensureObjectId(auctionId, "auction id");
  const attachmentObjectId = ensureObjectId(attachmentId, "attachment id");

  const auction = await AuctionItem.findById(id);
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }

  const attachment =
    typeof auction.attachments.id === "function"
      ? auction.attachments.id(attachmentObjectId)
      : (auction.attachments || []).find((item) => {
          const raw = item && typeof item.toObject === "function" ? item.toObject() : item;
          return raw._id.toString() === attachmentObjectId.toString();
        });

  if (!attachment) {
    throw createHttpError(404, "Attachment not found");
  }

  const rawAttachment =
    typeof attachment.toObject === "function" ? attachment.toObject() : attachment;
  const absolutePath = resolveAttachmentAbsolutePath(rawAttachment.storageKey);

  // Only allow preview for images or PDFs
  const mime = String(rawAttachment.mimeType || "").toLowerCase();
  const previewable = /^(image\/(jpe?g|png)|application\/pdf)$/.test(mime);
  if (!previewable) {
    throw createHttpError(415, "미리보기를 지원하지 않는 파일 형식입니다.");
  }

  // Admin/seller always OK; others are permitted for preview (not full download)
  const numericUserId =
    userContext?.userId !== undefined && userContext?.userId !== null
      ? Number(userContext.userId)
      : NaN;
  const isSeller = Number(auction.sellerUserId) === numericUserId;
  const isAdmin = Boolean(userContext?.isAdmin);
  if (!isSeller && !isAdmin) {
    // allow
  }

  try {
    await fs.promises.access(absolutePath, fs.constants.R_OK);
  } catch (error) {
    logger.error("Attachment file missing on disk (preview)", {
      storageKey: rawAttachment.storageKey,
      error: error.message,
    });
    throw createHttpError(404, "Attachment file not found");
  }

  // Record preview access (if user is known). Map to DOWNLOAD for schema compatibility.
  await recordFileAccess({
    userId: userContext?.userId,
    auctionMongoId: auction._id.toString(),
    attachmentId: rawAttachment._id.toString(),
    action: "PREVIEW",
  });

  return {
    absolutePath,
    originalName: rawAttachment.originalName,
    mimeType: rawAttachment.mimeType,
  };
};

// Remove current user from watchers across all auctions (clear watchlist)
const clearWatchlist = async (userId) => {
  const parsed = parseInt(String(userId ?? "").trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    // Controller handles auth; be tolerant here to avoid 4xx bubbling without message
    return { success: true, affected: 0 };
  }
  // Support both numeric and string watcher representations just in case
  const filter = { watchers: { $in: [parsed, String(parsed)] } };
  const res = await AuctionItem.updateMany(filter, {
    $pull: { watchers: { $in: [parsed, String(parsed)] } },
  });
  const affected = res && (res.modifiedCount ?? res.nModified) ? (res.modifiedCount ?? res.nModified) : 0;
  return { success: true, affected };
};

module.exports = {
  createAuction,
  listAuctions,
  getAuction,
  updateAuction,
  cancelAuction,
  deleteAuctionHard,
  getSellerDashboard,
  getWatchlist,
  getUserBidAuctions,
  toggleWatch,
  getAttachmentForDownload,
  getAttachmentForPreview,
  removeAttachment,
  recommendAuction,
  likeAuction,
  setRecommend,
  clearWatchlist,
  updateStartingPrice,
  updateStartAt,
};
