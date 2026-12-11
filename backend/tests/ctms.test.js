const request = require("supertest");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const { createApp } = require("../src/app");
const { connect } = require("../src/database");
const models = require("../src/models");
const {
  User,
  Study,
  Site,
  StudySite,
  Assignment,
  Protocol,
  Participant,
  Visit,
  Deviation,
  Audit,
  Session,
} = models;
const { today, addDays } = require("../src/utils/http");
const { seed } = require("../src/seed");

jest.setTimeout(180000);
const config = {
  environment: "test",
  secret: require("node:crypto").randomBytes(32).toString("hex"),
  origin: "http://localhost:5173",
  secureCookie: false,
};
const password = "synthetic-test-password";
const day = (offset = 0) => addDays(today(), offset).toISOString().slice(0, 10);
const dates = { startDate: day(-20), endDate: day(200) };
const templates = [
  { name: "Baseline", offset: 0, before: 0, after: 1 },
  { name: "Week 4", offset: 28, before: 2, after: 3 },
];
const protocol = {
  version: 1,
  effectiveDate: day(-10),
  eligibility: "Complete screening",
  consent: "Document consent",
  templates,
};
let replica, app, passwordHash, fixture;
const authHeaders = { Origin: config.origin, "X-CTMS-Request": "1" };
const oid = (value) => String(value._id);
const cookie = (response) => response.headers["set-cookie"][0].split(";")[0];

beforeAll(async () => {
  if (!process.env.TEST_MONGO_URI)
    replica = await MongoMemoryReplSet.create({
      binary: { version: process.env.MONGOMS_VERSION || "8.0.16" },
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
  const uri = process.env.TEST_MONGO_URI || replica.getUri();
  const uniqueDb = "ctms_test_" + new mongoose.Types.ObjectId();
  await connect(uri, {
    dbName: uniqueDb,
    runtimeAdapters: { os: require("node:os") },
  });
  app = createApp(config);
  passwordHash = await bcrypt.hash(password, 4);
});
afterAll(async () => {
  if (
    mongoose.connection.readyState === 1 &&
    mongoose.connection.name.startsWith("ctms_test_")
  )
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (replica) await replica.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
  const users = {};
  for (const role of ["Admin", "CTM", "CRA", "PI", "CRC"]) {
    users[role] = await User.create({
      email: role.toLowerCase() + "@test.example",
      name: role,
      role,
      passwordHash,
    });
  }
  const studyData = {
    title: "Follow-up study",
    sponsor: "Fictional sponsor",
    phase: "III",
    description: "Operational test",
    target: 600,
    ...dates,
  };
  const [study, other] = await Study.create([
    { ...studyData, code: "S-1", status: "Active" },
    { ...studyData, code: "S-2" },
  ]);
  const [site, second] = await Site.create([
    { code: "X-1", name: "First site", status: "Available" },
    { code: "X-2", name: "Second site", status: "Available" },
  ]);
  await StudySite.create([
    { study: study._id, site: site._id, status: "Active", target: 300 },
    { study: study._id, site: second._id, status: "Active", target: 300 },
    { study: other._id, site: site._id, status: "Active", target: 300 },
  ]);
  await Assignment.create([
    { study: study._id, user: users.CTM._id },
    { study: other._id, user: users.CTM._id },
    { study: study._id, site: site._id, user: users.CRA._id },
    { study: study._id, site: site._id, user: users.CRC._id },
  ]);
  await Protocol.create({ ...protocol, study: study._id, status: "Published" });
  fixture = { users, study, other, site, second, studyData };
});
function login(role, secret = password) {
  return request(app)
    .post("/api/auth/login")
    .set(authHeaders)
    .send({ email: fixture.users[role].email, password: secret });
}
async function as(role) {
  const response = await login(role).expect(200);
  return (method, path, body) => {
    const req = request(app)[method]("/api" + path);
    req.set("Authorization", "Bearer " + response.body.accessToken);
    return body === undefined ? req : req.send(body);
  };
}
async function register(api, overrides = {}) {
  const response = await api("post", "/participants", {
    study: oid(fixture.study),
    site: oid(fixture.site),
    code: "P-100",
    ...overrides,
  }).expect(201);
  return response.body;
}
const action = (api, person, action, extra = {}) =>
  api("post", "/participants/" + oid(person) + "/actions", {
    action,
    ...extra,
  });
async function eligible(api, person) {
  await action(api, person, "confirm-eligibility").expect(200);
  await action(api, person, "consent", { date: day() }).expect(200);
}

test("health requires a replica set primary and OpenAPI documents the request contracts", async () => {
  await request(app).get("/api/health").expect(200, { status: "ready" });
  const { body } = await request(app).get("/api/openapi.json").expect(200);
  expect(
    body.paths["/participants/{id}/actions"].post.requestBody,
  ).toBeDefined();
});
test("login checks credentials, protects mutations by origin and omits hashes", async () => {
  await login("CRC", "wrong").expect(401);
  await request(app)
    .post("/api/auth/login")
    .set("Origin", "https://elsewhere.test")
    .set("X-CTMS-Request", "1")
    .send({ email: fixture.users.CRC.email, password })
    .expect(403);
  const response = await login("CRC").expect(200);
  expect(response.body.user).not.toHaveProperty("passwordHash");
  expect(response.headers["set-cookie"][0]).toMatch(
    /HttpOnly.*SameSite=Strict/i,
  );
  const session = await Session.findOne().lean();
  expect(cookie(response)).not.toContain(session.currentHash);
  await request(app).get("/api/studies").expect(401);
});
test("refresh rotates and reuse revokes the session including existing access tokens", async () => {
  const first = await login("CRC").expect(200);
  const rotate = (c) =>
    request(app).post("/api/auth/refresh").set(authHeaders).set("Cookie", c);
  const second = await rotate(cookie(first)).expect(200);
  expect(cookie(second)).not.toBe(cookie(first));
  await rotate(cookie(first)).expect(401);
  await rotate(cookie(second)).expect(401);
  await request(app)
    .get("/api/me")
    .set("Authorization", "Bearer " + second.body.accessToken)
    .expect(401);
});
test("concurrent refresh can rotate a token only once and revokes the reused family", async () => {
  const first = await login("CRC").expect(200);
  const outcomes = await Promise.all(
    [1, 2].map(() =>
      request(app)
        .post("/api/auth/refresh")
        .set(authHeaders)
        .set("Cookie", cookie(first)),
    ),
  );
  expect(outcomes.map((row) => row.status).sort()).toEqual([200, 401]);
  expect((await Session.findOne().lean()).revokedAt).toBeInstanceOf(Date);
});
test("logout refuses a missing CSRF header and then revokes refresh and access", async () => {
  const response = await login("CRC").expect(200);
  await request(app)
    .post("/api/auth/logout")
    .set("Origin", config.origin)
    .set("Cookie", cookie(response))
    .expect(403);
  await request(app)
    .post("/api/auth/logout")
    .set(authHeaders)
    .set("Cookie", cookie(response))
    .expect(204);
  await request(app)
    .post("/api/auth/refresh")
    .set(authHeaders)
    .set("Cookie", cookie(response))
    .expect(401);
  await request(app)
    .get("/api/me")
    .set("Authorization", "Bearer " + response.body.accessToken)
    .expect(401);
});
test("logout revokes the tab's session when the browser cookie belongs to a different account", async () => {
  const first = await login("CRC").expect(200);
  const second = await login("CRA").expect(200);
  const response = await request(app)
    .post("/api/auth/logout")
    .set(authHeaders)
    .set("Cookie", cookie(second))
    .set("Authorization", "Bearer " + first.body.accessToken)
    .expect(204);
  expect(response.headers["set-cookie"]).toBeUndefined();
  await request(app)
    .get("/api/me")
    .set("Authorization", "Bearer " + first.body.accessToken)
    .expect(401);
  await request(app)
    .post("/api/auth/refresh")
    .set(authHeaders)
    .set("Cookie", cookie(second))
    .expect(200);
});
test("concurrent account changes preserve an active admin and revoke the changed account's sessions", async () => {
  const first = fixture.users.Admin;
  const a = await as("Admin");
  await a("put", "/users/" + oid(first).toUpperCase(), {
    name: first.name,
    role: "CRC",
    active: true,
  }).expect(409);
  fixture.users.SecondAdmin = await User.create({
    email: "second-admin@test.example",
    name: "Second admin",
    role: "Admin",
    passwordHash,
  });
  const second = fixture.users.SecondAdmin;
  const b = await as("SecondAdmin");
  const demote = (api, user) =>
    api("put", "/users/" + oid(user), {
      name: user.name,
      role: "CRC",
      active: false,
    });
  const [left, right] = await Promise.all([
    demote(a, second),
    demote(b, first),
  ]);
  const statuses = [left.status, right.status].sort();
  expect(statuses[0]).toBe(200);
  expect([401, 403]).toContain(statuses[1]);
  expect(await User.countDocuments({ role: "Admin", active: true })).toBe(1);
  const [survivor, revoked] = left.status === 200 ? [a, b] : [b, a];
  await survivor("get", "/me").expect(200);
  await revoked("get", "/me").expect(401);
});
test("role and resource authorization deny cross-study and cross-site access", async () => {
  const crc = await as("CRC");
  const cra = await as("CRA");
  const ctm = await as("CTM");
  expect((await crc("get", "/studies").expect(200)).body.total).toBe(1);
  await crc("get", "/studies/" + oid(fixture.other)).expect(404);
  await crc("get", "/sites/" + oid(fixture.second)).expect(404);
  await ctm("get", "/sites/catalog").expect(403);
  await crc("post", "/participants", {
    study: oid(fixture.study),
    site: oid(fixture.second),
    code: "X",
  }).expect(404);
  await cra("post", "/participants", {
    study: oid(fixture.study),
    site: oid(fixture.site),
    code: "X",
  }).expect(403);
  const person = await register(crc);
  await crc("get", "/analytics?study=" + oid(fixture.other)).expect(404);
  await crc("get", "/participants?study=" + oid(fixture.other)).expect(404);
  await crc("get", "/study-sites?study=" + oid(fixture.other)).expect(404);
  const { body } = await crc(
    "get",
    "/participants?study=" + oid(fixture.study).toUpperCase(),
  ).expect(200);
  expect(body.items.map(oid)).toEqual([oid(person)]);
  await Assignment.deleteOne({ user: fixture.users.CRC._id });
  await crc("get", "/participants/" + oid(person)).expect(404);
  await action(crc, person, "confirm-eligibility").expect(404);
});
test("study activation requires an effective protocol and closure preserves follow-up", async () => {
  const ctm = await as("CTM");
  const crc = await as("CRC");
  const change = (id, status) =>
    ctm("patch", "/studies/" + id + "/status", { status });
  await change(oid(fixture.other), "Active").expect(409);
  const person = await register(crc);
  await eligible(crc, person);
  const first = await action(crc, person, "enroll").expect(200);
  const second = await register(crc, { code: "P-200" });
  await eligible(crc, second);
  await change(oid(fixture.study), "Completed").expect(409);
  await change(oid(fixture.study), "Enrollment Closed").expect(200);
  await action(crc, second, "enroll").expect(409);
  await change(oid(fixture.study), "Completed").expect(409);
  const visit = await Visit.findOne({
    participant: first.body._id,
    templateIndex: 0,
  });
  await crc("post", "/visits/" + oid(visit) + "/actions", {
    action: "complete",
    date: day(),
  }).expect(200);
  await action(crc, person, "withdraw", { reason: "Withdrew consent" }).expect(
    200,
  );
  await action(crc, second, "screen-fail", {
    reason: "Screening not concluded",
  }).expect(200);
  await change(oid(fixture.study), "Completed").expect(200);
});
test("published protocols remain immutable and older enrollees retain their visits", async () => {
  const crc = await as("CRC");
  const ctm = await as("CTM");
  const previous = await register(crc, { code: "EARLY" });
  await eligible(crc, previous);
  const first = await action(crc, previous, "enroll").expect(200);
  const pending = await register(crc, { code: "PENDING" });
  await eligible(crc, pending);
  const base = "/studies/" + oid(fixture.study) + "/protocols";
  const newProtocol = {
    ...protocol,
    version: 2,
    effectiveDate: day(),
    templates: [templates[0]],
  };
  const { body: draft } = await ctm("post", base, newProtocol).expect(201);
  await ctm("post", base + "/" + oid(draft) + "/publish").expect(200);
  await ctm("put", base + "/" + oid(draft), newProtocol).expect(409);
  await action(crc, pending, "enroll").expect(409);
  await action(crc, pending, "refresh-screening").expect(200);
  await action(crc, pending, "consent", { date: day(-1) }).expect(400);
  await eligible(crc, pending);
  const second = await action(crc, pending, "enroll").expect(200);
  expect(second.body.protocol).toBe(oid(draft));
  expect(first.body.protocol).not.toBe(oid(draft));
  expect(await Visit.countDocuments({ participant: first.body._id })).toBe(2);
  expect(await Visit.countDocuments({ participant: second.body._id })).toBe(1);
});
test("enrollment requires eligibility and consent and concurrent retries are idempotent", async () => {
  const crc = await as("CRC");
  const person = await register(crc);
  await action(crc, person, "enroll").expect(409);
  await action(crc, person, "confirm-eligibility").expect(200);
  await action(crc, person, "enroll").expect(409);
  await action(crc, person, "consent", { date: day(1) }).expect(400);
  await action(crc, person, "consent", { date: day() }).expect(200);
  await Promise.all(
    [1, 2, 3].map(() => action(crc, person, "enroll").expect(200)),
  );
  const generated = await Visit.find({ participant: person._id })
    .sort({ templateIndex: 1 })
    .lean();
  expect(generated).toHaveLength(2);
  expect(generated[1].scheduledDate.toISOString().slice(0, 10)).toBe(day(28));
  expect(generated[1].windowStart.toISOString().slice(0, 10)).toBe(day(26));
  expect(generated[1].windowEnd.toISOString().slice(0, 10)).toBe(day(31));
  expect(
    await Audit.countDocuments({
      entityId: person._id,
      action: "participant.enroll",
    }),
  ).toBe(1);
});
test("a database audit failure rolls back enrollment and generated visits", async () => {
  const crc = await as("CRC");
  const person = await register(crc);
  await eligible(crc, person);
  const index = await Audit.collection.createIndex(
    { action: 1, entityId: 1 },
    { unique: true, partialFilterExpression: { action: "participant.enroll" } },
  );
  try {
    await Audit.create({
      actor: fixture.users.CRC._id,
      action: "participant.enroll",
      entityId: person._id,
      entityType: "Participant",
    });
    await action(crc, person, "enroll").expect(409);
    expect((await Participant.findById(person._id)).status).toBe("Eligible");
    expect(await Visit.countDocuments({ participant: person._id })).toBe(0);
  } finally {
    await Audit.collection.dropIndex(index);
  }
});
test("withdrawal cancels pending visits and preserves completed visits and status reasons", async () => {
  const crc = await as("CRC");
  const person = await register(crc);
  await eligible(crc, person);
  await action(crc, person, "enroll").expect(200);
  const baseline = await Visit.findOne({
    participant: person._id,
    templateIndex: 0,
  });
  await crc("post", "/visits/" + oid(baseline) + "/actions", {
    action: "complete",
    date: day(),
  }).expect(200);
  await action(crc, person, "withdraw", {
    reason: "Participant decision",
  }).expect(200);
  await action(crc, person, "enroll").expect(409);
  const states = await Visit.find({ participant: person._id }).sort({
    templateIndex: 1,
  });
  expect(states.map((row) => row.status)).toEqual(["Completed", "Cancelled"]);
  const { body } = await crc("get", "/participants/" + person._id).expect(200);
  expect(body.history.map((event) => event.changes.status.to)).toEqual([
    "Screening",
    "Eligible",
    "Enrolled",
    "Withdrawn",
  ]);
  expect(body.history.at(-1).changes.reason).toBe("Participant decision");
  await crc("get", "/audit").expect(403);
  const cra = await as("CRA");
  const audit = await cra("get", "/audit?action=participant.withdraw").expect(
    200,
  );
  expect(audit.body.total).toBe(1);
});
test("overdue visits and outside-window completion create reviewable deviations", async () => {
  const crc = await as("CRC");
  const cra = await as("CRA");
  const person = await register(crc);
  await eligible(crc, person);
  await action(crc, person, "enroll").expect(200);
  const [first, second] = await Visit.find({ participant: person._id }).sort({
    templateIndex: 1,
  });
  await Visit.updateOne(
    { _id: first._id },
    { $set: { windowEnd: addDays(today(), -1) } },
  );
  expect(
    (await crc("get", "/visits?status=Overdue").expect(200)).body.items.map(
      (row) => row._id,
    ),
  ).toEqual([oid(first)]);
  await crc("post", "/visits/" + oid(first) + "/actions", {
    action: "miss",
    reason: "Missed appointment",
  }).expect(200);
  await crc("post", "/visits/" + oid(second) + "/actions", {
    action: "complete",
    date: day(),
  }).expect(200);
  const rows = await Deviation.find({ participant: person._id });
  expect(rows.map((row) => row.category).sort()).toEqual([
    "Missed visit",
    "Outside visit window",
  ]);
  const path = "/deviations/" + oid(rows[0]);
  await crc("patch", path, { status: "Under Review" }).expect(403);
  await cra("patch", path, {
    status: "Resolved",
    resolution: "Tracking updated.",
  }).expect(409);
  await cra("patch", path, { status: "Under Review" }).expect(200);
  await cra("patch", path, {
    status: "Resolved",
    resolution: "Tracking updated.",
  }).expect(200);
});
test("monthly analytics fills gaps, counts historical enrollments, and scopes every metric", async () => {
  const crc = await as("CRC");
  const { study, site, second } = fixture;
  const pn = await Protocol.findOne({ study: study._id });
  const now = today();
  const older = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1),
  );
  await Participant.create([
    {
      study: study._id,
      site: site._id,
      code: "A",
      screeningProtocol: pn._id,
      status: "Withdrawn",
      enrolledAt: older,
    },
    {
      study: study._id,
      site: site._id,
      code: "B",
      screeningProtocol: pn._id,
      status: "Enrolled",
      enrolledAt: now,
    },
    {
      study: study._id,
      site: second._id,
      code: "C",
      screeningProtocol: pn._id,
      status: "Enrolled",
      enrolledAt: now,
    },
  ]);
  const path = "/analytics?study=" + oid(study);
  const { body } = await crc("get", path + "&site=" + oid(site)).expect(200);
  expect(body).toMatchObject({
    target: 300,
    enrolled: 2,
    activeSites: 1,
    openDeviations: 0,
    visits: { completed: 0, overdue: 0, upcoming: 0 },
  });
  expect(body.trend.map((row) => [row.count, row.cumulative])).toEqual([
    [1, 1],
    [0, 1],
    [1, 2],
  ]);
  expect(body.sites).toHaveLength(1);
  const onlyStudy = await crc("get", path).expect(200);
  expect(onlyStudy.body).toMatchObject({
    target: 300,
    targetBasis: "Study site targets",
    enrolled: 2,
  });
  const ctm = await as("CTM");
  const wholeStudy = await ctm("get", path).expect(200);
  expect(wholeStudy.body).toMatchObject({
    target: 600,
    targetBasis: "Study target",
    enrolled: 3,
  });
  await crc("get", path + "&site=" + oid(second)).expect(404);
});
test("development seeding is repeatable and keeps operational edits", async () => {
  const settings = { environment: "development" };
  await seed(settings, password);
  await Site.updateOne(
    { code: "DEMO-1" },
    { $set: { name: "Updated demo site" } },
  );
  const count = await Participant.countDocuments();
  const visits = await Visit.countDocuments();
  await seed(settings, password);
  expect(await Participant.countDocuments()).toBe(count);
  expect(await Visit.countDocuments()).toBe(visits);
  expect((await Site.findOne({ code: "DEMO-1" })).name).toBe(
    "Updated demo site",
  );
  expect(
    await StudySite.countDocuments({
      study: (await Study.findOne({ code: "DIABETES-301" }))._id,
    }),
  ).toBe(6);
});
