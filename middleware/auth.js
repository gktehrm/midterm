"use strict";

const mariaDb = require("../models/mariadb");

const mapUserRow = (row) => ({
  id: row.id,
  studentId: row.student_id,
  nickname: row.nickname,
  reputation: row.reputation,
  isAdmin: row.is_admin === 1,
});

const restoreUser = async (req, res, next) => {
  if (!req.session || !req.session.userId) {
    req.user = null;
    return next();
  }

  try {
    const rows = await mariaDb.query(
      `SELECT id, student_id, nickname, reputation, is_admin
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [req.session.userId]
    );
    const user = rows[0];
    if (!user) {
      req.user = null;
      req.session.destroy?.(() => {});
      return next();
    }
    req.user = mapUserRow(user);
    return next();
  } catch (error) {
    return next(error);
  }
};

const requireAuth = (req, res, next) => {
  if (!req.user) {
    const err = new Error("Authentication required");
    err.status = 401;
    return next(err);
  }
  return next();
};

const requireAdmin = (req, res, next) => {
  if (!req.user) {
    const err = new Error("Authentication required");
    err.status = 401;
    return next(err);
  }
  if (!req.user.isAdmin) {
    const err = new Error("Administrator privileges required");
    err.status = 403;
    return next(err);
  }
  return next();
};

module.exports = {
  restoreUser,
  requireAuth,
  requireAdmin,
};
