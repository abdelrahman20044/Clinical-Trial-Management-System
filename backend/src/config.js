function config() {
  const environment = process.env.NODE_ENV || "development";
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32)
    throw new Error("Set JWT_SECRET to at least 32 bytes.");
  const origin = process.env.APP_ORIGIN || "http://localhost:5173";
  const url = new URL(origin);
  if (url.origin !== origin || !["http:", "https:"].includes(url.protocol))
    throw new Error("APP_ORIGIN must be an HTTP(S) origin.");
  if (environment === "production" && url.protocol !== "https:")
    throw new Error("Production requires an HTTPS APP_ORIGIN.");
  return {
    environment,
    secret,
    origin,
    port: Number(process.env.PORT || 3000),
    mongoUri:
      process.env.MONGO_URI ||
      "mongodb://127.0.0.1:27017/ctms?replicaSet=rs0&directConnection=true",
    secureCookie: url.protocol === "https:",
    behindProxy: process.env.TRUST_SINGLE_PROXY === "true",
  };
}
const roles = ["Admin", "CTM", "CRA", "PI", "CRC"];
module.exports = { config, roles };
