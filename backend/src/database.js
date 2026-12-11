const mongoose = require("mongoose");
const models = require("./models");
async function connect(uri, options = {}) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, ...options });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName || !hello.isWritablePrimary)
    throw new Error("A writable MongoDB replica set primary is required.");
  // Create collections and unique indexes before accepting transactional requests.
  await Promise.all(Object.values(models).map((model) => model.init()));
}
module.exports = { connect };
