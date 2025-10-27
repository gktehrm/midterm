"use strict";

const fs = require("fs");
const path = require("path");

const uploadRoot = path.join(__dirname, "..", "uploads");

const ensureDir = (targetPath) => {
  if (!fs.existsSync(targetPath)) {
    fs.mkdirSync(targetPath, { recursive: true });
  }
};

const resolveUploadPath = (...segments) => path.join(uploadRoot, ...segments);

ensureDir(uploadRoot);

module.exports = {
  uploadRoot,
  ensureDir,
  resolveUploadPath,
};
