const { Audit } = require("../models");
async function record(actor, action, entityType, entity, changes, session) {
  await Audit.create(
    [
      {
        actor: actor._id,
        action,
        entityType,
        entityId: entity._id,
        study: entityType === "Study" ? entity._id : entity.study,
        site: entityType === "Site" ? entity._id : entity.site,
        changes,
      },
    ],
    { session },
  );
}
function changed(previous, next) {
  return Object.fromEntries(
    Object.entries(next)
      .filter(
        ([field, value]) =>
          JSON.stringify(previous[field]) !== JSON.stringify(value),
      )
      .map(([field, value]) => [
        field,
        { from: previous[field] ?? null, to: value },
      ]),
  );
}
module.exports = { record, changed };
