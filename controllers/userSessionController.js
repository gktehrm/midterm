"use strict";

const authService = require("../services/authService");

const list = async (req, res) => {
  const sessions = await authService.listSessions(req.user.id);
  res.json({ items: sessions });
};

const remove = async (req, res) => {
  const sessionId = req.params.id;
  await authService.deleteSession(req.user.id, sessionId);

  if (req.sessionStore && typeof req.sessionStore.destroy === "function") {
    await new Promise((resolve) => {
      req.sessionStore.destroy(sessionId, () => resolve());
    });
  }

  if (sessionId === req.sessionID) {
    await new Promise((resolve) => {
      req.session.destroy(() => resolve());
    });
  }

  res.status(204).end();
};

module.exports = {
  list,
  remove,
};
