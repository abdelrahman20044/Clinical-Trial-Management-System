const { createHash, randomBytes } = require("node:crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { User, Session } = require("../models");
const { requireRule } = require("../utils/http");
const { transaction, lockUser, create } = require("./transaction");
const ttl = 7 * 86400000;
const lastTrackedRotation = "spentHashes.10079";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const randomToken = () => randomBytes(32).toString("base64url");
const publicUser = ({ _id, name, email, role, active }) => ({
  _id,
  name,
  email,
  role,
  active,
});
const live = () => ({ revokedAt: null, expiresAt: { $gt: new Date() } });
const cookieName = "ctms_refresh";
let dummyHash;

function auth(config) {
  const token = (user, session) =>
    jwt.sign({ sid: String(session._id) }, config.secret, {
      algorithm: "HS256",
      subject: String(user._id),
      issuer: "ctms",
      audience: "ctms-ui",
      expiresIn: "10m",
    });
  const options = {
    httpOnly: true,
    secure: config.secureCookie,
    sameSite: "strict",
    path: "/api/auth",
  };
  function reply(res, user, session, refresh) {
    res.cookie(cookieName, `${session._id}.${refresh}`, {
      ...options,
      maxAge: Math.max(0, session.expiresAt - Date.now()),
    });
    res
      .set("Cache-Control", "no-store")
      .json({ accessToken: token(user, session), user: publicUser(user) });
  }
  function csrf(req, res, next) {
    requireRule(
      req.get("origin") === config.origin && req.get("x-ctms-request") === "1",
      "Request origin is not allowed.",
      403,
    );
    next();
  }
  function presented(req) {
    const raw = req.cookies[cookieName];
    if (!/^[a-f\d]{24}\.[\w-]{43}$/.test(raw || "")) return null;
    const [id, value] = raw.split(".");
    return { id, digest: hash(value) };
  }
  function claimsFrom(bearer, ignoreExpiration = false) {
    try {
      return jwt.verify(bearer?.match(/^Bearer (\S+)$/)?.[1], config.secret, {
        algorithms: ["HS256"],
        issuer: "ctms",
        audience: "ctms-ui",
        ignoreExpiration,
      });
    } catch {
      return null;
    }
  }
  async function login(req, res) {
    const { email, password } = req.input;
    const user = await User.findOne({ email, active: true })
      .select("+passwordHash")
      .lean();
    dummyHash ||= bcrypt.hash(randomToken(), 12);
    const valid = await bcrypt.compare(
      password,
      user?.passwordHash || (await dummyHash),
    );
    requireRule(user && valid, "Invalid email or password.", 401);
    const refresh = randomToken();
    const { account, session } = await transaction(async (dbSession) => {
      // Account changes and session creation must commit in the same order.
      const account = await lockUser(
        { _id: user._id, active: true },
        dbSession,
      );
      requireRule(account, "Invalid email or password.", 401);
      const session = await create(
        Session,
        {
          user: account._id,
          currentHash: hash(refresh),
          expiresAt: new Date(Date.now() + ttl),
        },
        dbSession,
      );
      return { account, session };
    });
    reply(res, account, session, refresh);
  }
  async function refresh(req, res) {
    const supplied = presented(req);
    requireRule(supplied, "Session expired or revoked.", 401);
    const { id, digest } = supplied;
    const next = randomToken();
    // Only one request can consume a refresh token. A subsequent use revokes the entire session.
    const session = await Session.findOneAndUpdate(
      {
        _id: id,
        ...live(),
        currentHash: digest,
        [lastTrackedRotation]: { $exists: false },
      },
      { $set: { currentHash: hash(next) }, $push: { spentHashes: digest } },
      { returnDocument: "after" },
    ).lean();
    if (!session) {
      await Session.updateOne(
        {
          _id: id,
          ...live(),
          $or: [{ spentHashes: digest }, { currentHash: digest }],
        },
        { $set: { revokedAt: new Date() } },
      );
      res.clearCookie(cookieName, options);
      requireRule(false, "Session expired or revoked.", 401);
    }
    const user = await User.findOne({ _id: session.user, active: true }).lean();
    if (!user) {
      await Session.updateOne({ _id: id }, { $set: { revokedAt: new Date() } });
      res.clearCookie(cookieName, options);
      requireRule(false, "Session expired or revoked.", 401);
    }
    reply(res, user, session, next);
  }
  async function logout(req, res) {
    const supplied = presented(req);
    const bearer = req.get("authorization");
    if (bearer) {
      // A tab's signed token identifies its own session even after that token expires.
      const claims = claimsFrom(bearer, true);
      requireRule(claims, "Authentication required.", 401);
      await Session.updateOne(
        { _id: claims.sid, user: claims.sub, ...live() },
        { $set: { revokedAt: new Date() } },
      );
      if (supplied && supplied.id !== claims.sid) return res.status(204).end();
    } else if (supplied) {
      await Session.updateOne(
        {
          _id: supplied.id,
          ...live(),
          $or: [
            { currentHash: supplied.digest },
            { spentHashes: supplied.digest },
          ],
        },
        { $set: { revokedAt: new Date() } },
      );
    }
    res.clearCookie(cookieName, options).status(204).end();
  }
  async function authenticate(req, res, next) {
    const claims = claimsFrom(req.get("authorization"));
    requireRule(claims, "Authentication required.", 401);
    const session = await Session.exists({
      _id: claims.sid,
      user: claims.sub,
      ...live(),
    });
    const user =
      session && (await User.findOne({ _id: claims.sub, active: true }).lean());
    requireRule(user, "Session expired or revoked.", 401);
    req.user = user;
    next();
  }
  return { login, refresh, logout, authenticate, csrf };
}
module.exports = { auth, publicUser };
