"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const auctionService = require("../services/auctionService");
const bidService = require("../services/bidService");
const { resolveUploadPath } = require("../utils/storage");

const computeChecksum = (filePath) =>
  new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", (error) => reject(error));
  });

const normaliseArray = (value) => {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => normaliseArray(item))
      .filter((item) => item !== undefined && item !== null && item !== "");
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return [];
    }
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        return normaliseArray(parsed);
      } catch {
        // fall through to comma split
      }
    }
    return trimmed
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return [];
};

const mapUploadedFiles = async (files = []) => {
  if (!files.length) {
    return [];
  }
  const uploadRoot = resolveUploadPath();
  return Promise.all(
    files.map(async (file) => {
      const checksum = await computeChecksum(file.path);
      return {
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        storageKey: path.relative(uploadRoot, file.path),
        checksum,
      };
    })
  );
};

const create = async (req, res) => {
  const attachments = await mapUploadedFiles(req.files);
  const payload = {
    ...req.body,
    sellerUserId: req.user?.id,
    sellerNickname: req.user?.nickname,
    attachments,
  };
  const auction = await auctionService.createAuction(payload);
  res.status(201).json(auction);
};

const list = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Math.min(Number(req.query.pageSize) || 20, 20);
  const filters = {
    status: req.query.status,
    tag: req.query.tag,
    sellerUserId: req.query.sellerUserId ? Number(req.query.sellerUserId) : undefined,
    q: req.query.q,
    sort: req.query.sort,
  };
  const auctions = await auctionService.listAuctions({
    page,
    pageSize,
    status: filters.status,
    sellerUserId: filters.sellerUserId,
    tag: filters.tag,
    q: filters.q,
    sort: filters.sort,
  });
  res.json(auctions);
};

const detail = async (req, res) => {
  const auction = await auctionService.getAuction(req.params.id, {
    userId: req.user?.id,
    isAdmin: req.user?.isAdmin,
  });
  res.json(auction);
};

const update = async (req, res) => {
  const attachments = await mapUploadedFiles(req.files);
  const payload = {
    ...req.body,
    attachments,
    keepAttachmentIds: normaliseArray(req.body.keepAttachmentIds),
  };
  const auction = await auctionService.updateAuction(req.params.id, payload, {
    userId: req.user.id,
    isAdmin: req.user.isAdmin,
  });
  res.json(auction);
};

const cancel = async (req, res) => {
  const result = await auctionService.cancelAuction(req.params.id, {
    userId: req.user?.id,
    isAdmin: req.user?.isAdmin,
  });
  res.json(result);
};

const hardDelete = async (req, res) => {
  const result = await auctionService.deleteAuctionHard(req.params.id, {
    userId: req.user?.id,
    isAdmin: req.user?.isAdmin,
  });
  res.json(result);
};

const sellerDashboard = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const data = await auctionService.getSellerDashboard(req.user?.id, page, pageSize);
  res.json(data);
};

const watchlist = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const watchData = await auctionService.getWatchlist(req.user?.id, page, pageSize);
  res.json(watchData);
};

const myBids = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const status = req.query.status;
  const data = await auctionService.getUserBidAuctions(req.user?.id, page, pageSize, status);
  res.json(data);
};

const removeMyBid = async (req, res) => {
  await bidService.removeUserBids(req.params.id, req.user?.id);
  res.status(204).send();
};

const toggleWatch = async (req, res) => {
  const updated = await auctionService.toggleWatch(req.params.id, req.user?.id);
  res.json(updated);
};

const placeBid = async (req, res) => {
  const bid = await bidService.placeBid(req.params.id, {
    ...req.body,
    bidderUserId: req.user?.id,
    bidderNickname: req.user?.nickname,
    clientIp: req.ip,
    userAgent: req.headers["user-agent"],
  });
  res.status(201).json(bid);
};

const auctionBids = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const bids = await bidService.listBidsForAuction(req.params.id, page, pageSize);
  res.json(bids);
};

const downloadAttachment = async (req, res) => {
  const file = await auctionService.getAttachmentForDownload({

// DELETE /auction/:id/attachments/:attachmentId

    auctionId: req.params.id,
    attachmentId: req.params.attachmentId,
    userContext: {
      userId: req.user?.id,
      nickname: req.user?.nickname,
      isAdmin: req.user?.isAdmin,
    },
  });

  if (file.mimeType) {
    res.type(file.mimeType);
  }
  res.download(file.absolutePath, file.originalName);
};

const recommend = async (req, res) => {
  const result = await auctionService.recommendAuction(req.params.id, req.user?.id);
  const recommendCount = Number(result?.recommendationsCount ?? result?.recommendCount ?? 0);
  res.json({ success: true, recommendCount, recommendedByMe: true });
};

const removeAttachment = async (req, res) => {
  await auctionService.removeAttachment({
    auctionId: req.params.id,
    attachmentId: req.params.attachmentId,
    userContext: { userId: req.user?.id, isAdmin: req.user?.isAdmin },
  });
  res.status(204).send();
};

const setRecommend = async (req, res) => {
  const { recommended } = req.body || {};
  if (recommended === undefined) {
    const err = new Error("recommended is required");
    err.status = 400;
    throw err;
  }
  const desired = !!recommended;
  const result = await auctionService.setRecommend(req.params.id, req.user?.id, desired);
  const recommendCount = Number(result?.recommendationsCount ?? result?.recommendCount ?? 0);
  res.json({ success: true, recommendCount, recommendedByMe: desired });
};

const like = async (req, res) => {
  const result = await auctionService.likeAuction(req.params.id, req.user?.id);
  res.json(result);
};

const previewAttachment = async (req, res) => {
  const file = await auctionService.getAttachmentForPreview({
    auctionId: req.params.id,
    attachmentId: req.params.attachmentId,
    userContext: {
      userId: req.user?.id,
      nickname: req.user?.nickname,
      isAdmin: req.user?.isAdmin,
    },
  });

  if (file.mimeType) {
    res.type(file.mimeType);
  }
  // Inline preview (no forced download)
  res.sendFile(file.absolutePath);
};

const clearWatchlist = async (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ message: "Authentication required" });
  }
  const result = await auctionService.clearWatchlist(req.user.id);
  const affected = Number(result?.affected || 0);
  return res.json({ success: true, affected });
};

const removeAllMyBids = async (req, res) => {
  const status = req.query.status;
  const result = await bidService.removeAllUserBids(req.user?.id, { status });
  res.json(result);
};
// Fine-grained wrappers to update specific fields without affecting others
const updateTitle = async (req, res) => {
  const { title } = req.body || {};
  if (!title || typeof title !== "string") {
    const err = new Error("title is required");
    err.status = 400;
    throw err;
  }
  const auction = await auctionService.updateAuction(
    req.params.id,
    { title },
    { userId: req.user.id, isAdmin: req.user.isAdmin }
  );
  res.json(auction);
};

const updateDescription = async (req, res) => {
  const { description } = req.body || {};
  if (!description || typeof description !== "string") {
    const err = new Error("description is required");
    err.status = 400;
    throw err;
  }
  const auction = await auctionService.updateAuction(
    req.params.id,
    { description },
    { userId: req.user.id, isAdmin: req.user.isAdmin }
  );
  res.json(auction);
};

const updateTags = async (req, res) => {
  const { tags } = req.body || {};
  if (tags === undefined || tags === null) {
    const err = new Error("tags is required");
    err.status = 400;
    throw err;
  }
  const auction = await auctionService.updateAuction(
    req.params.id,
    { tags },
    { userId: req.user.id, isAdmin: req.user.isAdmin }
  );
  res.json(auction);
};

const extendDeadline = async (req, res) => {
  const { endAt } = req.body || {};
  if (!endAt) {
    const err = new Error("endAt is required");
    err.status = 400;
    throw err;
  }
  // Ensure the new endAt is later than current endAt to prevent shortening
  const current = await auctionService.getAuction(req.params.id, {
    userId: req.user?.id,
    isAdmin: req.user?.isAdmin,
  });
  if (!current || !current.endAt) {
    const err = new Error("Auction not found or invalid current end time");
    err.status = 404;
    throw err;
  }
  const nextEnd = new Date(endAt);
  const currEnd = new Date(current.endAt);
  if (Number.isNaN(nextEnd.getTime())) {
    const err = new Error("Invalid endAt timestamp");
    err.status = 400;
    throw err;
  }
  if (!(nextEnd.getTime() > currEnd.getTime())) {
    const err = new Error("endAt must be later than current endAt");
    err.status = 400;
    throw err;
  }
  const updated = await auctionService.updateAuction(
    req.params.id,
    { endAt },
    { userId: req.user.id, isAdmin: req.user.isAdmin }
  );
  res.json(updated);
};

const updateStartingPrice = async (req, res) => {
  const { startingPrice } = req.body || {};
  const updated = await auctionService.updateStartingPrice(req.params.id, startingPrice, {
    userId: req.user.id,
    isAdmin: req.user.isAdmin,
  });
  res.json(updated);
};

const updateStartAt = async (req, res) => {
  const { startAt } = req.body || {};
  const updated = await auctionService.updateStartAt(req.params.id, startAt, {
    userId: req.user.id,
    isAdmin: req.user.isAdmin,
  });
  res.json(updated);
};
module.exports = {
  create,
  list,
  detail,
  update,
  cancel,
  hardDelete,
  sellerDashboard,
  watchlist,
  myBids,
  removeMyBid,
  toggleWatch,
  placeBid,
  auctionBids,
  downloadAttachment,
  removeAttachment,
  recommend,
  like,
  previewAttachment,
  updateTitle,
  updateDescription,
  updateTags,
  extendDeadline,
  setRecommend,
  clearWatchlist,
  removeAllMyBids,
  updateStartingPrice,
  updateStartAt,
};
