const mongoose = require("mongoose");
const { Study, User } = require("../models");
const { get, requireRule } = require("../utils/http");
function transaction(work) {
  return mongoose.connection.transaction(work);
}
async function lockStudy(id, session) {
  // Every scoped mutation writes this document first. Concurrent updates retry with a fresh snapshot.
  const study = await Study.findOneAndUpdate(
    { _id: id },
    { $inc: { revision: 1 } },
    { session, returnDocument: "after", timestamps: false },
  ).lean();
  requireRule(study, "Resource not found.", 404);
  return study;
}
function lockUser(filter, session) {
  return User.findOneAndUpdate(
    filter,
    { $inc: { revision: 1 } },
    { session, returnDocument: "after", timestamps: false },
  ).lean();
}
async function update(Model, id, data, session) {
  await Model.updateOne(
    { _id: id },
    { $set: data },
    { session, runValidators: true },
  );
  return get(Model, { _id: id }, session);
}
async function create(Model, data, session) {
  const [row] = await Model.create([data], { session });
  return row.toObject();
}
module.exports = { transaction, lockStudy, lockUser, update, create };
