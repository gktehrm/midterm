"use strict";

const settingsService = require("../services/settingsService");

const get = async (req, res) => {
  const settings = await settingsService.getSettings(req.user.id);
  res.json(settings);
};

const create = async (req, res) => {
  const settings = await settingsService.saveSettings(req.user.id, req.body);
  res.status(201).json(settings);
};

const update = async (req, res) => {
  const settings = await settingsService.saveSettings(req.user.id, req.body);
  res.json(settings);
};

const remove = async (req, res) => {
  const settings = await settingsService.deleteSettings(req.user.id);
  res.json(settings);
};

module.exports = {
  get,
  create,
  update,
  remove,
};

// Partial update: theme only
module.exports.updateTheme = async (req, res) => {
  const { theme } = req.body || {};
  const settings = await settingsService.saveSettings(req.user.id, { theme });
  res.json(settings);
};

// Partial update: accent color only
module.exports.updateAccent = async (req, res) => {
  const { accentColor } = req.body || {};
  const settings = await settingsService.saveSettings(req.user.id, { accentColor });
  res.json(settings);
};
