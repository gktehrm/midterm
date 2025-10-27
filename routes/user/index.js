"use strict";

const express = require("express");
const asyncHandler = require("../../utils/asyncHandler");
const userController = require("../../controllers/userController");
const userSettingsController = require("../../controllers/userSettingsController");
const userSessionController = require("../../controllers/userSessionController");
const userRecentViewedController = require("../../controllers/userRecentViewedController");
const { requireAuth } = require("../../middleware/auth");

const router = express.Router();

router.get("/health", (req, res) => {
  res.json({ status: "ok", scope: "user" });
});

router.post("/signup", asyncHandler(userController.signup));
router.post("/login", asyncHandler(userController.login));
router.post("/logout", requireAuth, asyncHandler(userController.logout));
router.get("/profile", requireAuth, asyncHandler(userController.profile));
router.patch("/nickname", requireAuth, asyncHandler(userController.updateNickname));
// Profile field updates
router.put("/profile/student-id", requireAuth, asyncHandler(userController.changeStudentId));
router.put("/profile/email", requireAuth, asyncHandler(userController.changeEmail));
router.put("/profile/real-name", requireAuth, asyncHandler(userController.changeRealName));
router.get(
  "/nickname/suggestion",
  requireAuth,
  asyncHandler(userController.nicknameSuggestion)
);
router.get(
  "/reputation/history",
  requireAuth,
  asyncHandler(userController.reputationHistory)
);
router.get(
  "/dashboard/stats",
  requireAuth,
  asyncHandler(userController.dashboardStats)
);
router.get(
  "/transactions",
  requireAuth,
  asyncHandler(userController.transactions)
);
// Change password
router.put(
  "/password",
  requireAuth,
  asyncHandler(userController.changePassword)
);
router.get(
  "/wallet/history",
  requireAuth,
  asyncHandler(userController.walletHistory)
);
router.get(
  "/stats",
  requireAuth,
  asyncHandler(userController.dashboardStats)
);

// Wallet: charge funds
router.post(
  "/wallet/charge",
  requireAuth,
  asyncHandler(userController.chargeWallet)
);

router.get("/settings", requireAuth, asyncHandler(userSettingsController.get));
router.post("/settings", requireAuth, asyncHandler(userSettingsController.create));
router.put("/settings", requireAuth, asyncHandler(userSettingsController.update));
router.delete("/settings", requireAuth, asyncHandler(userSettingsController.remove));

// Partial settings updates
router.put(
  "/settings/theme",
  requireAuth,
  asyncHandler(userSettingsController.updateTheme)
);
router.put(
  "/settings/accent",
  requireAuth,
  asyncHandler(userSettingsController.updateAccent)
);


router.get("/sessions", requireAuth, asyncHandler(userSessionController.list));
router.delete("/sessions/:id", requireAuth, asyncHandler(userSessionController.remove));

// Recent viewed exams
router.get(
  "/recent-viewed",
  requireAuth,
  asyncHandler(userRecentViewedController.list)
);
router.post(
  "/recent-viewed",
  requireAuth,
  asyncHandler(userRecentViewedController.add)
);

module.exports = router;

router.delete(
  "/recent-viewed/:auctionId",
  requireAuth,
  asyncHandler(userRecentViewedController.remove)
);

// Clear wallet history
router.delete(
  "/wallet/history",
  requireAuth,
  asyncHandler(userController.clearWalletHistory)
);
