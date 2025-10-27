"use strict";

const recentViewedService = require("../services/recentViewedService");

const add = async (req, res) => {
  const { auctionId } = req.body || {};
  if (!auctionId) {
    return res.status(400).json({ message: "auctionId is required" });
  }
  await recentViewedService.addRecentViewed({ userId: req.user.id, auctionId });
  res.status(201).json({ success: true });
};

const list = async (req, res) => {
  const result = await recentViewedService.listRecentViewed({ userId: req.user.id, limit: 5 });
  res.json(result);
};

module.exports = { add, list };


const remove = async (req, res) => {
  const auctionId = req.params.auctionId;
  if (!auctionId) {
    return res.status(400).json({ message: 'auctionId is required' });
  }
  await recentViewedService.removeRecentViewed({ userId: req.user.id, auctionId });
  res.status(204).send();
};

module.exports.remove = remove;
