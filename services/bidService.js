"use strict";

const mongoose = require("mongoose");
const { AuctionItem, Bid } = require("../models/mongo");
const mariaDb = require("../models/mariadb");
const logger = require("../utils/logger");
const authService = require("./authService");
const { fetchReputationMap } = require("./reputationService");
const {
  emitAuctionBid,
  emitAuctionExtended,
  emitAuctionEnded,
} = require("../utils/socketEvents");

const MAX_PAGE_SIZE = 20;
const DEFAULT_PAGE_SIZE = 10;

const placeBid = async (auctionId, bidPayload) => {
  const { bidderUserId, bidderNickname, amount, currency, clientIp, userAgent } =
    bidPayload;
  if (!bidderUserId || !bidderNickname) {
    const error = new Error("Bidder information missing");
    error.status = 400;
    throw error;
  }

  const bidAmount = Number(amount);
  if (!Number.isFinite(bidAmount) || bidAmount <= 0) {
    const error = new Error("Bid amount must be a positive number");
    error.status = 400;
    throw error;
  }

  const auction = await AuctionItem.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.status = 404;
    throw error;
  }

  const numericBidderId = Number(bidderUserId);
  if (!Number.isFinite(numericBidderId)) {
    const error = new Error("Invalid bidder id");
    error.status = 400;
    throw error;
  }

  // 동일 사용자의 재입찰 허용: 기존 중복 입찰 차단 로직 제거

  const now = new Date();
  if (now < auction.startAt) {
    const error = new Error("Auction has not started yet");
    error.status = 400;
    throw error;
  }
  const statusEnded = auction.status === "ended";
  if (statusEnded && Number(auction.winnerUserId) === numericBidderId) {
    const error = new Error("이미 구매한 족보입니다.");
    error.status = 409;
    throw error;
  }
  if (statusEnded || now >= auction.endAt) {
    const error = new Error("Auction already ended");
    error.status = 400;
    throw error;
  }
  if (auction.status === "cancelled") {
    const error = new Error("Auction has been cancelled");
    error.status = 400;
    throw error;
  }
  if (Number(auction.sellerUserId) === numericBidderId) {
    const error = new Error("Sellers cannot bid on their own auctions");
    error.status = 403;
    throw error;
  }

  const minimumBid = Math.max(auction.currentPrice || 0, auction.startingPrice || 0);
  if (bidAmount <= minimumBid) {
    const error = new Error(`Bid must be higher than current price (${minimumBid})`);
    error.status = 409;
    throw error;
  }

  // If user has previously bid on this auction, enforce higher than their last highest bid
  const userPrevTopBid = await Bid.findOne({
    auction: auction._id,
    bidderUserId: numericBidderId,
  })
    .sort({ amount: -1, createdAt: -1 })
    .lean();
  if (userPrevTopBid && bidAmount <= Number(userPrevTopBid.amount)) {
    const error = new Error("이전 입찰보다 높은 금액을 입력해야 합니다.");
    error.status = 409;
    throw error;
  }

  // Only validate sufficient funds; settlement debits at auction end
  try {
    const rows = await mariaDb.query(
      "SELECT balance FROM users WHERE id = ? LIMIT 1",
      [numericBidderId]
    );
    const balance = Number(rows?.[0]?.balance ?? 0);
    if (!Number.isFinite(balance) || balance < bidAmount) {
      const err = new Error("잔액이 부족합니다.");
      err.status = 402;
      throw err;
    }
  } catch (e) {
    if (e && e.status) throw e;
    throw e;
  }

  const shouldExtend = auction.endAt.getTime() - now.getTime() <= 60 * 1000;
  const newEndAt = shouldExtend ? new Date(now.getTime() + 60 * 1000) : auction.endAt;

  const updatedAuction = await AuctionItem.findOneAndUpdate(
    {
      _id: auction._id,
      currentPrice: auction.currentPrice,
    },
    {
      $set: {
        currentPrice: bidAmount,
        currency: currency || auction.currency,
        status: "active",
        endAt: newEndAt > auction.endAt ? newEndAt : auction.endAt,
        extendedUntil: shouldExtend ? newEndAt : auction.extendedUntil,
      },
      $inc: { bidCount: 1 },
    },
    { new: true }
  );

  if (!updatedAuction) {
    const error = new Error("Bid could not be processed, please try again");
    error.status = 409;
    throw error;
  }

  const bid = await Bid.create({
    auction: updatedAuction._id,
    bidderUserId: numericBidderId,
    bidderNickname,
    amount: bidAmount,
    currency: currency || updatedAuction.currency,
    clientIp,
    userAgent,
    isWinning: true,
  });

  await authService.addReputationEvent({
    userId: numericBidderId,
    delta: 0.5,
    reason: "입찰 참여", // Placed bid
    source: "bid",
    referenceId: bid._id.toString(),
  });

  await Bid.updateMany(
    { auction: updatedAuction._id, _id: { $ne: bid._id } },
    { $set: { isWinning: false } }
  );

  await mariaDb.execute(
    `INSERT INTO auction_audit_logs
       (auction_mongo_id, bid_mongo_id, user_id, nickname, amount, currency)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      updatedAuction._id.toString(),
      bid._id.toString(),
      numericBidderId,
      bidderNickname,
      bidAmount,
      currency || updatedAuction.currency,
    ]
  );

  await authService.addReputationEvent({
    userId: numericBidderId,
    delta: 1,
    reason:"최고가 입찰 달성", // Placed highest bid
    source: "bid",
    referenceId: bid._id.toString(),
  });

  const reputations = await fetchReputationMap(
    [bidderUserId, updatedAuction.sellerUserId, updatedAuction.winnerUserId].filter(
      (value) => value !== undefined && value !== null
    )
  );
  const bidderReputation = reputations.get(Number(bidderUserId))?.reputation ?? null;
  const sellerReputation = reputations.get(Number(updatedAuction.sellerUserId))?.reputation ?? null;
  const winnerReputation =
    reputations.get(Number(updatedAuction.winnerUserId))?.reputation ?? null;

  emitAuctionBid({
    auctionId: updatedAuction._id.toString(),
    bid: {
      id: bid._id.toString(),
      amount: bid.amount,
      currency: bid.currency,
      bidderNickname: bid.bidderNickname,
      bidderReputation,
      createdAt: bid.createdAt,
    },
    auction: {
      currentPrice: updatedAuction.currentPrice,
      endAt: updatedAuction.endAt,
      extendedUntil: updatedAuction.extendedUntil,
      bidCount: updatedAuction.bidCount,
      winnerNickname: updatedAuction.winnerNickname,
      winnerReputation,
      sellerReputation,
      watchersCount: Array.isArray(updatedAuction.watchers)
        ? updatedAuction.watchers.length
        : undefined,
    },
  });

  if (shouldExtend) {
    emitAuctionExtended({
      auctionId: updatedAuction._id.toString(),
      endAt: updatedAuction.endAt,
      extendedUntil: updatedAuction.extendedUntil,
    });
  }

  logger.info("Bid placed", {
    auctionId: updatedAuction._id.toString(),
    bidId: bid._id.toString(),
    bidderUserId: numericBidderId,
  });

  return {
    bid: {
      id: bid._id.toString(),
      amount: bid.amount,
      currency: bid.currency,
      bidderNickname: bid.bidderNickname,
      bidderReputation,
      createdAt: bid.createdAt,
    },
    auction: {
      id: updatedAuction._id.toString(),
      currentPrice: updatedAuction.currentPrice,
      endAt: updatedAuction.endAt,
      extendedUntil: updatedAuction.extendedUntil,
      bidCount: updatedAuction.bidCount,
      winnerNickname: updatedAuction.winnerNickname,
      winnerReputation,
      sellerReputation,
    },
  };
};

const addWinnerToOwners = async (auctionDoc) => {
  try {
    if (!auctionDoc || !auctionDoc.winnerUserId) return;
    const owners = new Set((auctionDoc.owners || []).map((n) => Number(n)));
    owners.add(Number(auctionDoc.winnerUserId));
    auctionDoc.owners = Array.from(owners);
    await auctionDoc.save();
  } catch (_) {}
};

const listBidsForAuction = async (auctionId, page = 1, pageSize = DEFAULT_PAGE_SIZE) => {
  const numericSize = Number(pageSize);
  const limit = Math.min(
    Number.isFinite(numericSize) && numericSize > 0 ? numericSize : DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE
  );
  const currentPage = Math.max(Number(page) || 1, 1);
  const skip = (currentPage - 1) * limit;

  const [items, total] = await Promise.all([
    Bid.find({ auction: auctionId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Bid.countDocuments({ auction: auctionId }),
  ]);

  const reputations = await fetchReputationMap(
    items.map((bid) => bid.bidderUserId)
  );

  return {
    items: items.map((bid) => ({
      id: bid._id.toString(),
      amount: bid.amount,
      currency: bid.currency,
      bidderNickname: bid.bidderNickname,
      bidderReputation:
        reputations.get(Number(bid.bidderUserId))?.reputation ?? null,
      createdAt: bid.createdAt,
    })),
    page: currentPage,
    pageSize: limit,
    total,
  };
};

const listBidsForUser = async (userId, page = 1, pageSize = DEFAULT_PAGE_SIZE) => {
  const numericSize = Number(pageSize);
  const limit = Math.min(
    Number.isFinite(numericSize) && numericSize > 0 ? numericSize : DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE
  );
  const currentPage = Math.max(Number(page) || 1, 1);
  const skip = (currentPage - 1) * limit;

  const [items, total] = await Promise.all([
    Bid.find({ bidderUserId: userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Bid.countDocuments({ bidderUserId: userId }),
  ]);

  const reputations = await fetchReputationMap(
    items.map((bid) => bid.bidderUserId)
  );

  return {
    items: items.map((bid) => ({
      id: bid._id.toString(),
      auctionId: bid.auction instanceof mongoose.Types.ObjectId ? bid.auction.toString() : bid.auction,
      amount: bid.amount,
      currency: bid.currency,
      bidderNickname: bid.bidderNickname,
      bidderReputation:
        reputations.get(Number(bid.bidderUserId))?.reputation ?? null,
      createdAt: bid.createdAt,
    })),
    page: currentPage,
    pageSize: limit,
    total,
  };
};

const removeUserBids = async (auctionId, userId, options = {}) => {
  const { recordReputation = true } = options;
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId)) {
    const error = new Error("Invalid user id");
    error.status = 400;
    throw error;
  }

  const auction = await AuctionItem.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.status = 404;
    throw error;
  }

  const bids = await Bid.find({
    auction: auction._id,
    bidderUserId: numericUserId,
  });
  if (!bids.length) {
    const error = new Error("삭제할 입찰 내역이 없습니다.");
    error.status = 404;
    throw error;
  }

  await Bid.deleteMany({ auction: auction._id, bidderUserId: numericUserId });

  if (recordReputation) {
    await authService.addReputationEvent({
      userId: numericUserId,
      delta: -2,
      reason: "Cancelled bid",
      source: "bid",
      referenceId: auction._id.toString(),
    });
  }

  const [remainingTopBid, remainingCount] = await Promise.all([
    Bid.findOne({ auction: auction._id })
      .sort({ amount: -1, createdAt: -1 })
      .lean(),
    Bid.countDocuments({ auction: auction._id }),
  ]);

  if (remainingTopBid) {
    await Bid.updateMany({ auction: auction._id }, { $set: { isWinning: false } });
    await Bid.updateOne({ _id: remainingTopBid._id }, { $set: { isWinning: true } });
  }

  await AuctionItem.findByIdAndUpdate(auction._id, {
    $set: {
      currentPrice: remainingTopBid ? remainingTopBid.amount : auction.startingPrice,
      bidCount: remainingCount,
      winnerUserId: remainingTopBid ? remainingTopBid.bidderUserId : null,
      winnerNickname: remainingTopBid ? remainingTopBid.bidderNickname : null,
    },
  });
};

// Remove all bids by a user, optionally limited by auction status.
// status: 'ONGOING' removes only from non-ended/non-cancelled auctions.
const removeAllUserBids = async (userId, { status } = {}) => {
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId)) {
    const error = new Error("Invalid user id");
    error.status = 400;
    throw error;
  }
  const bidDocs = await Bid.find({ bidderUserId: numericUserId }).select('auction').lean();
  const auctionIds = Array.from(new Set(bidDocs.map((b) => (b.auction && b.auction.toString && b.auction.toString()) || String(b.auction)).filter(Boolean)));
  if (auctionIds.length === 0) {
    return { removed: 0 };
  }
  const auctions = await AuctionItem.find({ _id: { $in: auctionIds } }).lean();
  const now = new Date();
  const targets = auctions.filter((a) => {
    if (status === 'ONGOING') {
      const ended = String(a.status) === 'ended' || (a.endAt && now >= new Date(a.endAt));
      const cancelled = String(a.status) === 'cancelled';
      return !ended && !cancelled;
    }
    return true;
  });
  let removed = 0;
  for (const a of targets) {
    try {
      await removeUserBids(a._id.toString(), numericUserId, { recordReputation: false });
      removed += 1;
    } catch (_) {}
  }
  if (removed > 0) {
    // Record a single cancellation event for the bulk action
    await authService.addReputationEvent({
      userId: numericUserId,
      delta: -2,
      reason: "Cancelled bid",
      source: "bid",
      referenceId: null,
    });
  }
  return { removed };
};

const finalizeAuction = async (auctionId) => {
  const auction = await AuctionItem.findById(auctionId);
  if (!auction) {
    const error = new Error("Auction not found");
    error.status = 404;
    throw error;
  }

  const now = new Date();
  if (now < auction.endAt) {
    const error = new Error("Auction has not ended yet");
    error.status = 400;
    throw error;
  }

  if (auction.status === "ended" && auction.isSettled) {
    const reputations = await fetchReputationMap(
      [auction.winnerUserId, auction.sellerUserId].filter(
        (value) => value !== undefined && value !== null
      )
    );
    const winnerReputation =
      reputations.get(Number(auction.winnerUserId))?.reputation ?? null;
    const sellerReputation =
      reputations.get(Number(auction.sellerUserId))?.reputation ?? null;

    emitAuctionEnded({
      auctionId: auction._id.toString(),
      endAt: auction.endAt,
      winnerNickname: auction.winnerNickname,
      winnerUserId: auction.winnerUserId,
      winnerReputation,
      sellerReputation,
      amount: auction.currentPrice,
    });
    return {
      status: "ended",
      auction: {
        id: auction._id.toString(),
        endAt: auction.endAt,
        winnerNickname: auction.winnerNickname,
        winnerUserId: auction.winnerUserId,
        winnerReputation,
        sellerReputation,
        currentPrice: auction.currentPrice,
      },
    };
  }

  // Determine winner at end time by highest bid
  const topBid = await Bid.findOne({ auction: auction._id })
    .sort({ amount: -1, createdAt: -1 })
    .lean();
  if (topBid) {
    auction.currentPrice = Number(topBid.amount);
    auction.winnerUserId = Number(topBid.bidderUserId);
    auction.winnerNickname = topBid.bidderNickname;
  } else {
    auction.winnerUserId = null;
    auction.winnerNickname = null;
    auction.currentPrice = Number(auction.startingPrice || 0);
  }

  // Ensure auction is marked ended
  auction.status = "ended";

  // Perform settlement if winner exists and not settled yet
  if (!auction.isSettled && auction.winnerUserId) {
    const price = Number(auction.currentPrice || 0);
    const sellerId = Number(auction.sellerUserId);
    const winnerId = Number(auction.winnerUserId);
    const auctionIdStr = auction._id.toString();
    const auctionTitle = auction.title || "";
    try {
      await mariaDb.withTransaction(async (connection) => {
        const [sellerRows] = await connection.execute(
          "SELECT id, balance, nickname FROM users WHERE id = ? FOR UPDATE",
          [sellerId]
        );
        const sellerRow = sellerRows[0];
        const [winnerRows] = await connection.execute(
          "SELECT id, balance, nickname FROM users WHERE id = ? FOR UPDATE",
          [winnerId]
        );
        const winnerRow = winnerRows[0];
        if (!winnerRow) {
          const err = new Error("Winner not found");
          err.status = 404;
          throw err;
        }
        const winnerBal = Number(winnerRow.balance || 0);
        if (!Number.isFinite(winnerBal) || winnerBal < price) {
          const err = new Error("정산 실패: 낙찰자의 잔액이 부족합니다.");
          err.status = 402;
          throw err;
        }
        const nextWinner = winnerBal - price;
        const nextSeller = Number(sellerRow?.[0]?.balance || 0) + price;
        await connection.execute("UPDATE users SET balance = ?, updated_at = NOW() WHERE id = ?", [nextWinner, winnerId]);
        await connection.execute("UPDATE users SET balance = ?, updated_at = NOW() WHERE id = ?", [nextSeller, sellerId]);
        // Log transactions
        await connection.execute(
          `INSERT INTO user_transactions (user_id, type, amount, auction_mongo_id, auction_title, counterparty)
           VALUES (?, 'WITHDRAW', ?, ?, ?, ?), (?, 'DEPOSIT', ?, ?, ?, ?)` ,
          [
            winnerId,
            price,
            auctionIdStr,
            auctionTitle,
            auction.sellerNickname || String(sellerId),
            sellerId,
            price,
            auctionIdStr,
            auctionTitle,
            auction.winnerNickname || String(winnerId),
          ]
        );
      auction.isSettled = true;
      });
    } catch (e) {
      // If settlement fails due to funds, cancel the auction
      if (e && e.status === 402) {
        auction.status = "cancelled";
        await auction.save();
        return { status: "cancelled", auction: { id: auctionIdStr, currentPrice: auction.currentPrice } };
      };
      throw e;
    }
  }

  await auction.save();

  // Record wallet transactions for winner (SPEND) and seller (EARN)
  try {
    const walletService = require("./walletService");
    if (auction.winnerUserId && Number(auction.currentPrice || 0) > 0) {
      await walletService.addTransaction(
        Number(auction.winnerUserId),
        "SPEND",
        Number(auction.currentPrice),
        `경매 낙찰: ${auction.title || auction._id.toString()}`
      );
    }
    if (auction.sellerUserId && Number(auction.currentPrice || 0) > 0) {
      await walletService.addTransaction(
        Number(auction.sellerUserId),
        "EARN",
        Number(auction.currentPrice),
        `판매 수익: ${auction.title || auction._id.toString()}`
      );
    }
  } catch (_) {}

  if (auction.winnerUserId) {
    // Add to myJokboList equivalent: persist winner as owner
    await addWinnerToOwners(auction);
    await authService.addReputationEvent({
      userId: auction.winnerUserId,
      delta: 3,
      reason: "낙찰 성공", // Won auction
      source: "auction",
      referenceId: auction._id.toString(),
    });
    if (auction.sellerUserId) {
      await authService.addReputationEvent({
        userId: auction.sellerUserId,
        delta: 3,
        reason: "거래 완료", // Auction completed
        source: "auction",
        referenceId: auction._id.toString(),
      });
    }
  } else if (auction.sellerUserId) {
    await authService.addReputationEvent({
      userId: auction.sellerUserId,
      delta: -1,
      reason: "경매 실패", // Auction failed
      source: "auction",
      referenceId: auction._id.toString(),
    });
  }

  const reputations = await fetchReputationMap(
    [auction.winnerUserId, auction.sellerUserId].filter(
      (value) => value !== undefined && value !== null
    )
  );
  const winnerReputation =
    reputations.get(Number(auction.winnerUserId))?.reputation ?? null;
  const sellerReputation =
    reputations.get(Number(auction.sellerUserId))?.reputation ?? null;

  emitAuctionEnded({
    auctionId: auction._id.toString(),
    endAt: auction.endAt,
    winnerNickname: auction.winnerNickname,
    winnerUserId: auction.winnerUserId,
    winnerReputation,
    sellerReputation,
    amount: auction.currentPrice,
  });

  return {
    status: auction.status,
    auction: {
      id: auction._id.toString(),
      endAt: auction.endAt,
      winnerNickname: auction.winnerNickname,
      winnerUserId: auction.winnerUserId,
      winnerReputation,
      sellerReputation,
      currentPrice: auction.currentPrice,
    },
  };
};

module.exports = {
  placeBid,
  listBidsForAuction,
  listBidsForUser,
  removeUserBids,
  removeAllUserBids,
  finalizeAuction,
};
