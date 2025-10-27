"use strict";

const logger = require("../utils/logger");

// Global error handler placeholder.
module.exports = (err, req, res, next) => {
  logger.error("Unhandled error", { error: err });
  const status = err.status || 500;
  res.status(status).json({
    message: err.message || "Internal server error",
  });
};
