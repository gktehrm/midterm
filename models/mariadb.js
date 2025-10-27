"use strict";

const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const config = require("../config");
const logger = require("../utils/logger");

const baseConfig = {
  host: config.mariaDb.host,
  port: config.mariaDb.port,
  user: config.mariaDb.user,
  password: config.mariaDb.password,
  waitForConnections: true,
  connectionLimit: config.mariaDb.connectionLimit,
  queueLimit: 0,
  timezone: "Z",
  multipleStatements: true,
};

let pool;

const createDatabaseIfNeeded = async () => {
  const connection = await mysql.createConnection({
    ...baseConfig,
    database: undefined,
  });
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.mariaDb.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    logger.info("Ensured MariaDB database exists", {
      database: config.mariaDb.database,
    });
  } finally {
    await connection.end();
  }
};

const initialisePool = () => {
  if (pool) {
    return pool;
  }
  pool = mysql.createPool({
    ...baseConfig,
    database: config.mariaDb.database,
  });

  pool.on("connection", async (conn) => {
    logger.debug("MariaDB connection established");
    // Ensure each session uses KST for time functions (NOW(), CURRENT_TIMESTAMP, etc.)
    // This runs once per new physical connection in the pool.
    try {
      // Use promise wrapper explicitly; the connection provided by the 'connection' event
      // is not promise-wrapped by default even when using mysql2/promise.
      await conn.promise().query("SET time_zone = 'Asia/Seoul';");
      logger.debug("MariaDB session time_zone set to Asia/Seoul");
    } catch (error) {
      logger.warn(
        "Failed to set MariaDB session time_zone to Asia/Seoul. Please load timezone tables (mysql_tzinfo_to_sql) and retry.",
        { error: error?.message || error }
      );
    }
  });

  pool.on("error", (error) => {
    logger.error("MariaDB pool error", { error });
  });

  return pool;
};

const initializeSchema = async () => {
  const schemaPath = path.join(__dirname, "..", "data", "mariadb_schema.sql");
  if (!fs.existsSync(schemaPath)) {
    logger.warn("MariaDB schema file not found", { schemaPath });
    return;
  }
  const schema = fs.readFileSync(schemaPath, "utf8");
  const connection = await getConnection();
  try {
    await connection.query(schema);
    logger.info("MariaDB schema synchronised");
  } catch (error) {
    logger.error("MariaDB schema synchronisation failed", { error });
    throw error;
  } finally {
    connection.release();
  }
};

const ensureDatabaseReady = async () => {
  await createDatabaseIfNeeded();
  initialisePool();
  await initializeSchema();
};

const getConnection = async () => {
  if (!pool) {
    initialisePool();
  }
  return pool.getConnection();
};

const query = async (sql, params = []) => {
  const connection = await getConnection();
  try {
    const [rows] = await connection.query(sql, params);
    return rows;
  } finally {
    connection.release();
  }
};

const execute = async (sql, params = []) => {
  const connection = await getConnection();
  try {
    const [result] = await connection.execute(sql, params);
    return result;
  } finally {
    connection.release();
  }
};

const withTransaction = async (handler) => {
  const connection = await getConnection();
  try {
    await connection.beginTransaction();
    const result = await handler(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const close = async () => {
  if (!pool) {
    return;
  }
  await pool.end();
  pool = null;
};

ensureDatabaseReady().catch((error) => {
  logger.error("Failed to prepare MariaDB", { error });
});

module.exports = {
  get pool() {
    if (!pool) {
      initialisePool();
    }
    return pool;
  },
  query,
  execute,
  withTransaction,
  close,
  getConnection,
  ensureDatabaseReady,
};
