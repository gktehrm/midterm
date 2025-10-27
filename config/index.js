"use strict";

const path = require("path");
const dotenv = require("dotenv");

// Load .env file only once when module is imported.
dotenv.config({
  path: process.env.ENV_FILE
    ? path.resolve(process.cwd(), process.env.ENV_FILE)
    : path.resolve(process.cwd(), ".env"),
});

const resolveEnv = (name, fallback, { required = false } = {}) => {
  const value = process.env[name];
  if (value !== undefined && value !== "") {
    return value;
  }
  if (fallback !== undefined) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[config] Using fallback value for ${name}. Set this in your environment.`
      );
    }
    return fallback;
  }
  if (required) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return undefined;
};

module.exports = {
  env: process.env.NODE_ENV || "development",
  port: Number(resolveEnv("PORT", "8864")) || 8864,
  sessionSecret: resolveEnv("SESSION_SECRET", "uni_bid_secret", {
    required: false,
  }),
  mariaDb: {
    host: resolveEnv("MARIADB_HOST", "localhost", { required: false }),
    port: Number(resolveEnv("MARIADB_PORT", "3306")),
    user: resolveEnv("MARIADB_USER", "root", { required: false }),
    password: resolveEnv("MARIADB_PASSWORD", "123123", { required: false }),
    database: resolveEnv("MARIADB_DATABASE", "202311640", { required: false }),
    connectionLimit: Number(resolveEnv("MARIADB_POOL_SIZE", "10")) || 10,
  },
  mongo: {
    uri: resolveEnv("MONGO_URI", "mongodb://localhost:27017/202311640", {
      required: false,
    }),
  },
};
