"use strict";

const mongoose = require("mongoose");

const { Schema } = mongoose;

const ReputationSnapshotSchema = new Schema(
  {
    userId: { type: Number, required: true },
    nickname: { type: String, required: true, trim: true, maxlength: 64 },
    reputation: { type: Number, required: true },
    reason: { type: String, trim: true, maxlength: 255 },
    source: {
      type: String,
      enum: ["bid", "trade", "report", "manual", "system"],
      default: "system",
    },
    metadata: { type: Map, of: Schema.Types.Mixed },
    recordedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

ReputationSnapshotSchema.index({ userId: 1, recordedAt: -1 });

module.exports =
  mongoose.models.ReputationSnapshot ||
  mongoose.model("ReputationSnapshot", ReputationSnapshotSchema);
