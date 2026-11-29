require("dotenv").config();
const mysql = require("mysql2");

// TiDB Cloud Starter requires TLS. For local MySQL, leave DB_SSL unset/false.
const ssl = String(process.env.DB_SSL || "false").toLowerCase() === "true"
  ? { minVersion: "TLSv1.2" }
  : undefined;

const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 5),
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

db.getConnection((err, connection) => {
  if (err) {
    console.error("Database connection failed:", err.message);
    return;
  }

  console.log("MediCore Database Connected!");
  connection.release();
});

module.exports = db;
