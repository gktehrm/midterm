"use strict";

const logger = require("../utils/logger");
const { AuctionItem } = require("../models/mongo");
const bidService = require("../services/bidService");

const DEFAULT_INTERVAL_MS = 60 * 1000;

let timer;
let running = false;

const finalizeDueAuctions = async () => {
  if (running) {
    return;
  }
  running = true;

  try {
    const now = new Date();
    // Activate scheduled auctions whose startAt has passed (but not yet ended)
    try {
      const activateResult = await AuctionItem.updateMany(
        {
          status: "scheduled",
          startAt: { $lte: now },
          endAt: { $gt: now },
          isDeleted: { $ne: true },
        },
        { $set: { status: "active" } }
      );
      if (activateResult?.modifiedCount > 0) {
        logger.info("Activated scheduled auctions", { count: activateResult.modifiedCount });
      }
    } catch (e) {
      logger.error("Failed to activate scheduled auctions", { error: e });
    }
    const dueAuctions = await AuctionItem.find({
      status: { $in: ["scheduled", "active"] },
      endAt: { $lte: now },
    })
      .select({ _id: 1 })
      .lean();

    if (!dueAuctions.length) {
      return;
    }

    logger.info("Finalizing ended auctions", {
      count: dueAuctions.length,
    });

    for (const auction of dueAuctions) {
      try {
        await bidService.finalizeAuction(auction._id);
      } catch (error) {
        logger.error("Failed to finalize auction", {
          auctionId: auction._id.toString(),
          error,
        });
      }
    }
  } catch (error) {
    logger.error("Auction finalizer run failed", { error });
  } finally {
    running = false;
  }
};

const startAuctionFinalizer = (intervalMs = DEFAULT_INTERVAL_MS) => {
  if (timer) {
    return;
  }

  timer = setInterval(() => {
    finalizeDueAuctions().catch((error) =>
      logger.error("Auction finalizer tick failed", { error })
    );
  }, intervalMs);

  if (typeof timer.unref === "function") {
    timer.unref();
  }

  finalizeDueAuctions().catch((error) =>
    logger.error("Initial auction finalizer run failed", { error })
  );
};

module.exports = {
  startAuctionFinalizer,
  finalizeDueAuctions,
};
