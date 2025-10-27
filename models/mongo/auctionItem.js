"use strict";

const mongoose = require("mongoose");

const { Schema } = mongoose;

const AttachmentSchema = new Schema(
  {
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    storageKey: { type: String, required: true, trim: true, maxlength: 255 },
    mimeType: {
      type: String,
      required: true,
      match: /^(image\/(jpeg|png)|application\/pdf)$/i,
    },
    size: { type: Number, required: true, min: 0, max: 25 * 1024 * 1024 },
    checksum: { type: String, trim: true, maxlength: 128 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const AuctionItemSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    sellerUserId: { type: Number, required: true }, // MariaDB users.id
    sellerNickname: { type: String, required: true, trim: true, maxlength: 64 },
    startingPrice: { type: Number, required: true, min: 0 },
    currentPrice: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "KRW", uppercase: true },
    bidCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["scheduled", "active", "ended", "cancelled"],
      default: "scheduled",
    },
    tags: {
      type: [{ type: String, trim: true, lowercase: true, maxlength: 30 }],
      default: [],
    },
    attachments: {
      type: [AttachmentSchema],
      default: [],
    },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    extendedUntil: { type: Date },
    pinnedUntil: { type: Date },
    watchers: { type: [Number], default: [] }, // MariaDB user ids
  blockedBidders: { type: [Number], default: [] },
  recommendations: { type: [Number], default: [] },
  // Owners (winners) who can permanently access the materials
  owners: { type: [Number], default: [] },
  // Soft delete flag
  isDeleted: { type: Boolean, default: false },
  // Like feature
  likedUsers: { type: [Number], default: [] },
  likeCount: { type: Number, default: 0 },
  winnerUserId: { type: Number },
  winnerNickname: { type: String, trim: true, maxlength: 64 },
  // Settlement flag to prevent double-charging on retries
  isSettled: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

AuctionItemSchema.index({ status: 1, endAt: 1 });
AuctionItemSchema.index({ tags: 1, endAt: 1 });
AuctionItemSchema.index({ sellerUserId: 1, createdAt: -1 });
AuctionItemSchema.index({ winnerUserId: 1 });

module.exports =
  mongoose.models.AuctionItem || mongoose.model("AuctionItem", AuctionItemSchema);
