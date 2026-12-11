const { z } = require("zod");
const { roles } = require("../config");
const id = z
  .string()
  .regex(/^[a-f0-9]{24}$/i)
  .toLowerCase();
const text = (max = 120) => z.string().trim().min(1).max(max);
const reason = text(1000);
const day = z.iso
  .date()
  .transform((value) => new Date(value + "T00:00:00.000Z"));
const code = text(40)
  .regex(/^[A-Za-z0-9-]+$/)
  .transform((value) => value.toUpperCase());
const target = z.number().int().min(1).max(100000);
const empty = z.strictObject({});
const list = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: text().optional(),
  status: text(40).optional(),
  study: id.optional(),
  site: id.optional(),
  sort: z.enum(["newest", "oldest", "name"]).default("newest"),
});
const scope = z.strictObject({ study: id.optional(), site: id.optional() });
const study = z.strictObject({
  code,
  title: text(),
  sponsor: text(),
  phase: z.enum(["I", "II", "III", "IV"]),
  description: text(3000),
  startDate: day,
  endDate: day,
  target,
});
const site = z.strictObject({
  code,
  name: text(),
  city: text(),
  country: text(),
  status: z.enum(["Available", "Closed"]),
});
const template = z.strictObject({
  name: text(80),
  offset: z.number().int().min(0).max(3650),
  before: z.number().int().min(0).max(365),
  after: z.number().int().min(0).max(365),
});
const protocol = z
  .strictObject({
    version: z.number().int().positive().max(9999),
    effectiveDate: day,
    eligibility: reason,
    consent: reason,
    templates: z.array(template).min(1).max(40),
  })
  .refine(
    ({ templates }) =>
      new Set(templates.map((t) => t.name.toLowerCase())).size ===
      templates.length,
    { message: "Visit template names must be unique.", path: ["templates"] },
  );
const email = z.email().max(254).trim().toLowerCase();
const password = z
  .string()
  .min(12)
  .max(72)
  .refine(
    (value) => Buffer.byteLength(value) <= 72,
    "Password must be at most 72 bytes.",
  );
module.exports = {
  id,
  empty,
  list,
  scope,
  study,
  studyStatus: z.strictObject({
    status: z.enum(["Active", "Enrollment Closed", "Completed", "Cancelled"]),
  }),
  assignment: z.strictObject({ user: id, site: id.optional() }),
  site,
  siteLink: z.strictObject({ site: id, target }),
  siteLinkUpdate: z.strictObject({
    status: z.enum(["Pending", "Active", "Closed"]),
    target,
  }),
  protocol,
  participant: z.strictObject({ study: id, site: id, code }),
  participantAction: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.enum([
        "confirm-eligibility",
        "refresh-screening",
        "enroll",
        "complete",
      ]),
    }),
    z.strictObject({ action: z.literal("consent"), date: day }),
    z.strictObject({ action: z.enum(["screen-fail", "withdraw"]), reason }),
  ]),
  visitAction: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.enum(["reschedule", "complete"]),
      date: day,
      reason: reason.optional(),
    }),
    z.strictObject({ action: z.enum(["miss", "cancel"]), reason }),
  ]),
  deviation: z.strictObject({
    study: id,
    site: id,
    participant: id.optional(),
    visit: id.optional(),
    category: text(80),
    description: reason,
  }),
  deviationAction: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("Under Review") }),
    z.strictObject({ status: z.literal("Resolved"), resolution: reason }),
  ]),
  auditList: list.extend({
    action: text().optional(),
    entityType: text().optional(),
  }),
  login: z.strictObject({
    email,
    password: z
      .string()
      .min(1)
      .max(72)
      .refine((value) => Buffer.byteLength(value) <= 72),
  }),
  user: z.strictObject({ name: text(), email, password, role: z.enum(roles) }),
  userUpdate: z.strictObject({
    name: text(),
    role: z.enum(roles),
    active: z.boolean(),
  }),
};
