"use strict";

const express = require("express");
const asyncHandler = require("../../utils/asyncHandler");
const adminController = require("../../controllers/adminController");
const { requireAdmin, requireAuth } = require("../../middleware/auth");

const router = express.Router();

router.get("/health", (req, res) => {
  res.json({ status: "ok", scope: "admin" });
});

router.post(
  "/reports",
  requireAuth,
  asyncHandler(adminController.fileReport)
);
router.get("/reports", requireAdmin, asyncHandler(adminController.reports));
router.post(
  "/reports/:id/resolve",
  requireAdmin,
  asyncHandler(adminController.resolve)
);
router.post(
  "/reveal-identity",
  requireAdmin,
  asyncHandler(adminController.revealIdentity)
);
router.get("/audits", requireAdmin, asyncHandler(adminController.auditLogs));

module.exports = router;

router.delete("/auction/:id", requireAdmin, asyncHandler(adminController.deleteAuction));
router.delete("/report/:id", requireAdmin, asyncHandler(adminController.deleteReport));
router.delete("/user/:id", requireAdmin, asyncHandler(adminController.deleteUser));
router.delete("/auctions/ended", requireAdmin, asyncHandler(adminController.cleanupEnded));
