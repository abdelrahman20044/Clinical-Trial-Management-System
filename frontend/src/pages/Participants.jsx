import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api } from "../api";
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
  today,
  useResource,
} from "../components/ui";
import { VisitList } from "./Operations";
export const participantOperators = ["PI", "CRC"];
const statuses = [
  "Screening",
  "Eligible",
  "Screen Failed",
  "Enrolled",
  "Withdrawn",
  "Completed",
];

export function Participants() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [study, setStudy] = useState(params.get("study") || "");
  const [site, setSite] = useState(params.get("site") || "");
  const [create, setCreate] = useState(false);
  const [newStudy, setNewStudy] = useState(study);
  const [newSite, setNewSite] = useState(site);
  const navigate = useNavigate();
  return (
    <>
      <Header
        title="Participants"
        subtitle="Track screening, consent, enrollment, and follow-up."
      >
        {participantOperators.includes(user.role) && (
          <button
            className="primary"
            onClick={() => {
              setNewStudy(study);
              setNewSite(site);
              setCreate(!create);
            }}
          >
            {create ? "Close form" : "Register participant"}
          </button>
        )}
      </Header>
      {create && (
        <Panel title="Register participant">
          <Form
            button="Register"
            submit={(body) => api("/participants", { method: "POST", body })}
            onDone={(row) => navigate("/participants/" + row._id)}
          >
            <ScopeFields
              study={newStudy}
              setStudy={setNewStudy}
              site={newSite}
              setSite={setNewSite}
              required
            />
            <Field
              label="Pseudonymous participant code"
              name="code"
              maxLength="40"
              placeholder="P-001"
            />
          </Form>
        </Panel>
      )}
      <Panel>
        <ScopeFields {...{ study, setStudy, site, setSite }} />
        <List
          key={study + "|" + site}
          path="/participants"
          filter={{ study, site }}
          statuses={statuses}
          sort
          searchLabel="Search participant code"
          columns={[
            [
              "Participant",
              (row) => <Link to={"/participants/" + row._id}>{row.code}</Link>,
            ],
            ["Study", (row) => row.study.code],
            ["Research site", (row) => row.site.name],
            ["Status", (row) => <Badge value={row.status} />],
            ["Consent date", (row) => date(row.consentDate)],
            ["Enrolled", (row) => date(row.enrolledAt)],
          ]}
        />
      </Panel>
    </>
  );
}
export function ParticipantDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const base = "/participants/" + id;
  const { data, error, loading, reload } = useResource(base);
  const [action, setAction] = useState("");
  const [revision, setRevision] = useState(0);
  if (loading || error)
    return <Notice error={error}>Loading participant…</Notice>;
  const { participant: person, history, protocol } = data;
  const screening = ["Screening", "Eligible"].includes(person.status);
  const run = (action, body = {}) =>
    api(base + "/actions", { method: "POST", body: { action, ...body } });
  const done = () => {
    setAction("");
    reload();
    setRevision((value) => value + 1);
  };
  const labels = {
    "screen-fail": "Record screen failure",
    withdraw: "Withdraw participant",
    consent: "Record consent",
  };
  return (
    <>
      <Link className="breadcrumb" to="/participants">
        Participants
      </Link>
      <Header title={person.code} subtitle="Participant record">
        <Badge value={person.status} />
      </Header>
      <div className="dashboard-grid">
        <Panel title="Participant details">
          <dl className="detail-list">
            <div>
              <dt>Study</dt>
              <dd>
                <Link to={"/studies/" + person.study}>Study details</Link>
              </dd>
            </div>
            <div>
              <dt>Research site</dt>
              <dd>
                <Link to={"/sites/" + person.site}>Site details</Link>
              </dd>
            </div>
            <div>
              <dt>Protocol version</dt>
              <dd>{protocol?.version || "—"}</dd>
            </div>
            <div>
              <dt>Consent</dt>
              <dd>{date(person.consentDate)}</dd>
            </div>
            <div>
              <dt>Enrolled</dt>
              <dd>{date(person.enrolledAt)}</dd>
            </div>
          </dl>
          {protocol && (
            <details className="record-details">
              <summary>Screening and consent requirements</summary>
              <dl className="detail-list">
                <div>
                  <dt>Eligibility</dt>
                  <dd>{protocol.eligibility}</dd>
                </div>
                <div>
                  <dt>Consent</dt>
                  <dd>{protocol.consent}</dd>
                </div>
              </dl>
            </details>
          )}
          {participantOperators.includes(user.role) &&
            (screening || person.status === "Enrolled") && (
              <>
                <div className="actions">
                  {person.status === "Screening" && (
                    <Action
                      run={() => run("confirm-eligibility")}
                      confirm="Confirm operational eligibility under this protocol?"
                      onDone={done}
                    >
                      Confirm eligibility
                    </Action>
                  )}
                  {screening && (
                    <>
                      <button onClick={() => setAction("consent")}>
                        {person.consentDate
                          ? "Update consent"
                          : "Record consent"}
                      </button>
                      <Action
                        run={() => run("refresh-screening")}
                        confirm="Use the latest effective protocol and reset eligibility and consent?"
                        onDone={done}
                      >
                        Refresh screening protocol
                      </Action>
                      <button onClick={() => setAction("screen-fail")}>
                        Record screen failure
                      </button>
                    </>
                  )}
                  {person.status === "Eligible" && person.consentDate && (
                    <Action
                      confirm="Enroll this participant and generate their protocol visits?"
                      run={() => run("enroll")}
                      onDone={done}
                    >
                      Enroll participant
                    </Action>
                  )}
                  {person.status === "Enrolled" && (
                    <Action
                      confirm="Mark this participant's follow-up complete?"
                      run={() => run("complete")}
                      onDone={done}
                    >
                      Complete follow-up
                    </Action>
                  )}
                  <button onClick={() => setAction("withdraw")}>
                    Withdraw
                  </button>
                </div>
                {action && (
                  <Form
                    key={action}
                    button={labels[action]}
                    submit={(body) => run(action, body)}
                    onDone={done}
                    confirm={
                      action === "withdraw"
                        ? "Withdraw and cancel remaining scheduled visits?"
                        : undefined
                    }
                  >
                    {action === "consent" ? (
                      <Field
                        label="Confirmed consent date (UTC)"
                        name="date"
                        type="date"
                        min={
                          protocol ? date(protocol.effectiveDate) : undefined
                        }
                        max={today()}
                        defaultValue={
                          person.consentDate
                            ? date(person.consentDate)
                            : today()
                        }
                      />
                    ) : (
                      <Field
                        label="Reason"
                        name="reason"
                        type="textarea"
                        maxLength="1000"
                      />
                    )}
                    <button type="button" onClick={() => setAction("")}>
                      Cancel
                    </button>
                  </Form>
                )}
              </>
            )}
        </Panel>
        <Panel title="Status history">
          <ol className="timeline">
            {history.map((event) => (
              <li key={event._id}>
                <strong>
                  {event.changes.status.from &&
                    event.changes.status.from + " → "}
                  {event.changes.status.to}
                </strong>
                <small>
                  {new Date(event.createdAt)
                    .toISOString()
                    .slice(0, 16)
                    .replace("T", " ")}{" "}
                  UTC · {event.actor?.name || "Former staff"}
                </small>
                {event.changes.reason && <p>{event.changes.reason}</p>}
              </li>
            ))}
          </ol>
          {!history.length && <Notice>No status changes recorded.</Notice>}
        </Panel>
      </div>
      <Panel title="Protocol visits">
        <VisitList path={base + "/visits"} revision={revision} />
      </Panel>
    </>
  );
}
