// app.js
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const swaggerUi = require("swagger-ui-express");
const session = require("express-session");

const config = require("./config");
const logger = require("./utils/logger");
const mongoDb = require("./models/mongodb");
const mariaDb = require("./models/mariadb");
const userRouter = require("./routes/user");
const auctionRouter = require("./routes/auction");
const adminRouter = require("./routes/admin");
const errorHandler = require("./middleware/errorHandler");
const { restoreUser } = require("./middleware/auth");
const { requireAdmin } = require("./middleware/auth");
const adminService = require("./services/adminService");
const { initSocket } = require("./utils/socket");
const { startAuctionFinalizer } = require("./jobs/auctionFinalizer");

const app = express();

// Admin destructive endpoints are implemented in routes/admin via controllers.

// 기본 미들웨어
// CORS 설정: 크로스 오리진에서의 쿠키(세션) 포함 허용
const corsOptions = {
  origin: (origin, callback) => {
    // 개발 편의를 위해 모든 오리진 허용. 필요 시 화이트리스트로 제한하세요.
    callback(null, true);
  },
  credentials: true,
};
// 기본 미들웨어
app.use(cors(corsOptions));
// Express 5 + path-to-regexp v6 에서는 '*' 와일드카드가 유효하지 않아
// app.options("*", ...) 사용 시 PathError 가 발생할 수 있습니다.
// CORS 미들웨어가 먼저 헤더를 설정하고, 남은 OPTIONS 요청은 204로 단락합니다.
app.use((req, res, next) => {
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
});
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: config.env === "production",
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 6, // 6 hours
    },
  })
);

app.use(restoreUser);

// 정적 파일 및 뷰 엔진 설정
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use("/public", express.static(path.join(__dirname, "public")));

// Swagger 세팅: 파일을 매 요청 시 다시 읽어 자동 반영되도록 구성
const swaggerPath = path.join(__dirname, "swagger.yaml");
let lastValidSwagger = { openapi: "3.0.0", info: { title: "UniBid API", version: "0.1.0" } };
if (fs.existsSync(swaggerPath)) {
  try {
    lastValidSwagger = yaml.load(fs.readFileSync(swaggerPath, "utf8"));
  } catch (error) {
    logger.error("Failed to load swagger.yaml", { error });
  }
}

// 동적 JSON 엔드포인트: 브라우저 새로고침 시 최신 YAML을 파싱하여 제공
app.get("/openapi.json", (req, res) => {
  try {
    if (fs.existsSync(swaggerPath)) {
      const doc = yaml.load(fs.readFileSync(swaggerPath, "utf8"));
      lastValidSwagger = doc || lastValidSwagger;
    }
  } catch (error) {
    logger.error("Failed to parse swagger.yaml on request", { error });
  }
  res.json(lastValidSwagger);
});

// Swagger UI는 /openapi.json을 불러오므로 서버 재시작 없이 문서 갱신 가능
app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(null, { explorer: true, swaggerOptions: { url: "/openapi.json" } })
);

// 라우터 등록 (추후 상세 구현 예정)
app.use("/user", userRouter);
app.use("/auction", auctionRouter);
app.use("/admin", adminRouter);

// Note: Admin DELETE endpoints are defined in routes/admin and backed by DB.

// EJS 페이지 라우팅
app.get("/", (req, res) => {
  res.render("pages/home", {
    user: req.user || null,
  });
});

app.get("/account", (req, res) => {
  res.render("pages/account", {
    user: req.user || null,
  });
});

app.get("/auctions", (req, res) => {
  res.render("pages/auctions", {
    user: req.user || null,
  });
});

app.get("/support", (req, res) => {
  res.render("pages/support", {
    user: req.user || null,
  });
});

app.get("/about", (req, res) => {
  res.render("pages/about", {
    user: req.user || null,
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// 에러 핸들러
app.use(errorHandler);

// 서버 실행
const server = app.listen(config.port, () => {
  logger.info(`Server running on http://localhost:${config.port}`);
});

// Socket.IO 초기화 및 스케줄러 기동
initSocket(server);
startAuctionFinalizer();

// Graceful shutdown
const shutdown = (signal) => {
  logger.info(`Received ${signal}. Closing server...`);
  server.close(() => {
    Promise.all([mariaDb.close?.(), mongoDb.disconnect?.()])
      .catch((error) => logger.error("Error during shutdown", { error }))
      .finally(() => process.exit(0));
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
