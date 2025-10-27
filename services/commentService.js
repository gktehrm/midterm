"use strict";

const mongoose = require("mongoose");
const { Comment, AuctionItem } = require("../models/mongo");
const authService = require("./authService");

const {
  Types: { ObjectId },
} = mongoose;

const MAX_PAGE_SIZE = 50;

const PROFANITY_PATTERNS = [
  /씨발/gi,
  /시발/gi,
  /병신/gi,
  /개새/gi,
  /fuck/gi,
  /shit/gi,
  /bitch/gi,
  /asshole/gi,
];

const createHttpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const ensureObjectId = (value, label) => {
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

const normaliseContent = (content) => {
  if (typeof content !== "string") {
    throw createHttpError(400, "content is required");
  }
  const trimmed = content.trim();
  if (!trimmed) {
    throw createHttpError(400, "content cannot be empty");
  }
  if (trimmed.length > 2000) {
    throw createHttpError(400, "content must be 2000 characters or fewer");
  }
  return trimmed;
};

const ensureAuctionExists = async (auctionId) => {
  const auction = await AuctionItem.findById(auctionId).select({ _id: 1 }).lean();
  if (!auction) {
    throw createHttpError(404, "Auction not found");
  }
};

const containsProfanity = (text) => {
  if (!text) {
    return false;
  }
  return PROFANITY_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
};

const toResponse = (comment) => {
  if (!comment) {
    return null;
  }
  const doc = comment instanceof mongoose.Model ? comment.toObject() : comment;
  return {
    id: doc._id.toString(),
    auctionId: doc.auction.toString(),
    userId: doc.userId,
    nickname: doc.nickname,
    content: doc.content,
    isPinned: !!doc.isPinned,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    editedAt: doc.editedAt,
  };
};

const create = async (auctionId, { content }, context) => {
  const id = ensureObjectId(auctionId, "auction id");
  await ensureAuctionExists(id);

  const body = {
    auction: id,
    userId: context.userId,
    nickname: context.nickname,
    content: normaliseContent(content),
  };
  const flagged = containsProfanity(body.content);
  if (flagged) {
    body.hasProfanity = true;
  }

  const comment = await Comment.create(body);

  if (flagged) {
    await authService.addReputationEvent({
      userId: context.userId,
      delta: -5,
      reason: "Profanity detected",
      source: "moderation",
      referenceId: comment._id.toString(),
    });
  }

  return toResponse(comment);
};

const list = async (auctionId, page = 1, pageSize = 20) => {
  const id = ensureObjectId(auctionId, "auction id");
  const currentPage = Math.max(Number(page) || 1, 1);
  const limit = Math.min(Number(pageSize) || 20, MAX_PAGE_SIZE);
  const skip = (currentPage - 1) * limit;

  const [items, total] = await Promise.all([
    Comment.find({ auction: id })
      .sort({ isPinned: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Comment.countDocuments({ auction: id }),
  ]);

  return {
    items: items.map(toResponse),
    page: currentPage,
    pageSize: limit,
    total,
  };
};

const ensureOwnershipOrAdmin = (comment, context) => {
  if (!comment) {
    throw createHttpError(404, "Comment not found");
  }
  const isOwner = Number(comment.userId) === Number(context.userId);
  if (!isOwner && !context.isAdmin) {
    throw createHttpError(403, "You do not have permission to modify this comment");
  }
};

const update = async (auctionId, commentId, payload, context) => {
  const auctionObjectId = ensureObjectId(auctionId, "auction id");
  const commentObjectId = ensureObjectId(commentId, "comment id");

  const comment = await Comment.findOne({
    _id: commentObjectId,
    auction: auctionObjectId,
  });
  ensureOwnershipOrAdmin(comment, context);

  let appliedProfanityPenalty = false;
  if (payload.content !== undefined) {
    comment.content = normaliseContent(payload.content);
    comment.editedAt = new Date();
    const nowProfane = containsProfanity(comment.content);
    if (nowProfane && !comment.hasProfanity) {
      comment.hasProfanity = true;
      appliedProfanityPenalty = true;
    }
    if (!nowProfane && comment.hasProfanity) {
      comment.hasProfanity = false;
    }
  }
  if (payload.isPinned !== undefined) {
    comment.isPinned = !!payload.isPinned;
  }

  await comment.save();

  if (appliedProfanityPenalty) {
    await authService.addReputationEvent({
      userId: comment.userId,
      delta: -5,
      reason: "Profanity detected",
      source: "moderation",
      referenceId: comment._id.toString(),
    });
  }

  return toResponse(comment);
};

const remove = async (auctionId, commentId, context) => {
  const auctionObjectId = ensureObjectId(auctionId, "auction id");
  const commentObjectId = ensureObjectId(commentId, "comment id");

  const comment = await Comment.findOne({
    _id: commentObjectId,
    auction: auctionObjectId,
  });
  ensureOwnershipOrAdmin(comment, context);

  await comment.deleteOne();
  return { success: true };
};

module.exports = {
  create,
  list,
  update,
  remove,
};
