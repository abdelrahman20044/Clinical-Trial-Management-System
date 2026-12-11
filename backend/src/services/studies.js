const {
  Study,
  Site,
  StudySite,
  Protocol,
  Assignment,
  Participant,
  User,
} = require("../models");
const { access, allow } = require("./access");
const { record, changed } = require("./audit");
const { transaction, lockStudy, create, update } = require("./transaction");
const { get, requireRule, today } = require("../utils/http");

const unfinished = ["Screening", "Eligible", "Enrolled"];
const editable = (study) => !["Completed", "Cancelled"].includes(study.status);
const transitions = {
  Draft: ["Active", "Cancelled"],
  Active: ["Enrollment Closed"],
  "Enrollment Closed": ["Completed", "Cancelled"],
};
const currentProtocol = (study, session) =>
  Protocol.findOne({
    study,
    status: "Published",
    effectiveDate: { $lte: today() },
  })
    .sort({ effectiveDate: -1, version: -1 })
    .session(session || null)
    .lean();

function mutateStudy(user, id, work, roles = ["CTM"]) {
  allow(user, roles);
  return transaction(async (session) => {
    await access(user, id, null, session);
    const study = await lockStudy(id, session);
    return work(study, session);
  });
}
function checkDates(data) {
  requireRule(
    data.endDate >= data.startDate,
    "Study end date must be on or after start date.",
    400,
  );
}
function createStudy(user, data) {
  allow(user, ["Admin"]);
  checkDates(data);
  return transaction(async (session) => {
    const study = await create(Study, data, session);
    await record(
      user,
      "study.created",
      "Study",
      study,
      changed({}, data),
      session,
    );
    return study;
  });
}
function editStudy(user, id, data) {
  checkDates(data);
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      requireRule(editable(study), "This study is terminal.");
      requireRule(
        study.code === data.code || study.status === "Draft",
        "Study code is fixed after activation.",
      );
      const next = await update(Study, id, data, session);
      await record(
        user,
        "study.updated",
        "Study",
        next,
        changed(study, data),
        session,
      );
      return next;
    },
    ["Admin", "CTM"],
  );
}
function statusStudy(user, id, { status }) {
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      requireRule(
        transitions[study.status]?.includes(status),
        "Invalid study status transition.",
      );
      if (status === "Active") {
        requireRule(
          await currentProtocol(id, session),
          "An effective published protocol is required.",
        );
        requireRule(
          await StudySite.exists({ study: id, status: "Active" }).session(
            session,
          ),
          "At least one active study site is required.",
        );
      }
      if (["Completed", "Cancelled"].includes(status)) {
        requireRule(
          !(await Participant.exists({
            study: id,
            status: { $in: unfinished },
          }).session(session)),
          "Conclude all participant workflows first.",
        );
      }
      const next = await update(Study, id, { status }, session);
      await record(
        user,
        "study.status",
        "Study",
        next,
        changed(study, { status }),
        session,
      );
      return next;
    },
    ["Admin", "CTM"],
  );
}
function assign(user, id, data, remove = false) {
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      const staff = await get(User, { _id: data.user }, session);
      if (!remove) {
        requireRule(
          staff.active &&
            (data.site ? ["CRA", "PI", "CRC"] : ["CTM", "CRA"]).includes(
              staff.role,
            ),
          "Staff role cannot use this assignment scope.",
          400,
        );
        if (data.site)
          await get(StudySite, { study: id, site: data.site }, session);
      }
      if (user.role === "CTM")
        requireRule(
          data.site || staff.role === "CRA",
          "Only admins manage CTM assignments.",
          403,
        );
      const filter = {
        study: study._id,
        user: staff._id,
        site: data.site || null,
      };
      const assignment = remove
        ? await Assignment.findOneAndDelete(filter, { session }).lean()
        : await create(Assignment, filter, session);
      requireRule(assignment, "Resource not found.", 404);
      await record(
        user,
        remove ? "assignment.removed" : "assignment.added",
        "Assignment",
        assignment,
        changed(remove ? { user: staff._id } : {}, {
          user: remove ? null : staff._id,
        }),
        session,
      );
      return assignment;
    },
    ["Admin", "CTM"],
  );
}
function saveSite(user, id, data) {
  allow(user, ["Admin"]);
  return transaction(async (session) => {
    const old = id ? await get(Site, { _id: id }, session) : {};
    const site = id
      ? await update(Site, id, data, session)
      : await create(Site, data, session);
    if (data.status === "Closed")
      requireRule(
        !(await StudySite.exists({ site: site._id, status: "Active" }).session(
          session,
        )),
        "Close the site's active study assignments first.",
      );
    await record(
      user,
      id ? "site.updated" : "site.created",
      "Site",
      site,
      changed(old, data),
      session,
    );
    return site;
  });
}
function addSite(user, id, data) {
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      requireRule(editable(study), "This study is terminal.");
      const site = await get(Site, { _id: data.site }, session);
      requireRule(site.status === "Available", "This research site is closed.");
      const link = await create(StudySite, { study: id, ...data }, session);
      await record(
        user,
        "study-site.added",
        "StudySite",
        link,
        changed({}, { status: link.status, target: link.target }),
        session,
      );
      return link;
    },
    ["Admin"],
  );
}
function editStudySite(user, id, siteId, data) {
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      const link = await get(StudySite, { study: id, site: siteId }, session);
      if (data.status !== link.status) {
        requireRule(
          (link.status === "Pending" &&
            ["Active", "Closed"].includes(data.status)) ||
            (link.status === "Active" && data.status === "Closed"),
          "Invalid study site status transition.",
        );
        if (data.status === "Active") {
          requireRule(editable(study), "This study is terminal.");
          // Touch the global site to serialize activation with global closure.
          const site = await Site.findOneAndUpdate(
            { _id: siteId },
            { $inc: { revision: 1 } },
            { session, returnDocument: "after", timestamps: false },
          ).lean();
          requireRule(
            site?.status === "Available",
            "This research site is closed.",
          );
        }
        if (data.status === "Closed")
          requireRule(
            !(await Participant.exists({
              study: id,
              site: siteId,
              status: { $in: unfinished },
            }).session(session)),
            "Conclude this site's participant workflows first.",
          );
      }
      requireRule(
        editable(study) || data.target === link.target,
        "Terminal study targets are fixed.",
      );
      const next = await update(StudySite, link._id, data, session);
      await record(
        user,
        "study-site.updated",
        "StudySite",
        next,
        changed(link, data),
        session,
      );
      return next;
    },
    ["Admin", "CTM"],
  );
}
function saveProtocol(user, id, protocolId, data) {
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      requireRule(editable(study), "This study is terminal.");
      const old = protocolId
        ? await get(Protocol, { _id: protocolId, study: id }, session)
        : {};
      requireRule(
        !protocolId || old.status === "Draft",
        "Published versions are immutable.",
      );
      const next = protocolId
        ? await update(Protocol, protocolId, data, session)
        : await create(Protocol, { study: id, ...data }, session);
      await record(
        user,
        protocolId ? "protocol.updated" : "protocol.created",
        "Protocol",
        next,
        changed(old, data),
        session,
      );
      return next;
    },
    ["Admin", "CTM"],
  );
}
function publish(user, id, protocolId) {
  return mutateStudy(
    user,
    id,
    async (study, session) => {
      requireRule(editable(study), "This study is terminal.");
      const protocol = await get(
        Protocol,
        { study: id, _id: protocolId },
        session,
      );
      requireRule(
        protocol.status === "Draft",
        "Only draft protocols can be published.",
      );
      const latest = await Protocol.findOne({ study: id, status: "Published" })
        .sort({ version: -1 })
        .session(session)
        .lean();
      requireRule(
        !latest ||
          (protocol.version > latest.version &&
            protocol.effectiveDate >= latest.effectiveDate),
        "Version must increase and effective date cannot precede the last published version.",
      );
      const next = await update(
        Protocol,
        protocolId,
        { status: "Published" },
        session,
      );
      await record(
        user,
        "protocol.published",
        "Protocol",
        next,
        changed(protocol, { status: "Published" }),
        session,
      );
      return next;
    },
    ["Admin", "CTM"],
  );
}
module.exports = {
  currentProtocol,
  createStudy,
  editStudy,
  statusStudy,
  assign,
  saveSite,
  addSite,
  editStudySite,
  saveProtocol,
  publish,
};
