"use strict";

const mongoose = require("mongoose");
const config = require("../config");
const logger = require("../utils/logger");
require("./mongo");

mongoose.set("strictQuery", false);

let isConnected = false;

const connect = async () => {
  if (isConnected) {
    return mongoose.connection;
  }
  try {
    await mongoose.connect(config.mongo.uri, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: config.env !== "production",
    });
    isConnected = true;
    logger.info("MongoDB connected");
  } catch (error) {
    logger.error("MongoDB connection error", { error });
    throw error;
  }
  return mongoose.connection;
};

mongoose.connection.on("disconnected", () => {
  isConnected = false;
  logger.warn("MongoDB disconnected");
});

mongoose.connection.on("error", (error) => {
  logger.error("MongoDB connection error event", { error });
});

mongoose.connection.on("reconnected", () => {
  isConnected = true;
  logger.info("MongoDB reconnected");
});

const disconnect = async () => {
  if (!isConnected) {
    return;
  }
  await mongoose.disconnect();
  isConnected = false;
};

// Attempt initial connection when module is loaded.
connect().catch((error) => {
  logger.error("Initial MongoDB connection failed", { error });
});

module.exports = {
  connect,
  disconnect,
  connection: mongoose.connection,
  isConnected: () => isConnected,
};
