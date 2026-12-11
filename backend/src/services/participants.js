const { Participant, StudySite, Visit, Audit, Protocol } = require("../models");
const { operators, allow, access, same, scopeFilter } = require("./access");
const { currentProtocol } = require("./studies");
const { transaction, lockStudy, create, update } = require("./transaction");
const { record, changed } = require("./audit");
const { get, requireRule, today, addDays } = require("../utils/http");

function enrollmentOpen(study, link, date) {
  requireRule(
    study.status === "Active" && link.status === "Active",
    "Enrollment requires an active study and study site.",
  );
  requireRule(
    date >= study.startDate && date <= study.endDate,
    "Enrollment is outside the study dates.",
  );
}
function register(user, data) {
  allow(user, operators);
  return transaction(async (session) => {
    await access(user, data.study, data.site, session);
    const study = await lockStudy(data.study, session);
    const site = await get(
      StudySite,
      { study: data.study, site: data.site },
      session,
    );
    enrollmentOpen(study, site, today());
    const protocol = await currentProtocol(study._id, session);
    requireRule(protocol, "An effective published protocol is required.");
    const participant = await create(
      Participant,
      { ...data, screeningProtocol: protocol._id },
      session,
    );
    await record(
      user,
      "participant.registered",
      "Participant",
      participant,
      changed({}, { status: "Screening", screeningProtocol: protocol._id }),
      session,
    );
    return participant;
  });
}
async function detail(user, id) {
  const participant = await get(Participant, {
    _id: id,
    ...(await scopeFilter(user)),
  });
  const [history, protocol] = await Promise.all([
    Audit.find({
      entityType: "Participant",
      entityId: id,
      "changes.status": { $exists: true },
    })
      .sort({ createdAt: 1, _id: 1 })
      .populate("actor", "name")
      .lean(),
    Protocol.findById(
      participant.protocol || participant.screeningProtocol,
    ).lean(),
  ]);
  return { participant, history, protocol };
}
function participantAction(user, id, data) {
  allow(user, operators);
  return transaction(async (session) => {
    const person = await get(Participant, { _id: id }, session);
    await access(user, person.study, person.site, session);
    const study = await lockStudy(person.study, session);
    const date = today();
    let patch;
    switch (data.action) {
      case "refresh-screening": {
        requireRule(
          ["Screening", "Eligible"].includes(person.status),
          "Screening is already concluded.",
        );
        const protocol = await currentProtocol(person.study, session);
        requireRule(
          protocol && !same(protocol._id, person.screeningProtocol),
          "There is no newer effective protocol.",
        );
        patch = {
          status: "Screening",
          screeningProtocol: protocol._id,
          consentDate: null,
        };
        break;
      }
      case "confirm-eligibility":
        requireRule(
          person.status === "Screening",
          "Only a screening participant can be confirmed eligible.",
        );
        patch = { status: "Eligible" };
        break;
      case "consent": {
        requireRule(
          ["Screening", "Eligible"].includes(person.status),
          "Consent cannot be changed after screening concludes.",
        );
        requireRule(
          data.date <= date,
          "Consent date cannot be in the future.",
          400,
        );
        const protocol = await get(
          Protocol,
          { _id: person.screeningProtocol, study: person.study },
          session,
        );
        requireRule(
          data.date >= protocol.effectiveDate,
          "Consent date cannot precede the screening protocol's effective date.",
          400,
        );
        patch = { consentDate: data.date };
        break;
      }
      case "screen-fail":
        requireRule(
          ["Screening", "Eligible"].includes(person.status),
          "Screening is already concluded.",
        );
        patch = { status: "Screen Failed" };
        break;
      case "enroll": {
        if (person.status === "Enrolled") return person;
        requireRule(
          person.status === "Eligible" && person.consentDate,
          "Confirmed eligibility and recorded consent are required.",
        );
        const link = await get(
          StudySite,
          { study: person.study, site: person.site },
          session,
        );
        enrollmentOpen(study, link, date);
        const protocol = await currentProtocol(person.study, session);
        requireRule(
          protocol && same(protocol._id, person.screeningProtocol),
          "Refresh screening under the effective protocol and reconfirm eligibility and consent.",
        );
        patch = {
          status: "Enrolled",
          protocol: protocol._id,
          enrolledAt: date,
        };
        await Visit.insertMany(
          protocol.templates.map((template, templateIndex) => {
            const scheduledDate = addDays(date, template.offset);
            return {
              study: person.study,
              site: person.site,
              participant: id,
              templateIndex,
              name: template.name,
              scheduledDate,
              windowStart: addDays(scheduledDate, -template.before),
              windowEnd: addDays(scheduledDate, template.after),
            };
          }),
          { session },
        );
        break;
      }
      case "withdraw": {
        requireRule(
          ["Screening", "Eligible", "Enrolled"].includes(person.status),
          "This participant cannot withdraw.",
        );
        patch = { status: "Withdrawn" };
        const pending = await Visit.find({
          participant: id,
          status: "Scheduled",
        })
          .session(session)
          .lean();
        await Visit.updateMany(
          { participant: id, status: "Scheduled" },
          { $set: { status: "Cancelled" } },
          { session },
        );
        for (const visit of pending) {
          await record(
            user,
            "visit.cancelled",
            "Visit",
            visit,
            { ...changed(visit, { status: "Cancelled" }), reason: data.reason },
            session,
          );
        }
        break;
      }
      case "complete":
        requireRule(
          person.status === "Enrolled",
          "Only enrolled participants can complete.",
        );
        requireRule(
          !(await Visit.exists({
            participant: id,
            status: "Scheduled",
          }).session(session)),
          "Resolve remaining scheduled visits first.",
        );
        patch = { status: "Completed" };
        break;
    }
    const next = await update(Participant, id, patch, session);
    await record(
      user,
      "participant." + data.action,
      "Participant",
      next,
      {
        ...changed(person, patch),
        ...(data.reason && { reason: data.reason }),
      },
      session,
    );
    return next;
  });
}
module.exports = { register, detail, participantAction };
