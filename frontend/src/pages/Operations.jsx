import { useState } from "react";
import { Link } from "react-router-dom";
import { api, query } from "../api";
import { useAuth } from "../Auth";
import {
  Action,
  Badge,
  Field,
  Form,
  Header,
  List,
  Notice,
  Panel,
  ScopeFields,
  date,
  pick,
  today,
  useResource,
} from "../components/ui";
const operators = ["PI", "CRC"];
const reviewers = ["CTM", "CRA"];
const visitStates = [
  "Scheduled",
  "Overdue",
  "Completed",
  "Missed",
  "Cancelled",
];

export function VisitList({ path = "/visits", filter, revision = 0 }) {
  const { user } = useAuth();
  const [selected, setSelected] = useState(null);
  const [localRevision, setRevision] = useState(0);
  const [action, setAction] = useState("");
  const canEdit = operators.includes(user.role);
  const done = () => {
    setSelected(null);
    setRevision((value) => value + 1);
  };
  return (
    <div className="agenda">
      <List
        expandedId={selected?._id}
        editor={
          selected && (
            <div className="action-form">
              <h3>
                {selected.name} · {selected.participant?.code}
              </h3>
              <Form
                key={selected._id}
                button="Apply visit action"
                onDone={done}
                submit={(body) =>
                  api("/visits/" + selected._id + "/actions", {
                    method: "POST",
                    body,
                  })
                }
              >
                <div className="fields">
                  <Field
                    label="Action"
                    name="action"
                    options={pick([
                      ["complete", "Complete visit"],
                      ["reschedule", "Reschedule visit"],
                      ...(selected.overdue &&
                      date(selected.scheduledDate) <= today()
                        ? [["miss", "Mark missed"]]
                        : []),
                      ["cancel", "Cancel visit"],
                    ])}
                    value={action}
                    onChange={(event) => setAction(event.target.value)}
                  />
                  {["complete", "reschedule"].includes(action) && (
                    <Field
                      key={action}
                      label={
                        action === "complete"
                          ? "Completion date (UTC)"
                          : "New date (UTC)"
                      }
                      name="date"
                      type="date"
                      defaultValue={today()}
                    />
                  )}
                  {["reschedule", "miss", "cancel"].includes(action) && (
                    <Field label="Reason" name="reason" maxLength="1000" />
                  )}
                </div>
                {action === "reschedule" && (
                  <small>
                    Rescheduling does not change the protocol window.
                  </small>
                )}
                <button type="button" onClick={() => setSelected(null)}>
                  Close
                </button>
              </Form>
            </div>
          )
        }
        path={path}
        filter={filter}
        statuses={visitStates}
        revision={revision + localRevision}
        searchLabel="Search visit or participant code"
        columns={[
          ["Visit", (row) => <strong>{row.name}</strong>],
          [
            "Participant",
            (row) => (
              <Link to={"/participants/" + row.participant?._id}>
                {row.participant?.code}
              </Link>
            ),
          ],
          [
            "Scheduled",
            (row) => (
              <time dateTime={date(row.scheduledDate)}>
                <span>
                  {new Date(row.scheduledDate).toLocaleDateString("en", {
                    month: "short",
                    timeZone: "UTC",
                  })}
                </span>
                {date(row.scheduledDate).slice(8)}
                <small>{date(row.scheduledDate).slice(0, 4)}</small>
              </time>
            ),
          ],
          [
            "Protocol window",
            (row) => date(row.windowStart) + " – " + date(row.windowEnd),
          ],
          ["Completed", (row) => date(row.completedDate)],
          [
            "Status",
            (row) => <Badge value={row.overdue ? "Overdue" : row.status} />,
          ],
          ...(canEdit
            ? [
                [
                  "Manage",
                  (row) =>
                    row.status === "Scheduled" && (
                      <button
                        onClick={() => {
                          setSelected(selected?._id === row._id ? null : row);
                          setAction("");
                        }}
                      >
                        {selected?._id === row._id
                          ? "Close editor"
                          : "Update visit"}
                      </button>
                    ),
                ],
              ]
            : []),
        ]}
      />
    </div>
  );
}
export function Visits() {
  const [study, setStudy] = useState("");
  const [site, setSite] = useState("");
  return (
    <>
      <Header
        title="Visits"
        subtitle="Review scheduled dates, protocol windows, and follow-up status."
      />
      <Panel>
        <ScopeFields {...{ study, setStudy, site, setSite }} />
        <VisitList key={study + "|" + site} filter={{ study, site }} />
      </Panel>
    </>
  );
}
function DeviationReferences({ study, site }) {
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const scope = { study, site, q: term, limit: 30 };
  const people = useResource(query("/participants", scope));
  const visits = useResource(query("/visits", scope));
  return (
    <>
      <label className="field">
        <span>Find a participant or visit</span>
        <div className="search-form">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setTerm(search.trim());
              }
            }}
          />
          <button type="button" onClick={() => setTerm(search.trim())}>
            Find
          </button>
        </div>
      </label>
      <div className="fields">
        <Field
          label="Participant (optional)"
          name="participant"
          optional
          options={pick(
            (people.data?.items || []).map((row) => [row._id, row.code]),
            "None",
          )}
        />
        <Field
          label="Visit (optional)"
          name="visit"
          optional
          options={pick(
            (visits.data?.items || []).map((row) => [
              row._id,
              row.name + " · " + row.participant?.code,
            ]),
            "None",
          )}
        />
      </div>
      {(people.error || visits.error) && (
        <Notice error={people.error || visits.error} />
      )}
    </>
  );
}
export function Deviations() {
  const { user } = useAuth();
  const [study, setStudy] = useState("");
  const [site, setSite] = useState("");
  const [reportStudy, setReportStudy] = useState("");
  const [reportSite, setReportSite] = useState("");
  const [report, setReport] = useState(false);
  const [resolution, setResolution] = useState(null);
  const [revision, setRevision] = useState(0);
  const done = () => {
    setResolution(null);
    setReport(false);
    setRevision((value) => value + 1);
  };
  const setStatus = (id, body) =>
    api("/deviations/" + id, { method: "PATCH", body });
  return (
    <>
      <Header
        title="Protocol deviations"
        subtitle="Record operational issues and track their review."
      >
        {[...operators, ...reviewers].includes(user.role) && (
          <button
            className="primary"
            onClick={() => {
              setReportStudy(study);
              setReportSite(site);
              setReport(!report);
            }}
          >
            {report ? "Close form" : "Report deviation"}
          </button>
        )}
      </Header>
      {report && (
        <Panel title="Report operational deviation">
          <Form
            button="Report"
            submit={(body) =>
              api("/deviations", {
                method: "POST",
                body: {
                  ...body,
                  participant: undefined,
                  visit: undefined,
                  ...(body.participant && { participant: body.participant }),
                  ...(body.visit && { visit: body.visit }),
                },
              })
            }
            onDone={done}
          >
            <ScopeFields
              study={reportStudy}
              site={reportSite}
              setStudy={setReportStudy}
              setSite={setReportSite}
              required
            />
            <Field label="Category" name="category" maxLength="80" />
            {reportStudy && reportSite && (
              <DeviationReferences
                key={reportStudy + "|" + reportSite}
                study={reportStudy}
                site={reportSite}
              />
            )}
            <Field
              label="Description"
              name="description"
              type="textarea"
              maxLength="1000"
            />
          </Form>
        </Panel>
      )}
      {resolution && (
        <Panel title={"Resolve " + resolution.category}>
          <Form
            button="Resolve"
            confirm="Resolve this deviation?"
            submit={(body) =>
              setStatus(resolution._id, { status: "Resolved", ...body })
            }
            onDone={done}
          >
            <Field
              label="Resolution notes"
              name="resolution"
              type="textarea"
              maxLength="1000"
            />
            <button type="button" onClick={() => setResolution(null)}>
              Cancel
            </button>
          </Form>
        </Panel>
      )}
      <Panel>
        <ScopeFields {...{ study, setStudy, site, setSite }} />
        <List
          key={study + "|" + site}
          path="/deviations"
          filter={{ study, site }}
          revision={revision}
          statuses={["Open", "Under Review", "Resolved"]}
          searchLabel="Search category or description"
          columns={[
            [
              "Deviation",
              (row) => (
                <>
                  <strong>{row.category}</strong>
                  <small className="cell-detail">{row.description}</small>
                  {row.resolution && (
                    <small className="cell-detail">
                      Resolution · {row.resolution}
                    </small>
                  )}
                </>
              ),
            ],
            [
              "Study and site",
              (row) => (
                <>
                  {row.study?.code}
                  <small className="cell-detail">{row.site?.name}</small>
                </>
              ),
            ],
            [
              "Participant / visit",
              (row) => (
                <>
                  {row.participant && (
                    <Link to={"/participants/" + row.participant._id}>
                      {row.participant.code}
                    </Link>
                  )}
                  <small className="cell-detail">{row.visit?.name}</small>
                </>
              ),
            ],
            [
              "Staff",
              (row) => (
                <>
                  {row.reporter?.name}
                  <small className="cell-detail">
                    {row.reviewer && "Review · " + row.reviewer.name}
                  </small>
                </>
              ),
            ],
            ["Status", (row) => <Badge value={row.status} />],
            ...(reviewers.includes(user.role)
              ? [
                  [
                    "Manage",
                    (row) =>
                      row.status === "Open" ? (
                        <Action
                          run={() =>
                            setStatus(row._id, { status: "Under Review" })
                          }
                          onDone={done}
                        >
                          Start review
                        </Action>
                      ) : (
                        row.status === "Under Review" && (
                          <button onClick={() => setResolution(row)}>
                            Resolve
                          </button>
                        )
                      ),
                  ],
                ]
              : []),
          ]}
        />
      </Panel>
    </>
  );
}
