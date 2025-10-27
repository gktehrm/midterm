"use strict";

const mariaDb = require("../models/mariadb");
const logger = require("../utils/logger");

const normaliseIds = (ids = []) => {
  const unique = new Set();
  ids.forEach((value) => {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      unique.add(numeric);
    }
  });
  return Array.from(unique);
};

const fetchReputationMap = async (ids = []) => {
  const normalised = normaliseIds(ids);
  if (!normalised.length) {
    return new Map();
  }

  try {
    const rows = await mariaDb.query(
      `SELECT id, nickname, reputation
       FROM users
       WHERE id IN (?)`,
      [normalised]
    );
    const map = new Map();
    rows.forEach((row) => {
      const numericId = Number(row.id);
      map.set(numericId, {
        id: numericId,
        nickname: row.nickname,
        reputation: Number(row.reputation ?? 0),
      });
    });
    return map;
  } catch (error) {
    logger.error("Failed to fetch reputation map", { error });
    return new Map();
  }
};

const getUserReputation = async (userId) => {
  const numeric = Number(userId);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  const rows = await mariaDb.query(
    `SELECT id, nickname, reputation
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [numeric]
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    id: Number(row.id),
    nickname: row.nickname,
    reputation: Number(row.reputation ?? 0),
  };
};

module.exports = {
  fetchReputationMap,
  getUserReputation,
};
