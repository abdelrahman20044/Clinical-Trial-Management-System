const { Visit, Participant, Deviation, StudySite } = require("../models");
const { operators, reviewers, allow, access, same } = require("./access");
const { transaction, lockStudy, create, update } = require("./transaction");
const { record, changed } = require("./audit");
const { get, requireRule, today } = require("../utils/http");

async function addDeviation(user, data, session) {
  const deviation = await create(
    Deviation,
    { ...data, reporter: user._id },
    session,
  );
  await record(
    user,
    "deviation.created",
    "Deviation",
    deviation,
    changed({}, { status: "Open", category: deviation.category }),
    session,
  );
  return deviation;
}
function visitAction(user, id, data) {
  allow(user, operators);
  return transaction(async (session) => {
    const visit = await get(Visit, { _id: id }, session);
    await access(user, visit.study, visit.site, session);
    await lockStudy(visit.study, session);
    requireRule(
      visit.status === "Scheduled",
      "Only scheduled visits can be updated.",
    );
    let patch;
    let category;
    switch (data.action) {
      case "reschedule":
        requireRule(data.reason, "A rescheduling reason is required.", 400);
        requireRule(
          data.date >= today(),
          "Scheduled date cannot be in the past.",
          400,
        );
        patch = { scheduledDate: data.date };
        break;
      case "complete": {
        const person = await get(
          Participant,
          { _id: visit.participant },
          session,
        );
        requireRule(
          data.date <= today() && data.date >= person.enrolledAt,
          "Completion date must fall between enrollment and today.",
          400,
        );
        patch = { status: "Completed", completedDate: data.date };
        if (data.date < visit.windowStart || data.date > visit.windowEnd)
          category = "Outside visit window";
        break;
      }
      case "miss":
        requireRule(
          visit.windowEnd < today() && visit.scheduledDate <= today(),
          "A visit can be marked missed after its visit window and when its scheduled date is no longer in the future.",
        );
        patch = { status: "Missed" };
        category = "Missed visit";
        break;
      case "cancel":
        patch = { status: "Cancelled" };
        break;
    }
    const next = await update(Visit, id, patch, session);
    await record(
      user,
      "visit." + data.action,
      "Visit",
      next,
      { ...changed(visit, patch), ...(data.reason && { reason: data.reason }) },
      session,
    );
    if (category) {
      await addDeviation(
        user,
        {
          study: visit.study,
          site: visit.site,
          participant: visit.participant,
          visit: id,
          category,
          description:
            data.reason ||
            visit.name + " was completed outside its protocol window.",
          automatic: true,
        },
        session,
      );
    }
    return next;
  });
}
function reportDeviation(user, data) {
  allow(user, [...operators, ...reviewers]);
  return transaction(async (session) => {
    await access(user, data.study, data.site, session);
    await lockStudy(data.study, session);
    await get(StudySite, { study: data.study, site: data.site }, session);
    if (data.participant)
      await get(
        Participant,
        { _id: data.participant, study: data.study, site: data.site },
        session,
      );
    if (data.visit) {
      const visit = await get(
        Visit,
        { _id: data.visit, study: data.study, site: data.site },
        session,
      );
      requireRule(
        !data.participant || same(data.participant, visit.participant),
        "Visit and participant do not match.",
        400,
      );
      return addDeviation(
        user,
        { ...data, participant: visit.participant },
        session,
      );
    }
    return addDeviation(user, data, session);
  });
}
function reviewDeviation(user, id, data) {
  allow(user, reviewers);
  return transaction(async (session) => {
    const deviation = await get(Deviation, { _id: id }, session);
    await access(user, deviation.study, deviation.site, session);
    await lockStudy(deviation.study, session);
    const required = data.status === "Under Review" ? "Open" : "Under Review";
    requireRule(
      deviation.status === required,
      "Invalid deviation status transition.",
    );
    const patch = { ...data, reviewer: user._id };
    const next = await update(Deviation, id, patch, session);
    await record(
      user,
      "deviation." + (data.status === "Resolved" ? "resolved" : "reviewed"),
      "Deviation",
      next,
      changed(deviation, patch),
      session,
    );
    return next;
  });
}
module.exports = { visitAction, reportDeviation, reviewDeviation };
