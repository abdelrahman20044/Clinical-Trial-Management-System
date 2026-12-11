const {
  Study,
  Site,
  StudySite,
  Assignment,
  Protocol,
  Participant,
  Visit,
  Deviation,
  Audit,
  User,
} = require("../models");
const {
  access,
  allow,
  assignments,
  scopeFilter,
  allowedSiteIds,
  same,
} = require("../services/access");
const { get, page, search, today, requireRule } = require("../utils/http");
const { publicUser } = require("../services/auth");
const sortBy = (query, field) =>
  query.sort === "name"
    ? { [field]: 1, _id: 1 }
    : query.sort === "oldest"
      ? { createdAt: 1, _id: 1 }
      : { createdAt: -1, _id: -1 };
const status = (query) => (query.status ? { status: query.status } : {});

async function studies(user, query) {
  const filter = { ...status(query) };
  if (user.role !== "Admin")
    filter._id = { $in: (await assignments(user)).map((row) => row.study) };
  return page(
    Study,
    search(filter, query.q, ["title", "code", "sponsor"]),
    query,
    sortBy(query, "title"),
  );
}
async function studyDetail(user, id) {
  await access(user, id);
  const study = await get(Study, { _id: id });
  const scoped = await scopeFilter(user, id);
  const canManage = ["Admin", "CTM"].includes(user.role);
  const [sites, protocols, staff] = await Promise.all([
    StudySite.find(scoped)
      .populate("site", "code name city country status")
      .sort({ createdAt: 1 })
      .lean(),
    Protocol.find({ study: id, ...(!canManage && { status: "Published" }) })
      .sort({ version: -1 })
      .lean(),
    canManage
      ? Assignment.find({ study: id })
          .populate("user", "name role active")
          .populate("site", "name")
          .sort({ createdAt: 1 })
          .lean()
      : [],
  ]);
  return { study, sites, protocols, staff };
}
async function sites(user, query) {
  const filter = { ...status(query) };
  if (user.role !== "Admin") filter._id = { $in: await allowedSiteIds(user) };
  return page(
    Site,
    search(filter, query.q, ["code", "name", "city", "country"]),
    query,
    sortBy(query, "name"),
  );
}
async function catalog(user, query) {
  allow(user, ["Admin"]);
  return page(
    Site,
    search({ status: "Available" }, query.q, ["code", "name"]),
    query,
    sortBy(query, "name"),
  );
}
async function participants(user, query) {
  const scope = await scopeFilter(user, query.study, query.site);
  return page(
    Participant,
    search({ ...scope, ...status(query) }, query.q, ["code"]),
    query,
    sortBy(query, "code"),
    [
      { path: "site", select: "name code" },
      { path: "study", select: "code" },
    ],
  );
}
async function visits(user, query, participant) {
  const scope = await scopeFilter(user, query.study, query.site);
  if (participant) await get(Participant, { _id: participant, ...scope });
  const date = today();
  const states =
    query.status === "Overdue"
      ? { status: "Scheduled", windowEnd: { $lt: date } }
      : query.status === "Scheduled"
        ? { status: "Scheduled", windowEnd: { $gte: date } }
        : status(query);
  let filter = { ...scope, ...states, ...(participant && { participant }) };
  if (query.q) {
    const people = await Participant.distinct(
      "_id",
      search(scope, query.q, ["code"]),
    );
    filter = {
      $and: [
        filter,
        {
          $or: [
            search({}, query.q, ["name"]),
            { participant: { $in: people } },
          ],
        },
      ],
    };
  }
  const result = await page(
    Visit,
    filter,
    query,
    { scheduledDate: 1, _id: 1 },
    [
      { path: "participant", select: "code" },
      { path: "site", select: "name" },
      { path: "study", select: "code" },
    ],
  );
  return {
    ...result,
    items: result.items.map((row) => ({
      ...row,
      overdue: row.status === "Scheduled" && row.windowEnd < date,
    })),
  };
}
async function deviations(user, query) {
  const scope = await scopeFilter(user, query.study, query.site);
  return page(
    Deviation,
    search({ ...scope, ...status(query) }, query.q, [
      "description",
      "category",
    ]),
    query,
    sortBy(query, "category"),
    [
      { path: "site", select: "name" },
      { path: "study", select: "code" },
      { path: "participant", select: "code" },
      { path: "visit", select: "name" },
      { path: "reporter", select: "name" },
      { path: "reviewer", select: "name" },
    ],
  );
}
async function audit(user, query) {
  allow(user, ["Admin", "CTM", "CRA"]);
  const scope = await scopeFilter(user, query.study, query.site);
  const filter = {
    ...scope,
    ...(query.action && { action: query.action }),
    ...(query.entityType && { entityType: query.entityType }),
  };
  return page(
    Audit,
    search(filter, query.q, ["action", "entityType"]),
    query,
    sortBy(query, "action"),
    [
      { path: "actor", select: "name" },
      { path: "study", select: "code" },
      { path: "site", select: "name" },
    ],
  );
}
async function users(user, query, directory = false) {
  allow(user, directory ? ["Admin", "CTM"] : ["Admin"]);
  const filter = directory ? { active: true, role: { $ne: "Admin" } } : {};
  const result = await page(
    User,
    search(filter, query.q, directory ? ["name"] : ["name", "email"]),
    query,
    sortBy(query, "name"),
  );
  return {
    ...result,
    items: result.items.map((row) =>
      directory
        ? { _id: row._id, name: row.name, role: row.role }
        : publicUser(row),
    ),
  };
}
async function lookup(user, query) {
  const filter = await scopeFilter(user, query.study, query.site);
  const links = await StudySite.find(filter)
    .sort({ createdAt: 1 })
    .populate("site", "name code")
    .populate("study", "code")
    .lean();
  return links;
}
async function getSite(user, id) {
  if (user.role !== "Admin")
    requireRule(
      (await allowedSiteIds(user)).some((site) => same(site, id)),
      "Resource not found.",
      404,
    );
  return get(Site, { _id: id });
}
module.exports = {
  studies,
  studyDetail,
  sites,
  catalog,
  participants,
  visits,
  deviations,
  audit,
  users,
  lookup,
  getSite,
};
