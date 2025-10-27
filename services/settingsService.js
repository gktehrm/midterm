"use strict";

const mariaDb = require("../models/mariadb");

const DEFAULT_SETTINGS = Object.freeze({
  theme: "light",
  language: "ko",
  timezone: "Asia/Seoul",
  accentColor: "#2563eb",
});

const mapRow = (row) => {
  const base = { ...DEFAULT_SETTINGS };
  if (!row) {
    return base;
  }
  return {
    theme: row.theme || base.theme,
    language: row.language || base.language,
    timezone: row.timezone || base.timezone,
    accentColor: row.accent_color || base.accentColor,
    updatedAt: row.updated_at || null,
  };
};

const validatePayload = (payload = {}) => {
  const result = {};
  if (payload.theme !== undefined) {
    const theme = String(payload.theme || "").trim() || DEFAULT_SETTINGS.theme;
    result.theme = theme.slice(0, 32);
  }
  if (payload.language !== undefined) {
    const language = String(payload.language || "").trim() || DEFAULT_SETTINGS.language;
    result.language = language.slice(0, 16);
  }
  if (payload.timezone !== undefined) {
    const timezone = String(payload.timezone || "").trim() || DEFAULT_SETTINGS.timezone;
    result.timezone = timezone.slice(0, 64);
  }
  if (payload.accentColor !== undefined) {
    const color = String(payload.accentColor || "").trim();
    const isValid =
      /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) || /^rgb(a)?\(/i.test(color);
    result.accentColor = isValid ? color : DEFAULT_SETTINGS.accentColor;
  }
  return result;
};

const getSettings = async (userId) => {
  const rows = await mariaDb.query(
    `SELECT theme, language, timezone, accent_color, updated_at
     FROM user_settings
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );
  return mapRow(rows[0]);
};

const saveSettings = async (userId, payload = {}) => {
  const validated = validatePayload(payload);
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(await getSettings(userId)),
    ...validated,
  };

  await mariaDb.execute(
    `INSERT INTO user_settings
       (user_id, theme, language, timezone, accent_color)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       theme = VALUES(theme),
       language = VALUES(language),
       timezone = VALUES(timezone),
       accent_color = VALUES(accent_color)`,
    [
      userId,
      settings.theme,
      settings.language,
      settings.timezone,
      settings.accentColor,
    ]
  );

  return getSettings(userId);
};

const deleteSettings = async (userId) => {
  await mariaDb.execute(`DELETE FROM user_settings WHERE user_id = ?`, [userId]);
  return { ...DEFAULT_SETTINGS };
};

module.exports = {
  getSettings,
  saveSettings,
  deleteSettings,
  DEFAULT_SETTINGS,
};
