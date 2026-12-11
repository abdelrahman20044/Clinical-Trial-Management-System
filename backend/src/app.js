const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");
const { ZodError } = require("zod");
const { routes } = require("./routes");
const { HttpError } = require("./utils/http");

function createApp(config) {
  const app = express();
  app.disable("x-powered-by");
  if (config.behindProxy) app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: config.origin,
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "X-CTMS-Request"],
    }),
  );
  app.use(express.json({ limit: "64kb" }), cookieParser());
  app.get("/api/health", async (req, res) => {
    try {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (!hello.setName || !hello.isWritablePrimary)
        throw new Error("Replica set primary is unavailable.");
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  app.use("/api", routes(config));
  app.use((req, res) => res.status(404).json({ error: "Endpoint not found." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError)
      return res.status(error.status).json({ error: error.message });
    if (error instanceof ZodError)
      return res.status(400).json({
        error: "Invalid input.",
        details: error.issues.map(({ path, message }) => ({
          path: path.join("."),
          message,
        })),
      });
    if (error.code === 11000)
      return res
        .status(409)
        .json({ error: "A record with that identifier already exists." });
    if (error.type === "entity.parse.failed")
      return res.status(400).json({ error: "Malformed JSON." });
    if (error.type === "entity.too.large")
      return res.status(413).json({ error: "Request body is too large." });
    if (!["test", "production"].includes(config.environment))
      console.error(error.name, error.code || "");
    res.status(500).json({ error: "Unexpected server error." });
  });
  return app;
}
module.exports = { createApp };
