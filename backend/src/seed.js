const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const { config } = require("./config");
const { connect } = require("./database");
const {
  User,
  Study,
  Site,
  StudySite,
  Assignment,
  Protocol,
  Participant,
  Visit,
} = require("./models");
const { transaction } = require("./services/transaction");
const { record, changed } = require("./services/audit");
const { today, addDays, requireRule } = require("./utils/http");
const locations = [
  ["Alexandria", "Egypt"],
  ["Mansoura", "Egypt"],
  ["Nairobi", "Kenya"],
  ["Mombasa", "Kenya"],
  ["Amman", "Jordan"],
  ["Irbid", "Jordan"],
];
const templates = [
  ["Baseline", 0, 0, 2],
  ["Week 4", 28, 3, 5],
  ["Week 8", 56, 4, 6],
  ["Week 12", 84, 4, 6],
  ["Week 16", 112, 5, 7],
  ["Week 24", 168, 7, 10],
].map(([name, offset, before, after]) => ({ name, offset, before, after }));
async function ensure(model, keys, data, session) {
  const existing = await model.findOne(keys).session(session);
  if (existing) return { row: existing, created: false };
  const [row] = await model.create([{ ...keys, ...data }], { session });
  return { row, created: true };
}
async function seed(settings, password) {
  requireRule(
    settings.environment === "development",
    "Seeding requires NODE_ENV=development.",
  );
  requireRule(
    typeof password === "string" &&
      password.length >= 12 &&
      Buffer.byteLength(password) <= 72,
    "Set DEMO_PASSWORD to 12–72 bytes.",
  );
  const passwordHash = await bcrypt.hash(password, 12);
  await transaction(async (session) => {
    if (await Study.exists({ code: "DIABETES-301" }).session(session)) return;
    const staff = {};
    for (const [role, name] of Object.entries({
      Admin: "Avery Admin",
      CTM: "Taylor Morgan",
      CRA: "Jordan Quinn",
      PI: "Riley Parker",
      CRC: "Sam Rivera",
    })) {
      const { row } = await ensure(
        User,
        { email: role.toLowerCase() + "@ctms.example" },
        { name, role, passwordHash },
        session,
      );
      requireRule(
        row.role === role && row.active,
        "A demo account already exists with different access.",
      );
      staff[role] = row;
    }
    const now = today();
    const { row: study } = await ensure(
      Study,
      { code: "DIABETES-301" },
      {
        title: "Type 2 Diabetes Phase III Study",
        phase: "III",
        sponsor: "Meridian Therapeutics",
        description:
          "A synthetic multicenter Phase III study with a 24-week participant follow-up period.",
        startDate: addDays(now, -240),
        endDate: addDays(now, 400),
        target: 600,
        status: "Active",
      },
      session,
    );
    await record(
      staff.Admin,
      "study.seeded",
      "Study",
      study,
      changed({}, { status: "Active" }),
      session,
    );
    const { row: protocol, created: protocolCreated } = await ensure(
      Protocol,
      { study: study._id, version: 1 },
      {
        effectiveDate: study.startDate,
        eligibility:
          "Staff confirm the protocol-defined screening checklist is complete.",
        consent:
          "Staff confirm the current approved consent form was documented before enrollment.",
        status: "Published",
        templates,
      },
      session,
    );
    if (protocolCreated)
      await record(
        staff.CTM,
        "protocol.published",
        "Protocol",
        protocol,
        changed({}, { status: "Published" }),
        session,
      );
    await ensure(
      Assignment,
      { study: study._id, user: staff.CTM._id, site: null },
      {},
      session,
    );
    for (const [index, [city, country]] of locations.entries()) {
      const { row: site } = await ensure(
        Site,
        { code: "DEMO-" + (index + 1) },
        { name: city + " Research Center", city, country, status: "Available" },
        session,
      );
      const scope = { study: study._id, site: site._id };
      await ensure(
        StudySite,
        scope,
        { target: 100, status: "Active" },
        session,
      );
      if (index < 3)
        await ensure(
          Assignment,
          { ...scope, user: staff.CRA._id },
          {},
          session,
        );
      if (index === 0)
        for (const role of ["PI", "CRC"])
          await ensure(
            Assignment,
            { ...scope, user: staff[role]._id },
            {},
            session,
          );
      for (let offset = 0; offset < 6; offset++) {
        const code = "P-" + String(index * 6 + offset + 1).padStart(3, "0");
        const enrolledAt = addDays(now, -(offset * 29 + index * 3));
        const status =
          offset === 0 ? "Screening" : offset === 1 ? "Eligible" : "Enrolled";
        const person = await Participant.create(
          [
            {
              ...scope,
              code,
              status,
              screeningProtocol: protocol._id,
              ...(status === "Enrolled" && {
                protocol: protocol._id,
                enrolledAt,
                consentDate: enrolledAt,
              }),
            },
          ],
          { session },
        ).then(([row]) => row);
        await record(
          staff.CRC,
          "participant.registered",
          "Participant",
          person,
          changed({}, { status: "Screening" }),
          session,
        );
        if (status !== "Screening")
          await record(
            staff.CRC,
            "participant.confirm-eligibility",
            "Participant",
            person,
            changed({ status: "Screening" }, { status: "Eligible" }),
            session,
          );
        if (status === "Enrolled") {
          await record(
            staff.CRC,
            "participant.enroll",
            "Participant",
            person,
            changed({ status: "Eligible" }, { status: "Enrolled", enrolledAt }),
            session,
          );
          await Visit.insertMany(
            templates.map((template, templateIndex) => {
              const scheduledDate = addDays(enrolledAt, template.offset);
              const completed =
                scheduledDate < addDays(now, -8) &&
                (index + templateIndex + offset) % 4 !== 0;
              return {
                ...scope,
                participant: person._id,
                templateIndex,
                name: template.name,
                scheduledDate,
                windowStart: addDays(scheduledDate, -template.before),
                windowEnd: addDays(scheduledDate, template.after),
                ...(completed && {
                  status: "Completed",
                  completedDate: scheduledDate,
                }),
              };
            }),
            { session },
          );
        }
      }
    }
  });
}
async function main() {
  const settings = config();
  if (settings.environment !== "development")
    throw new Error("Seeding requires development mode.");
  await connect(settings.mongoUri);
  await seed(settings, process.env.DEMO_PASSWORD);
  console.log("DIABETES-301 and demo users are ready.");
}
if (require.main === module)
  main()
    .catch((error) => {
      console.error(
        "Seeding failed:",
        error.name,
        error.status ? error.message : error.code || "",
      );
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
module.exports = { seed };
