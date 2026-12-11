const { Assignment, StudySite } = require("../models");
const { requireRule } = require("../utils/http");
const operators = ["PI", "CRC"];
const reviewers = ["CTM", "CRA"];
const same = (a, b) => String(a) === String(b);
function allow(user, allowed) {
  requireRule(
    allowed.includes(user.role),
    "This role cannot perform that action.",
    403,
  );
}
async function assignments(user, session) {
  const records = await Assignment.find({ user: user._id })
    .session(session || null)
    .lean();
  // A role change takes effect immediately, including the scope shape the role can use.
  return records.filter((row) =>
    user.role === "CTM"
      ? !row.site
      : user.role === "CRA" || (operators.includes(user.role) && row.site),
  );
}
async function access(user, study, site, session) {
  if (user.role === "Admin") return;
  const rows = await assignments(user, session);
  requireRule(
    rows.some(
      (row) =>
        same(row.study, study) && (!site || !row.site || same(row.site, site)),
    ),
    "Resource not found.",
    404,
  );
}
async function scopeFilter(user, study, site) {
  if (study) await access(user, study, site);
  const base = { ...(study && { study }), ...(site && { site }) };
  if (user.role === "Admin") return base;
  const rows = await assignments(user);
  return {
    ...base,
    $or: rows.length
      ? rows.map((row) => ({
          study: row.study,
          ...(row.site && { site: row.site }),
        }))
      : [{ _id: { $exists: false } }],
  };
}
async function allowedSiteIds(user) {
  const filter = await scopeFilter(user);
  return StudySite.distinct("site", filter);
}
module.exports = {
  operators,
  reviewers,
  same,
  allow,
  assignments,
  access,
  scopeFilter,
  allowedSiteIds,
};
