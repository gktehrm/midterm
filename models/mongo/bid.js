"use strict";

const mongoose = require("mongoose");

const { Schema } = mongoose;

const BidSchema = new Schema(
  {
    auction: {
      type: Schema.Types.ObjectId,
      ref: "AuctionItem",
      required: true,
    },
    bidderUserId: { type: Number, required: true },
    bidderNickname: { type: String, required: true, trim: true, maxlength: 64 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "KRW", uppercase: true },
    isWinning: { type: Boolean, default: false },
    clientIp: { type: String, maxlength: 45 },
    userAgent: { type: String, maxlength: 255 },
  },
  { timestamps: true }
);

BidSchema.index({ auction: 1, createdAt: -1 });
BidSchema.index({ bidderUserId: 1, createdAt: -1 });
BidSchema.index({ auction: 1, amount: -1 });

module.exports = mongoose.models.Bid || mongoose.model("Bid", BidSchema);
