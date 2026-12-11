const bcrypt = require("bcrypt");
const { User, Session } = require("../models");
const { allow } = require("./access");
const { publicUser } = require("./auth");
const { transaction, lockUser, create, update } = require("./transaction");
const { record, changed } = require("./audit");
const { get, requireRule } = require("../utils/http");
async function requireActiveAdmin(actor, session) {
  // Updating the actor prevents two admins from demoting each other concurrently.
  const admin = await lockUser(
    { _id: actor._id, active: true, role: "Admin" },
    session,
  );
  requireRule(admin, "This administrator no longer has access.", 403);
}
async function saveUser(actor, id, data) {
  allow(actor, ["Admin"]);
  if (!id) {
    const { password, ...details } = data;
    const passwordHash = await bcrypt.hash(password, 12);
    return transaction(async (session) => {
      await requireActiveAdmin(actor, session);
      const user = await create(User, { ...details, passwordHash }, session);
      await record(
        actor,
        "user.created",
        "User",
        user,
        changed({}, { role: user.role, active: user.active }),
        session,
      );
      return publicUser(user);
    });
  }
  requireRule(
    String(actor._id) !== id || (data.role === "Admin" && data.active),
    "You cannot remove your own admin access.",
  );
  return transaction(async (session) => {
    await requireActiveAdmin(actor, session);
    const old = await get(User, { _id: id }, session);
    const user = await update(User, id, data, session);
    if (old.role !== user.role || old.active !== user.active) {
      await Session.updateMany(
        { user: id, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { session },
      );
    }
    await record(
      actor,
      "user.updated",
      "User",
      user,
      changed(old, data),
      session,
    );
    return publicUser(user);
  });
}
module.exports = { saveUser };
