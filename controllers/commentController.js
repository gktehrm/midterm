"use strict";

const commentService = require("../services/commentService");

const create = async (req, res) => {
  const comment = await commentService.create(req.params.id, req.body, {
    userId: req.user.id,
    nickname: req.user.nickname,
    isAdmin: req.user.isAdmin,
  });
  res.status(201).json(comment);
};

const list = async (req, res) => {
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 20;
  const comments = await commentService.list(req.params.id, page, pageSize);
  res.json(comments);
};

const update = async (req, res) => {
  const comment = await commentService.update(
    req.params.id,
    req.params.commentId,
    req.body,
    {
      userId: req.user.id,
      isAdmin: req.user.isAdmin,
    }
  );
  res.json(comment);
};

const remove = async (req, res) => {
  const result = await commentService.remove(req.params.id, req.params.commentId, {
    userId: req.user.id,
    isAdmin: req.user.isAdmin,
  });
  res.json(result);
};

module.exports = {
  create,
  list,
  update,
  remove,
};
