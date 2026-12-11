const mongoose = require("mongoose");
const { connect } = require("./database");
const { config } = require("./config");
const { createApp } = require("./app");

async function start() {
  const settings = config();
  await connect(settings.mongoUri);
  const server = createApp(settings).listen(settings.port, () =>
    console.log("CTMS API listening on port", settings.port),
  );
  function shutdown() {
    server.close(async () => {
      await mongoose.disconnect();
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
start().catch(async (error) => {
  console.error("API startup failed:", error.name, error.code || "");
  await mongoose.disconnect();
  process.exitCode = 1;
});
