"use strict";

const mongoose = require("mongoose");

const {
  Schema,
  Types: { ObjectId },
} = mongoose;

const CommentSchema = new Schema(
  {
    auction: {
      type: ObjectId,
      ref: "AuctionItem",
      required: true,
      index: true,
    },
    userId: {
      type: Number,
      required: true,
      index: true,
    },
    nickname: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    isPinned: {
      type: Boolean,
      default: false,
      index: true,
    },
    hasProfanity: {
      type: Boolean,
      default: false,
    },
    editedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

CommentSchema.index({ auction: 1, createdAt: -1 });
CommentSchema.index({ auction: 1, isPinned: -1, createdAt: -1 });

module.exports = mongoose.models.AuctionComment || mongoose.model("AuctionComment", CommentSchema);
