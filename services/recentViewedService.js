"use strict";

const mariaDb = require("../models/mariadb");
const { AuctionItem } = require("../models/mongo");

const addRecentViewed = async ({ userId, auctionId }) => {
  if (!userId || !auctionId) {
    return { success: false };
  }
  // Upsert (unique by user_id + auction_mongo_id)
  await mariaDb.execute(
    `INSERT INTO user_recent_viewed (user_id, auction_mongo_id)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE created_at = CURRENT_TIMESTAMP`,
    [Number(userId), String(auctionId)]
  );
  // Keep only latest 5 per user
  await mariaDb.execute(
    `DELETE FROM user_recent_viewed
     WHERE user_id = ?
       AND id NOT IN (
         SELECT id FROM (
           SELECT id FROM user_recent_viewed WHERE user_id = ? ORDER BY created_at DESC LIMIT 5
         ) AS t
       )`,
    [Number(userId), Number(userId)]
  );
  return { success: true };
};

const listRecentViewed = async ({ userId, limit = 5 }) => {
  const numeric = Number(userId);
  if (!Number.isFinite(numeric)) {
    return { items: [] };
  }
  const rows = await mariaDb.query(
    `SELECT auction_mongo_id, created_at
     FROM user_recent_viewed
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [numeric, Math.min(Number(limit) || 5, 5)]
  );
  const ids = rows.map((r) => r.auction_mongo_id);
  if (!ids.length) {
    return { items: [] };
  }
  const auctions = await AuctionItem.find({ _id: { $in: ids } }).lean();
  const map = new Map(auctions.map((a) => [a._id.toString(), a]));
  const items = rows
    .map((r) => {
      const a = map.get(String(r.auction_mongo_id));
      if (!a) return null;
      return {
        id: a._id.toString(),
        title: a.title,
        currentPrice: a.currentPrice,
        endAt: a.endAt,
        createdAt: r.created_at,
      };
    })
    .filter(Boolean);
  return { items };
};

const removeRecentViewed = async ({ userId, auctionId }) => {
  if (!userId || !auctionId) return { success: false };
  await mariaDb.execute(
    "DELETE FROM user_recent_viewed WHERE user_id = ? AND auction_mongo_id = ?",
    [Number(userId), String(auctionId)]
  );
  return { success: true };
};

module.exports = {
  addRecentViewed,
  listRecentViewed,
  removeRecentViewed,
};

