"use strict";

module.exports = (label) => {
  const error = new Error(`${label} is not implemented yet`);
  error.status = 501;
  return error;
};
