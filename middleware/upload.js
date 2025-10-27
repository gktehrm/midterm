"use strict";

const crypto = require("crypto");
const multer = require("multer");
const path = require("path");
const { ensureDir, resolveUploadPath } = require("../utils/storage");

const AUCTION_UPLOAD_DIR = resolveUploadPath("auction");

ensureDir(AUCTION_UPLOAD_DIR);

const storage = multer.diskStorage({
  destination: (_, __, cb) => {
    cb(null, AUCTION_UPLOAD_DIR);
  },
  filename: (_, file, cb) => {
    const timestamp = Date.now();
    const random = crypto.randomBytes(8).toString("hex");
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${timestamp}-${random}-${safeName}`);
  },
});

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "application/pdf",
]);

const fileFilter = (_, file, cb) => {
  if (ALLOWED_MIME.has(file.mimetype.toLowerCase())) {
    cb(null, true);
    return;
  }
  const error = new Error("Only JPG, PNG, and PDF files are permitted");
  error.status = 400;
  cb(error);
};

const uploadAuctionAssets = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 5,
  },
  fileFilter,
});

module.exports = {
  uploadAuctionAssets,
  AUCTION_UPLOAD_DIR,
};
