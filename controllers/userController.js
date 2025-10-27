"use strict";

const authService = require("../services/authService");
const nicknameService = require("../services/nicknameService");
const dashboardService = require("../services/dashboardService");

const SESSION_DURATION_MS = 1000 * 60 * 60 * 6;

const attachSession = async (req, user) => {
  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      req.session.isAdmin = !!user.isAdmin;
      req.session.cookie.maxAge = SESSION_DURATION_MS;
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  await authService.persistSession({
    userId: user.id,
    sessionToken: req.sessionID,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    expiresAt,
  });
};

const signup = async (req, res) => {
  const user = await authService.registerUser(req.body);
  await attachSession(req, user);
  const isForm = (req.headers["content-type"] || "").includes("application/x-www-form-urlencoded");
  const wantsHtml = (req.headers.accept || "").includes("text/html");
  if (isForm || wantsHtml) {
    res.redirect("/account");
    return;
  }
  res.status(201).json({ user });
};

const login = async (req, res) => {
  const user = await authService.loginUser(req.body);
  await attachSession(req, user);
  const isForm = (req.headers["content-type"] || "").includes("application/x-www-form-urlencoded");
  const wantsHtml = (req.headers.accept || "").includes("text/html");
  if (isForm || wantsHtml) {
    res.redirect("/account");
    return;
  }
  res.json({ user });
};

const logout = async (req, res) => {
  await authService.logoutUser({ sessionToken: req.sessionID });
  await new Promise((resolve, reject) => {
    req.session.destroy((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
  res.status(204).end();
};

const profile = async (req, res) => {
  const profileData = await authService.getProfile(req.user.id);
  res.json(profileData);
};

const updateNickname = async (req, res) => {
  const { nickname } = req.body;
  const result = await authService.updateNickname(req.user.id, nickname);
  res.json(result);
};

const reputationHistory = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const history = await authService.getReputationHistory(
    req.user.id,
    page,
    pageSize
  );
  res.json(history);
};

const nicknameSuggestion = async (req, res) => {
  const nickname = await nicknameService.issueNickname();
  res.json({ nickname });
};

const dashboardStats = async (req, res) => {
  const stats = await dashboardService.getUserDashboardStats(req.user.id);
  res.json(stats);
};

const transactions = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const data = await authService.listTransactions(req.user.id, page, pageSize);
  res.json(data);
};
const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const result = await authService.changePassword(req.user.id, currentPassword, newPassword);
  res.json(result);
};
const walletHistory = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const walletService = require("../services/walletService");
  const data = await walletService.listHistory(req.user.id, page, pageSize);
  res.json(data);
};
const clearWalletHistory = async (req, res) => {
  const walletService = require("../services/walletService");
  const result = await walletService.clearHistory(req.user.id);
  res.json(result);
};
module.exports = {
  signup,
  login,
  logout,
  profile,
  updateNickname,
  reputationHistory,
  nicknameSuggestion,
  dashboardStats,
  transactions,
};

// Wallet charge handler
const chargeWallet = async (req, res) => {
  const { amount, method } = req.body || {};
  const result = await authService.chargeWallet(req.user.id, amount, method);
  res.status(201).json(result);
};

module.exports.chargeWallet = chargeWallet;
module.exports.walletHistory = walletHistory;
module.exports.changePassword = changePassword;
module.exports.changeStudentId = async (req, res) => {
  const { studentId } = req.body || {};
  const result = await authService.updateStudentId(req.user.id, studentId);
  res.json(result);
};
module.exports.changeEmail = async (req, res) => {
  const { email } = req.body || {};
  const result = await authService.updateEmail(req.user.id, email);
  res.json(result);
};
module.exports.changeRealName = async (req, res) => {
  const { realName } = req.body || {};
  const result = await authService.updateRealName(req.user.id, realName);
  res.json(result);
};
module.exports.clearWalletHistory = clearWalletHistory;
