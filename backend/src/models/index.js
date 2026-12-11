const { models, model, Schema, Types } = require("mongoose");
const ref = (name, required = true) => ({
  type: Types.ObjectId,
  ref: name,
  required,
});
const scope = { study: ref("Study"), site: ref("Site") };
const make = (name, fields, indexes = []) => {
  const schema = new Schema(fields, { timestamps: true });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return models[name] || model(name, schema);
};
const unique = (keys) => [keys, { unique: true }];

const User = make(
  "User",
  {
    name: String,
    email: String,
    role: String,
    active: { type: Boolean, default: true },
    revision: { type: Number, default: 0 },
    passwordHash: { type: String, select: false },
  },
  [unique({ email: 1 })],
);
const Session = make(
  "Session",
  {
    user: ref("User"),
    currentHash: String,
    spentHashes: [String],
    revokedAt: Date,
    expiresAt: Date,
  },
  [
    [{ expiresAt: 1 }, { expireAfterSeconds: 0 }],
    [{ user: 1 }, {}],
  ],
);
const Study = make(
  "Study",
  {
    code: String,
    title: String,
    sponsor: String,
    phase: String,
    description: String,
    startDate: Date,
    endDate: Date,
    target: Number,
    status: { type: String, default: "Draft" },
    revision: { type: Number, default: 0 },
  },
  [unique({ code: 1 }), [{ status: 1, createdAt: -1 }, {}]],
);
const Site = make(
  "Site",
  {
    code: String,
    name: String,
    city: String,
    country: String,
    status: String,
    revision: { type: Number, default: 0 },
  },
  [unique({ code: 1 })],
);
const StudySite = make(
  "StudySite",
  {
    ...scope,
    target: Number,
    status: { type: String, default: "Pending" },
  },
  [unique({ study: 1, site: 1 }), [{ site: 1, study: 1 }, {}]],
);
const Assignment = make(
  "Assignment",
  {
    study: ref("Study"),
    site: ref("Site", false),
    user: ref("User"),
  },
  [unique({ user: 1, study: 1, site: 1 }), [{ study: 1, site: 1 }, {}]],
);
const Protocol = make(
  "Protocol",
  {
    study: ref("Study"),
    version: Number,
    effectiveDate: Date,
    eligibility: String,
    consent: String,
    status: { type: String, default: "Draft" },
    templates: [
      new Schema(
        { name: String, offset: Number, before: Number, after: Number },
        { _id: false },
      ),
    ],
  },
  [
    unique({ study: 1, version: 1 }),
    [{ study: 1, status: 1, effectiveDate: -1, version: -1 }, {}],
  ],
);
const Participant = make(
  "Participant",
  {
    ...scope,
    code: String,
    status: { type: String, default: "Screening" },
    screeningProtocol: ref("Protocol"),
    protocol: ref("Protocol", false),
    consentDate: Date,
    enrolledAt: Date,
  },
  [
    unique({ study: 1, code: 1 }),
    [{ study: 1, site: 1, status: 1 }, {}],
    [{ study: 1, site: 1, enrolledAt: 1 }, {}],
  ],
);
const Visit = make(
  "Visit",
  {
    ...scope,
    participant: ref("Participant"),
    templateIndex: Number,
    name: String,
    scheduledDate: Date,
    windowStart: Date,
    windowEnd: Date,
    completedDate: Date,
    status: { type: String, default: "Scheduled" },
  },
  [
    unique({ participant: 1, templateIndex: 1 }),
    [{ study: 1, site: 1, status: 1, windowEnd: 1 }, {}],
  ],
);
const Deviation = make(
  "Deviation",
  {
    ...scope,
    participant: ref("Participant", false),
    visit: ref("Visit", false),
    description: String,
    category: String,
    reporter: ref("User"),
    reviewer: ref("User", false),
    status: { type: String, default: "Open" },
    resolution: String,
    automatic: Boolean,
  },
  [
    [{ study: 1, site: 1, status: 1 }, {}],
    [
      { visit: 1, category: 1 },
      { unique: true, partialFilterExpression: { automatic: true } },
    ],
  ],
);
const Audit = make(
  "Audit",
  {
    actor: ref("User"),
    action: String,
    entityType: String,
    entityId: Types.ObjectId,
    study: ref("Study", false),
    site: ref("Site", false),
    changes: Schema.Types.Mixed,
  },
  [
    [{ study: 1, site: 1, createdAt: -1 }, {}],
    [{ entityType: 1, entityId: 1, createdAt: 1 }, {}],
  ],
);
module.exports = {
  User,
  Session,
  Study,
  Site,
  StudySite,
  Assignment,
  Protocol,
  Participant,
  Visit,
  Deviation,
  Audit,
};
