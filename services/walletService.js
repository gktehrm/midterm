"use strict";

const mariaDb = require("../models/mariadb");
const logger = require("../utils/logger");

const TYPES = new Set(["DEPOSIT", "SPEND", "EARN", "WITHDRAW"]);
const TYPE_ALIASES = new Map([
  ["WITHDRAW", "SPEND"],
  ["PURCHASE", "SPEND"],
  ["DEBIT_BID", "SPEND"],
  ["CHARGE", "DEPOSIT"],
  ["REFUND", "EARN"],
]);

const addTransaction = async (userId, type, amount, description = null) => {
  const numericUserId = Number(userId);
  const numericAmount = Number(amount);
  let upperType = String(type || "").toUpperCase();
  if (!TYPES.has(upperType) && TYPE_ALIASES.has(upperType)) {
    upperType = TYPE_ALIASES.get(upperType);
  }
  if (!TYPES.has(upperType)) {
    const err = new Error("Invalid wallet transaction type");
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(numericUserId) || numericUserId <= 0) {
    const err = new Error("Invalid user id for wallet transaction");
    err.status = 400;
    throw err;
  }
  if (!TYPES.has(upperType)) {
    const err = new Error("Invalid wallet transaction type");
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    const err = new Error("Invalid wallet transaction amount");
    err.status = 400;
    throw err;
  }

  return mariaDb.withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      "SELECT id, wallet_balance FROM users WHERE id = ? FOR UPDATE",
      [numericUserId]
    );
    const user = rows[0];
    if (!user) {
      const err = new Error("User not found");
      err.status = 404;
      throw err;
    }
    const current = Number(user.wallet_balance || 0);
    let next = current;
    if (upperType === "DEPOSIT" || upperType === "EARN") {
      next = current + numericAmount;
    } else if (upperType === "SPEND") {
      if (current < numericAmount) {
        const err = new Error("지갑 잔액이 부족합니다.");
        err.status = 402;
        throw err;
      }
      next = current - numericAmount;
    }

    await connection.execute(
      "UPDATE users SET wallet_balance = ?, updated_at = NOW() WHERE id = ?",
      [next, numericUserId]
    );

    const createdAt = new Date();
    await connection.execute(
      `INSERT INTO wallet_transactions (user_id, type, amount, description, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [numericUserId, upperType, numericAmount, description || null, createdAt]
    );

    logger.info("Wallet transaction recorded", {
      userId: numericUserId,
      type: upperType,
      amount: numericAmount,
      next,
    });
    return { balance: next, type: upperType };
  });
};

const listHistory = async (userId, page = 1, pageSize = 20) => {
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId) || numericUserId <= 0) {
    const err = new Error("Invalid user id for wallet history");
    err.status = 400;
    throw err;
  }
  const limit = Math.min(Number(pageSize) || 20, 50);
  const offset = (Math.max(Number(page) || 1, 1) - 1) * limit;
  const [items, totalRows] = await Promise.all([
    mariaDb.query(
      `SELECT id, type, amount, description, created_at
       FROM wallet_transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [numericUserId, limit, offset]
    ),
    mariaDb.query(
      `SELECT COUNT(1) AS total FROM wallet_transactions WHERE user_id = ?`,
      [numericUserId]
    ),
  ]);
  const total = totalRows[0]?.total || 0;
  return { items, page: Math.max(Number(page) || 1, 1), pageSize: limit, total };
};

module.exports = {
  addTransaction,
  listHistory,
};

module.exports.clearHistory = async (userId) => {
  const numericUserId = Number(userId);
  if (!Number.isFinite(numericUserId) || numericUserId <= 0) {
    const err = new Error("Invalid user id for wallet history");
    err.status = 400;
    throw err;
  }
  const result = await mariaDb.execute(
    `DELETE FROM wallet_transactions WHERE user_id = ?`,
    [numericUserId]
  );
  const affected = (Array.isArray(result) ? result[0] : result)?.affectedRows ?? 0;
  return { success: true, affected: Number(affected) };
};
