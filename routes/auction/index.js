"use strict";

const express = require("express");
const asyncHandler = require("../../utils/asyncHandler");
const auctionController = require("../../controllers/auctionController");
const commentController = require("../../controllers/commentController");
const { requireAuth } = require("../../middleware/auth");
const { uploadAuctionAssets } = require("../../middleware/upload");

const router = express.Router();

router.get("/health", (req, res) => {
  res.json({ status: "ok", scope: "auction" });
});

router.post(
  "/",
  requireAuth,
  uploadAuctionAssets.array("attachments", 5),
  asyncHandler(auctionController.create)
);

router.get("/all", asyncHandler(auctionController.list));
router.get("/", asyncHandler(auctionController.list));
router.get(
  "/seller/dashboard",
  requireAuth,
  asyncHandler(auctionController.sellerDashboard)
);
router.get("/watchlist", requireAuth, asyncHandler(auctionController.watchlist));
router.get("/my/bids", requireAuth, asyncHandler(auctionController.myBids));
// Clear entire watchlist for current user (must be above dynamic :id routes)
router.delete(
  "/watchlist",
  requireAuth,
  asyncHandler(auctionController.clearWatchlist)
);
// Remove all my bids (optionally filter by status=ONGOING) (must be above dynamic :id routes)
router.delete(
  "/my/bids",
  requireAuth,
  asyncHandler(auctionController.removeAllMyBids)
);
router.post(
  "/:id/watch",
  requireAuth,
  asyncHandler(auctionController.toggleWatch)
);
router.post("/:id/bids", requireAuth, asyncHandler(auctionController.placeBid));
router.delete(
  "/:id/bids/my",
  requireAuth,
  asyncHandler(auctionController.removeMyBid)
);
router.get("/:id/bids", asyncHandler(auctionController.auctionBids));
router.post("/:id/recommend", requireAuth, asyncHandler(auctionController.recommend));
router.put("/:id/recommend", requireAuth, asyncHandler(auctionController.setRecommend));
router.post("/:id/like", requireAuth, asyncHandler(auctionController.like));

router.post(
  "/:id/comments",
  requireAuth,
  asyncHandler(commentController.create)
);
router.get("/:id/comments", asyncHandler(commentController.list));
router.put(
  "/:id/comments/:commentId",
  requireAuth,
  asyncHandler(commentController.update)
);
router.delete(
  "/:id/comments/:commentId",
  requireAuth,
  asyncHandler(commentController.remove)
);

router.get("/:id", asyncHandler(auctionController.detail));

router.put(
  "/:id",
  requireAuth,
  uploadAuctionAssets.array("attachments", 5),
  asyncHandler(auctionController.update)
);

// Fine-grained metadata updates (wrappers around updateAuction)
router.put(
  "/:id/title",
  requireAuth,
  asyncHandler(auctionController.updateTitle)
);
router.put(
  "/:id/description",
  requireAuth,
  asyncHandler(auctionController.updateDescription)
);
router.put(
  "/:id/tags",
  requireAuth,
  asyncHandler(auctionController.updateTags)
);
// Update starting price (before start, no bids)
router.put(
  "/:id/starting-price",
  requireAuth,
  asyncHandler(auctionController.updateStartingPrice)
);
// Update start time (before current start)
router.put(
  "/:id/start-at",
  requireAuth,
  asyncHandler(auctionController.updateStartAt)
);
router.put(
  "/:id/deadline",
  requireAuth,
  asyncHandler(auctionController.extendDeadline)
);
router.delete("/:id", requireAuth, asyncHandler(auctionController.cancel));
router.delete(
  "/:id/hard",
  requireAuth,
  asyncHandler(auctionController.hardDelete)
);


router.get(
  "/:id/attachments/:attachmentId",
  requireAuth,
  asyncHandler(auctionController.downloadAttachment)
);

// Preview endpoint for attachments (image/PDF inline preview)
router.get(
  "/:id/attachments/:attachmentId/preview",
  asyncHandler(auctionController.previewAttachment)
);

// Remove attachment (only before start)
router.delete(
  "/:id/attachments/:attachmentId",
  requireAuth,
  asyncHandler(auctionController.removeAttachment)
);

module.exports = router;
