const { Types } = require("mongoose");
const {
  Visit,
  Participant,
  Deviation,
  StudySite,
  Study,
  Site,
} = require("../models");
const { same, scopeFilter } = require("./access");
const { today, addDays, requireRule } = require("../utils/http");

function aggregateScope(filter) {
  return Object.fromEntries(
    Object.entries(filter).map(([key, value]) => [
      key,
      key === "$or"
        ? value.map(aggregateScope)
        : ["study", "site"].includes(key)
          ? new Types.ObjectId(value)
          : value,
    ]),
  );
}
const countBy = (model, filter, field) =>
  model.aggregate([
    { $match: filter },
    { $group: { _id: field, count: { $sum: 1 } } },
  ]);
async function analytics(user, { study, site }) {
  const scope = await scopeFilter(user, study, site);
  const useStudyTarget =
    study &&
    !site &&
    (user.role === "Admin" ||
      scope.$or.some((row) => same(row.study, study) && !row.site));
  const filter = aggregateScope(scope);
  const date = today();
  const enrolled = { ...filter, enrolledAt: { $type: "date" } };
  const [
    links,
    studies,
    statuses,
    siteCounts,
    trend,
    activeSites,
    visits,
    openDeviations,
  ] = await Promise.all([
    StudySite.find(scope).lean(),
    study ? Study.find({ _id: study }).lean() : Promise.resolve([]),
    countBy(Participant, filter, "$status"),
    countBy(Participant, enrolled, "$site"),
    Participant.aggregate([
      { $match: enrolled },
      {
        $group: {
          _id: {
            $dateTrunc: { date: "$enrolledAt", unit: "month", timezone: "UTC" },
          },
          count: { $sum: 1 },
        },
      },
      {
        $setWindowFields: {
          sortBy: { _id: 1 },
          output: {
            cumulative: {
              $sum: "$count",
              window: { documents: ["unbounded", "current"] },
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    StudySite.distinct("site", { ...scope, status: "Active" }),
    Visit.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          completed: {
            $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] },
          },
          overdue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "Scheduled"] },
                    { $lt: ["$windowEnd", date] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          upcoming: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "Scheduled"] },
                    { $gte: ["$windowEnd", date] },
                    { $gte: ["$scheduledDate", date] },
                    { $lte: ["$scheduledDate", addDays(date, 30)] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Deviation.countDocuments({ ...scope, status: { $ne: "Resolved" } }),
  ]);
  if (study)
    requireRule(
      studies.length && (!site || links.length),
      "Resource not found.",
      404,
    );
  const siteIds = [...new Set(links.map((link) => String(link.site)))];
  const siteRows = await Site.find({ _id: { $in: siteIds } }).lean();
  const totals = new Map(siteCounts.map((row) => [String(row._id), row.count]));
  const target = useStudyTarget
    ? studies[0].target
    : links.reduce((sum, link) => sum + link.target, 0);
  const months = [];
  if (trend.length) {
    const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()));
    const cursor = new Date(trend[0]._id);
    const byMonth = new Map(
      trend.map((row) => [row._id.toISOString().slice(0, 7), row]),
    );
    let cumulative = 0;
    while (cursor <= end) {
      const month = cursor.toISOString().slice(0, 7);
      const row = byMonth.get(month);
      if (row) cumulative = row.cumulative;
      months.push({ month, count: row?.count || 0, cumulative });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  return {
    target,
    targetBasis: useStudyTarget ? "Study target" : "Study site targets",
    enrolled: trend.at(-1)?.cumulative || 0,
    statuses,
    sites: siteRows.map((row) => ({
      _id: row._id,
      name: row.name,
      count: totals.get(String(row._id)) || 0,
      target: links
        .filter((link) => String(link.site) === String(row._id))
        .reduce((sum, link) => sum + link.target, 0),
    })),
    activeSites: activeSites.length,
    visits: visits[0] || { completed: 0, overdue: 0, upcoming: 0 },
    openDeviations,
    trend: months,
  };
}
module.exports = { analytics };
