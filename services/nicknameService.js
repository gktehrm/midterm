"use strict";

const crypto = require("crypto");
const mariaDb = require("../models/mariadb");

const adjectives = [
  "Swift",
  "Bright",
  "Silent",
  "Clever",
  "Brave",
  "Mighty",
  "Curious",
  "Lively",
  "Nimble",
  "Radiant",
];

const nouns = [
  "Fox",
  "Eagle",
  "Panther",
  "Otter",
  "Sparrow",
  "Falcon",
  "Dolphin",
  "Tiger",
  "Phoenix",
  "Wolf",
];

const generateCandidate = () => {
  const adjective = adjectives[crypto.randomInt(0, adjectives.length)];
  const noun = nouns[crypto.randomInt(0, nouns.length)];
  const suffix = crypto.randomInt(100, 999);
  return `${adjective}${noun}${suffix}`;
};

const run = async (sql, params, connection) => {
  if (connection) {
    const [rows] = await connection.execute(sql, params);
    return rows;
  }
  return mariaDb.query(sql, params);
};

const isNicknameAvailable = async (nickname, { connection } = {}) => {
  const rows = await run(
    "SELECT COUNT(1) AS count FROM users WHERE nickname = ?",
    [nickname],
    connection
  );
  const count = Array.isArray(rows) ? rows[0]?.count ?? 0 : rows.count ?? 0;
  return Number(count) === 0;
};

const issueNickname = async ({ connection } = {}) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = generateCandidate();
    // eslint-disable-next-line no-await-in-loop
    const available = await isNicknameAvailable(candidate, { connection });
    if (available) {
      return candidate;
    }
  }
  throw new Error("Failed to generate unique nickname after multiple attempts");
};

module.exports = {
  generateCandidate,
  isNicknameAvailable,
  issueNickname,
};
