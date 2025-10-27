"use strict";

const bcrypt = require("bcrypt");
const mariaDb = require("../models/mariadb");
const logger = require("../utils/logger");
const nicknameService = require("./nicknameService");

const NICKNAME_CHANGE_INTERVAL_MS = 1000 * 60 * 60 * 24; // 24 hours
const SESSION_DURATION_MS = 1000 * 60 * 60 * 6; // 6 hours
// Prevent duplicate reputation events of the same type within a short window
const REPUTATION_DEDUPE_WINDOW_MS = 1000 * 5; // 5 seconds

const normalizeUser = (row) => {
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    studentId: row.student_id,
    email: row.email,
    realName: row.real_name,
    nickname: row.nickname,
    nicknameLastChangedAt: row.nickname_last_changed_at,
    balance: Number(row.balance ?? 0),
    reputation: row.reputation,
    isAdmin: row.is_admin === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const registerUser = async ({ studentId, email, password, realName }) => {
  if (!studentId || !email || !password || !realName) {
    const error = new Error("studentId, email, password, and realName are required");
    error.status = 400;
    throw error;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  // Create user inside a transaction
  return mariaDb.withTransaction(async (connection) => {
    const [existing] = await connection.execute(
      "SELECT id, student_id, email FROM users WHERE student_id = ? OR email = ? LIMIT 1",
      [studentId, email]
    );

    if (existing && existing.length > 0) {
      const conflict = existing[0].student_id === studentId ? "studentId" : "email";
      const error = new Error(`${conflict} already registered`);
      error.status = 409;
      throw error;
    }

    const nickname = await nicknameService.issueNickname({ connection });

    const [result] = await connection.execute(
      `INSERT INTO users (student_id, email, real_name, password_hash, nickname, nickname_last_changed_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [studentId, email, realName, passwordHash, nickname]
    );

    const userId = result.insertId;

    await connection.execute(
      `INSERT INTO nickname_history (user_id, old_nickname, new_nickname)
       VALUES (?, ?, ?)`,
      [userId, nickname, nickname]
    );

    logger.info("User registered", { userId, studentId });

    return {
      id: userId,
      nickname,
      studentId,
      email,
      reputation: 0,
      isAdmin: false,
    };
  });
};

const findUserByStudentId = async (studentId) => {
  const rows = await mariaDb.query(
    "SELECT id, student_id, email, real_name, password_hash, nickname, nickname_last_changed_at, balance, reputation, is_admin, created_at, updated_at FROM users WHERE student_id = ? LIMIT 1",
    [studentId]
  );
  return rows[0] || null;
};

const findUserById = async (userId) => {
  const rows = await mariaDb.query(
    "SELECT id, student_id, email, real_name, nickname, nickname_last_changed_at, balance, reputation, is_admin, created_at, updated_at FROM users WHERE id = ? LIMIT 1",
    [userId]
  );
  return rows[0] || null;
};

const persistSession = async ({ userId, sessionToken, ip, userAgent, expiresAt }) => {
  if (!userId || !sessionToken) {
    return;
  }
  await mariaDb.execute(
    `INSERT INTO sessions (user_id, session_token, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       ip_address = VALUES(ip_address),
       user_agent = VALUES(user_agent),
       expires_at = VALUES(expires_at),
       created_at = VALUES(created_at)`,
    [userId, sessionToken, ip || null, userAgent || null, expiresAt]
  );
};

const loginUser = async ({ studentId, password }) => {
  if (!studentId || !password) {
    const error = new Error("studentId and password are required");
    error.status = 400;
    throw error;
  }

  const user = await findUserByStudentId(studentId);
  if (!user) {
    const error = new Error("Invalid credentials");
    error.status = 401;
    throw error;
  }

  const match = await bcrypt.compare(password, user.password_hash);
  if (!match) {
    const error = new Error("Invalid credentials");
    error.status = 401;
    throw error;
  }

  logger.info("User logged in", { userId: user.id, studentId });

  return normalizeUser(user);
};

const logoutUser = async ({ sessionToken }) => {
  if (!sessionToken) {
    return;
  }
  await mariaDb.execute("DELETE FROM sessions WHERE session_token = ?", [sessionToken]);
};

// Change password for the current user
const changePassword = async (userId, currentPassword, newPassword) => {
  if (!userId) {
    const error = new Error("Authentication required");
    error.status = 401;
    throw error;
  }
  if (!currentPassword || !newPassword) {
    const error = new Error("currentPassword and newPassword are required");
    error.status = 400;
    throw error;
  }
  if (String(newPassword).length < 6) {
    const error = new Error("New password must be at least 6 characters");
    error.status = 400;
    throw error;
  }
  return mariaDb.withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      "SELECT id, password_hash FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );
    const user = rows[0];
    if (!user) {
      const error = new Error("User not found");
      error.status = 404;
      throw error;
    }
    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) {
      const error = new Error("Invalid current password");
      error.status = 401;
      throw error;
    }
    const hash = await bcrypt.hash(newPassword, 12);
    await connection.execute(
      "UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?",
      [hash, userId]
    );
    return { changed: true };
  });
};

const getProfile = async (userId) => {
  if (!userId) {
    const error = new Error("Authentication required");
    error.status = 401;
    throw error;
  }

  const user = await findUserById(userId);
  if (!user) {
    const error = new Error("User not found");
    error.status = 404;
    throw error;
  }

  const recentReputationEvents = await mariaDb.query(
    `SELECT reason, delta, resulting_score, created_at
     FROM reputation_events
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT 5`,
    [userId]
  );

  return {
    ...normalizeUser(user),
    recentReputationEvents,
  };
};

// Wallet: charge funds into the user's balance
const chargeWallet = async (userId, amount, method) => {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    const error = new Error("충전 금액이 올바르지 않습니다.");
    error.status = 400;
    throw error;
  }
  const paymentMethod = (method || "").toString().slice(0, 32) || null;

  const result = await mariaDb.withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      "SELECT id, balance FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );
    const user = rows[0];
    if (!user) {
      const error = new Error("User not found");
      error.status = 404;
      throw error;
    }
    const nextBalance = Number(user.balance || 0) + numericAmount;
    await connection.execute(
      "UPDATE users SET balance = ? WHERE id = ?",
      [nextBalance, userId]
    );
    return { balance: nextBalance };
  });

  // Also reflect in wallet_balance and wallet_transactions via walletService
  try {
    const walletService = require("./walletService");
    await walletService.addTransaction(
      userId,
      "DEPOSIT",
      numericAmount,
      paymentMethod ? `충전 (${paymentMethod})` : "충전"
    );
  } catch (_) {}
  return result;
};

// Wallet: attempt to debit user for a bid/purchase
const debitForBid = async (userId, amount, reference) => {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    const error = new Error("금액이 올바르지 않습니다.");
    error.status = 400;
    throw error;
  }
  return mariaDb.withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      "SELECT id, balance FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );
    const user = rows[0];
    if (!user) {
      const error = new Error("User not found");
      error.status = 404;
      throw error;
    }
    const current = Number(user.balance || 0);
    if (current < numericAmount) {
      const error = new Error("금액이 부족합니다");
      error.status = 402;
      throw error;
    }
    const next = current - numericAmount;
    await connection.execute("UPDATE users SET balance = ? WHERE id = ?", [next, userId]);
    // Record in wallet ledger as SPEND for compatibility
    try {
      const walletService = require("./walletService");
      await walletService.addTransaction(userId, "SPEND", numericAmount, reference ? `입찰 지출 (${reference})` : "입찰 지출");
    } catch (_) {}
    return { balance: next };
  });
};

const updateNickname = async (userId, nickname) => {
  if (!userId) {
    const error = new Error("Authentication required");
    error.status = 401;
    throw error;
  }
  if (!nickname || nickname.length < 4) {
    const error = new Error("Nickname must be at least 4 characters");
    error.status = 400;
    throw error;
  }

  return mariaDb.withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      "SELECT id, nickname, nickname_last_changed_at FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );
    const user = rows[0];
    if (!user) {
      const error = new Error("User not found");
      error.status = 404;
      throw error;
    }

    if (user.nickname === nickname) {
      return { nickname, changed: false };
    }

    if (user.nickname_last_changed_at) {
      const lastChanged = new Date(user.nickname_last_changed_at);
      const now = new Date();
      if (now.getTime() - lastChanged.getTime() < NICKNAME_CHANGE_INTERVAL_MS) {
        const error = new Error("Nickname can only be changed once every 24 hours");
        error.status = 429;
        throw error;
      }
    }

    const available = await nicknameService.isNicknameAvailable(nickname, {
      connection,
    });
    if (!available) {
      const error = new Error("Nickname is already in use");
      error.status = 409;
      throw error;
    }

    await connection.execute(
      `UPDATE users
       SET nickname = ?, nickname_last_changed_at = NOW()
       WHERE id = ?`,
      [nickname, userId]
    );

    await connection.execute(
      `INSERT INTO nickname_history (user_id, old_nickname, new_nickname)
       VALUES (?, ?, ?)`,
      [userId, user.nickname, nickname]
    );

    return { nickname, changed: true };
  });
};

const getReputationHistory = async (userId, page = 1, pageSize = 20) => {
  if (!userId) {
    const error = new Error("Authentication required");
    error.status = 401;
    throw error;
  }
  const limit = Math.min(pageSize, 50);
  const offset = (Math.max(page, 1) - 1) * limit;

  const [items, totalRows] = await Promise.all([
    mariaDb.query(
      `SELECT reason, delta, resulting_score, source, reference_id, created_at
       FROM reputation_events
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [userId, limit, offset]
    ),
    mariaDb.query(
      `SELECT COUNT(1) AS total
       FROM reputation_events
       WHERE user_id = ?`,
      [userId]
    ),
  ]);

  const total = totalRows[0]?.total || 0;

  return {
    items,
    page,
    pageSize: limit,
    total,
  };
};

const addReputationEvent = async ({
  userId,
  delta,
  reason,
  source,
  referenceId,
}) => {
  if (!userId || !delta) {
    return;
  }

  await mariaDb.withTransaction(async (connection) => {
    // Safeguard: skip if the same user triggered the same event type recently
    // Event type is defined by (source, reason) to coalesce bursty duplicates
    try {
      const since = new Date(Date.now() - REPUTATION_DEDUPE_WINDOW_MS);
      const [recent] = await connection.execute(
        `SELECT id
         FROM reputation_events
         WHERE user_id = ? AND source = ? AND reason = ? AND created_at >= ?
         LIMIT 1`,
        [userId, source || "system", reason || "", since]
      );
      if (recent && recent.length > 0) {
        // Deduplicated: do not adjust reputation or insert another event
        return;
      }
    } catch (_) {
      // On any failure of dedupe check, continue rather than blocking the event
    }
    const [rows] = await connection.execute(
      "SELECT reputation FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );
    const user = rows[0];
    if (!user) {
      return;
    }
    const resultingScore = Number(user.reputation) + Number(delta);
    await connection.execute(
      `UPDATE users
       SET reputation = ?, updated_at = NOW()
       WHERE id = ?`,
      [resultingScore, userId]
    );
    const createdAt = new Date();
    await connection.execute(
      `INSERT INTO reputation_events (user_id, delta, resulting_score, reason, source, reference_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, delta, resultingScore, reason, source || "system", referenceId || null, createdAt]
    );
  });
};

const listSessions = async (userId) => {
  const rows = await mariaDb.query(
    `SELECT session_token AS id, ip_address, user_agent, expires_at, created_at
     FROM sessions
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId]
  );
  return rows.map((row) => ({
    id: row.id,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));
};

const deleteSession = async (userId, sessionId) => {
  if (!sessionId) {
    const error = new Error("sessionId is required");
    error.status = 400;
    throw error;
  }
  const result = await mariaDb.execute(
    `DELETE FROM sessions
     WHERE user_id = ? AND session_token = ?`,
    [userId, sessionId]
  );
  if (result.affectedRows === 0) {
    const error = new Error("Session not found");
    error.status = 404;
    throw error;
  }
};

const listTransactions = async (userId, page = 1, pageSize = 20) => {
  const limit = Math.min(Number(pageSize) || 20, 50);
  const offset = (Math.max(Number(page) || 1, 1) - 1) * limit;
  const [items, totalRows] = await Promise.all([
    mariaDb.query(
      `SELECT type, amount, auction_mongo_id, auction_title, counterparty, created_at
       FROM user_transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [userId, limit, offset]
    ),
    mariaDb.query(
      `SELECT COUNT(1) AS total FROM user_transactions WHERE user_id = ?`,
      [userId]
    ),
  ]);
  const total = totalRows[0]?.total || 0;
  return { items, page: Math.max(Number(page) || 1, 1), pageSize: limit, total };
};

module.exports = {
  registerUser,
  loginUser,
  logoutUser,
  getProfile,
  updateNickname,
  getReputationHistory,
  persistSession,
  addReputationEvent,
  listSessions,
  deleteSession,
  chargeWallet,
  debitForBid,
  listTransactions,
  changePassword,
};

// Update studentId with uniqueness check
module.exports.updateStudentId = async (userId, studentId) => {
  const newId = String(studentId || '').trim();
  if (!newId) {
    const error = new Error('studentId is required');
    error.status = 400;
    throw error;
  }
  const [dup] = await mariaDb.execute(
    'SELECT id FROM users WHERE student_id = ? AND id <> ? LIMIT 1',
    [newId, userId]
  );
  if (dup && dup.length > 0) {
    const error = new Error('studentId already registered');
    error.status = 409;
    throw error;
  }
  await mariaDb.execute('UPDATE users SET student_id = ?, updated_at = NOW() WHERE id = ?', [newId, userId]);
  return { studentId: newId };
};

// Update email with basic validation and uniqueness check
module.exports.updateEmail = async (userId, email) => {
  const value = String(email || '').trim();
  if (!value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    const error = new Error('Valid email is required');
    error.status = 400;
    throw error;
  }
  const [dup] = await mariaDb.execute(
    'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1',
    [value, userId]
  );
  if (dup && dup.length > 0) {
    const error = new Error('email already registered');
    error.status = 409;
    throw error;
  }
  await mariaDb.execute('UPDATE users SET email = ?, updated_at = NOW() WHERE id = ?', [value, userId]);
  return { email: value };
};

// Update real name
module.exports.updateRealName = async (userId, realName) => {
  const value = String(realName || '').trim();
  if (!value) {
    const error = new Error('realName is required');
    error.status = 400;
    throw error;
  }
  await mariaDb.execute('UPDATE users SET real_name = ?, updated_at = NOW() WHERE id = ?', [value, userId]);
  return { realName: value };
};
