class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireRule(condition, message, status = 409) {
  if (!condition) throw new HttpError(status, message);
}
async function get(model, filter, session) {
  const row = await model
    .findOne(filter)
    .session(session || null)
    .lean();
  requireRule(row, "Resource not found.", 404);
  return row;
}
async function page(
  model,
  filter,
  query,
  sort = { createdAt: -1, _id: -1 },
  populate = [],
) {
  const [items, total] = await Promise.all([
    model
      .find(filter)
      .sort(sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(populate)
      .lean(),
    model.countDocuments(filter),
  ]);
  return { items, total, page: query.page, limit: query.limit };
}
function search(filter, q, fields) {
  if (!q) return filter;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    $and: [
      filter,
      {
        $or: fields.map((field) => ({
          [field]: { $regex: escaped, $options: "i" },
        })),
      },
    ],
  };
}
const day = 86400000;
const today = () => new Date(Math.floor(Date.now() / day) * day);
const addDays = (date, offset) => new Date(date.getTime() + offset * day);
module.exports = { HttpError, requireRule, get, page, search, today, addDays };
