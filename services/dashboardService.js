"use strict";

const { AuctionItem, Bid } = require("../models/mongo");
const createHttpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const toNumericId = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw createHttpError(400, "Invalid user id");
  }
  return numeric;
};

const getUserDashboardStats = async (userId) => {
  const numericUserId = toNumericId(userId);

  const [bidCount, listingCount, watchCount] = await Promise.all([
    Bid.countDocuments({ bidderUserId: numericUserId }),
    AuctionItem.countDocuments({ sellerUserId: numericUserId }),
    AuctionItem.countDocuments({ watchers: numericUserId }),
  ]);

  return {
    bidCount,
    listingCount,
    watchCount,
  };
};

module.exports = {
  getUserDashboardStats,
};
