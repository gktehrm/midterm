"use strict";

const logger = require("./logger");
const { getIO } = require("./socket");

const emit = (event, payload) => {
  const io = getIO();
  if (!io) {
    logger.warn("Socket emit skipped, IO not initialised", { event });
    return;
  }
  io.emit(event, payload);
};

const emitAuctionBid = ({ auctionId, bid, auction }) => {
  emit("auction:bid", {
    auctionId,
    bid,
    auction,
  });
};

const emitAuctionExtended = ({ auctionId, endAt, extendedUntil }) => {
  emit("auction:extended", {
    auctionId,
    endAt,
    extendedUntil,
  });
};

const emitAuctionEnded = ({
  auctionId,
  endAt,
  winnerNickname,
  winnerUserId,
  winnerReputation,
  sellerReputation,
  amount,
}) => {
  emit("auction:ended", {
    auctionId,
    endAt,
    winnerNickname,
    winnerUserId,
    winnerReputation,
    sellerReputation,
    amount,
  });
};

const emitWatchlistUpdated = ({ auctionId, watchersCount, userId, watched }) => {
  emit("watchlist:updated", {
    auctionId,
    watchersCount,
    userId,
    watched,
  });
};

module.exports = {
  emitAuctionBid,
  emitAuctionExtended,
  emitAuctionEnded,
  emitWatchlistUpdated,
};
