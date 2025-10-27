"use strict";

const adminService = require("../services/adminService");

const ensureAdmin = (req) => {
  if (!req.user?.isAdmin) {
    const error = new Error("Admin privileges required");
    error.status = 403;
    throw error;
  }
};

const ensureAuthenticated = (req) => {
  if (!req.user) {
    const error = new Error("Authentication required");
    error.status = 401;
    throw error;
  }
};

const fileReport = async (req, res) => {
  ensureAuthenticated(req);
  const report = await adminService.createReport({
    reporterUserId: req.user.id,
    targetNickname: req.body.targetNickname,
    auctionId: req.body.auctionId,
    category: req.body.category,
    description: req.body.description,
  });
  if (report.reporter) {
    report.reporter.nickname = req.user.nickname;
  }
  res.status(201).json(report);
};

const reports = async (req, res) => {
  ensureAdmin(req);
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const data = await adminService.listReports(page, pageSize);
  res.json(data);
};

const resolve = async (req, res) => {
  ensureAdmin(req);
  const reportId = Number(req.params.id);
  if (!Number.isFinite(reportId)) {
    const error = new Error("Invalid report id");
    error.status = 400;
    throw error;
  }
  const result = await adminService.resolveReport(reportId, req.body, req.user.id);
  res.json(result);
};

const revealIdentity = async (req, res) => {
  ensureAdmin(req);
  const payload = {
    adminUserId: req.user.id,
    targetNickname: req.body.nickname,
    reason: req.body.reason,
  };
  const info = await adminService.revealUserIdentity(
    payload.adminUserId,
    payload.targetNickname,
    payload.reason
  );
  res.json(info);
};

const auditLogs = async (req, res) => {
  ensureAdmin(req);
  const filters = {
    type: req.query.type,
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 50,
  };
  const logs = await adminService.getAuditLogs(filters);
  res.json(logs);
};

module.exports = {
  fileReport,
  reports,
  resolve,
  revealIdentity,
  auditLogs,
};

const deleteAuction = async (req, res) => {
  ensureAdmin(req);
  await adminService.deleteAuctionById(req.params.id);
  res.json({ message: '경매 삭제 완료' });
};

const deleteReport = async (req, res) => {
  ensureAdmin(req);
  await adminService.deleteReportById(req.params.id);
  res.json({ message: '신고 내역 삭제 완료' });
};

const deleteUser = async (req, res) => {
  ensureAdmin(req);
  await adminService.deleteUserById(req.params.id);
  res.json({ message: '계정 삭제 완료' });
};

const cleanupEnded = async (req, res) => {
  ensureAdmin(req);
  const result = await adminService.cleanupEndedAuctions(10);
  res.json({ message: `오래된 종료 경매 ${result.removed}개 삭제 완료` });
};

module.exports.deleteAuction = deleteAuction;
module.exports.deleteReport = deleteReport;
module.exports.deleteUser = deleteUser;
module.exports.cleanupEnded = cleanupEnded;
