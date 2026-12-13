import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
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
  Table,
  date,
  number,
  pick,
  useResource,
} from "../components/ui";
const statuses = [
  "Draft",
  "Active",
  "Enrollment Closed",
  "Completed",
  "Cancelled",
];

function StudyForm({ study, submit, onDone }) {
  return (
    <Form
      submit={(body) => submit({ ...body, target: Number(body.target) })}
      onDone={onDone}
    >
      <div className="fields">
        <Field label="Study code" name="code" defaultValue={study?.code} />
        <Field label="Study title" name="title" defaultValue={study?.title} />
        <Field label="Sponsor" name="sponsor" defaultValue={study?.sponsor} />
        <Field
          label="Phase"
          name="phase"
          options={["I", "II", "III", "IV"]}
          defaultValue={study?.phase || "III"}
        />
        <Field
          label="Start date (UTC)"
          name="startDate"
          type="date"
          defaultValue={study ? date(study.startDate) : ""}
        />
        <Field
          label="End date (UTC)"
          name="endDate"
          type="date"
          defaultValue={study ? date(study.endDate) : ""}
        />
        <Field
          label="Enrollment target"
          name="target"
          type="number"
          min="1"
          defaultValue={study?.target}
        />
      </div>
      <Field
        label="Description"
        name="description"
        type="textarea"
        defaultValue={study?.description}
      />
    </Form>
  );
}
export function Studies() {
  const { user } = useAuth();
  const [create, setCreate] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Header
        title="Studies"
        subtitle="Manage trial setup, protocol versions, and study sites."
      >
        {user.role === "Admin" && (
          <button className="primary" onClick={() => setCreate(!create)}>
            {create ? "Close form" : "New study"}
          </button>
        )}
      </Header>
      {create && (
        <Panel title="New study">
          <StudyForm
            submit={(body) => api("/studies", { method: "POST", body })}
            onDone={(row) => navigate("/studies/" + row._id)}
          />
        </Panel>
      )}
      <Panel>
        <List
          path="/studies"
          statuses={statuses}
          searchLabel="Search code, title, or sponsor"
          sort
          columns={[
            [
              "Study",
              (row) => (
                <Link to={"/studies/" + row._id}>
                  <strong>{row.code}</strong>
                  <small className="cell-detail">{row.title}</small>
                </Link>
              ),
            ],
            ["Sponsor", (row) => row.sponsor],
            ["Phase", (row) => row.phase],
            ["Status", (row) => <Badge value={row.status} />],
            ["Target", (row) => number(row.target)],
            ["Start date", (row) => date(row.startDate)],
          ]}
        />
      </Panel>
    </>
  );
}
function ProtocolForm({ protocol, onDone, base }) {
  const initial = { name: "", offset: 0, before: 0, after: 0 };
  const [templates, setTemplates] = useState(protocol?.templates || [initial]);
  function update(index, field, value) {
    setTemplates(
      templates.map((row, i) =>
        i === index ? { ...row, [field]: value } : row,
      ),
    );
  }
  const submit = (body) =>
    api(base + (protocol ? "/" + protocol._id : ""), {
      method: protocol ? "PUT" : "POST",
      body: {
        ...body,
        version: Number(body.version),
        templates: templates.map(({ name, offset, before, after }) => ({
          name,
          offset: Number(offset),
          before: Number(before),
          after: Number(after),
        })),
      },
    });
  return (
    <Form submit={submit} onDone={onDone}>
      <div className="fields">
        <Field
          label="Version"
          name="version"
          type="number"
          min="1"
          defaultValue={protocol?.version}
        />
        <Field
          label="Effective date (UTC)"
          name="effectiveDate"
          type="date"
          defaultValue={protocol ? date(protocol.effectiveDate) : ""}
        />
      </div>
      <Field
        label="Operational eligibility requirements"
        name="eligibility"
        type="textarea"
        defaultValue={protocol?.eligibility}
      />
      <Field
        label="Consent requirements"
        name="consent"
        type="textarea"
        defaultValue={protocol?.consent}
      />
      <h3>Visit templates</h3>
      {templates.map((row, index) => (
        <div className="template-row" key={index}>
          <Field
            label="Visit name"
            value={row.name}
            onChange={(e) => update(index, "name", e.target.value)}
          />
          <Field
            label="Day offset"
            type="number"
            min="0"
            value={row.offset}
            onChange={(e) => update(index, "offset", e.target.value)}
          />
          <Field
            label="Days before"
            type="number"
            min="0"
            value={row.before}
            onChange={(e) => update(index, "before", e.target.value)}
          />
          <Field
            label="Days after"
            type="number"
            min="0"
            value={row.after}
            onChange={(e) => update(index, "after", e.target.value)}
          />
          <button
            type="button"
            disabled={templates.length === 1}
            onClick={() =>
              setTemplates(templates.filter((_, i) => i !== index))
            }
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={templates.length >= 40}
        onClick={() => setTemplates([...templates, initial])}
      >
        Add template
      </button>
    </Form>
  );
}
function Protocols({ base, protocols, manage, reload }) {
  const [editing, setEditing] = useState(null);
  const onDone = () => {
    setEditing(null);
    reload();
  };
  return (
    <Panel title="Protocol versions">
      {manage && (
        <button onClick={() => setEditing(editing === "new" ? null : "new")}>
          {editing === "new" ? "Close form" : "New protocol version"}
        </button>
      )}
      {editing === "new" && <ProtocolForm base={base} onDone={onDone} />}
      {!protocols.length && (
        <Notice>No protocol versions are available.</Notice>
      )}
      {protocols.map((row) => (
        <details
          key={row._id}
          className="record-details"
          open={editing === row._id || undefined}
        >
          <summary>
            Version {row.version} · Effective {date(row.effectiveDate)}{" "}
            <Badge value={row.status} />
          </summary>
          <dl className="detail-list">
            <div>
              <dt>Eligibility</dt>
              <dd>{row.eligibility}</dd>
            </div>
            <div>
              <dt>Consent</dt>
              <dd>{row.consent}</dd>
            </div>
          </dl>
          <Table
            rows={row.templates}
            columns={[
              ["Visit", (item) => item.name],
              ["Day offset", (item) => item.offset],
              ["Days before", (item) => item.before],
              ["Days after", (item) => item.after],
            ]}
          />
          {manage && row.status === "Draft" && (
            <div className="actions">
              <button
                onClick={() => setEditing(editing === row._id ? null : row._id)}
              >
                Edit draft
              </button>
              <Action
                confirm="Publish this version? Published versions are immutable."
                run={() =>
                  api(base + "/" + row._id + "/publish", { method: "POST" })
                }
                onDone={onDone}
              >
                Publish
              </Action>
            </div>
          )}
          {editing === row._id && (
            <ProtocolForm base={base} protocol={row} onDone={onDone} />
          )}
        </details>
      ))}
    </Panel>
  );
}
function SearchChoices({ path, label, name, format, exclude = [] }) {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const result = useResource(query(path, { q: term, limit: 50, sort: "name" }));
  return (
    <>
      <label className="field">
        <span>Find {label.toLowerCase()}</span>
        <div className="search-form">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setTerm(search.trim());
              }
            }}
          />
          <button type="button" onClick={() => setTerm(search.trim())}>
            Find
          </button>
        </div>
      </label>
      {result.error && <Notice error={result.error} />}
      <Field
        label={label}
        name={name}
        options={pick(
          (result.data?.items || [])
            .filter((row) => !exclude.includes(row._id))
            .map(format),
          result.loading ? "Loading…" : "Select…",
        )}
      />
    </>
  );
}
function StudySites({ base, sites, manage, reload, terminal, canLink }) {
  const [editing, setEditing] = useState("");
  const [adding, setAdding] = useState(false);
  return (
    <Panel title="Research sites">
      {canLink && !terminal && (
        <button onClick={() => setAdding(!adding)}>
          {adding ? "Close form" : "Link a research site"}
        </button>
      )}
      {adding && (
        <Form
          button="Link site"
          submit={(body) =>
            api(base, {
              method: "POST",
              body: { ...body, target: Number(body.target) },
            })
          }
          onDone={() => {
            setAdding(false);
            reload();
          }}
        >
          <div className="fields">
            <SearchChoices
              path="/sites/catalog"
              label="Research site"
              name="site"
              format={(row) => [row._id, row.name]}
              exclude={sites.map((row) => row.site._id)}
            />
            <Field
              label="Enrollment target"
              name="target"
              type="number"
              min="1"
            />
          </div>
        </Form>
      )}
      <Table
        rows={sites}
        columns={[
          [
            "Research site",
            (row) => <Link to={"/sites/" + row.site._id}>{row.site.name}</Link>,
          ],
          ["Location", (row) => row.site.city + ", " + row.site.country],
          ["Target", (row) => number(row.target)],
          ["Status", (row) => <Badge value={row.status} />],
          ...(manage
            ? [
                [
                  "Manage",
                  (row) => (
                    <button onClick={() => setEditing(row._id)}>Edit</button>
                  ),
                ],
              ]
            : []),
        ]}
      />
      {sites
        .filter((row) => row._id === editing)
        .map((row) => (
          <Form
            key={row._id}
            button="Save study site"
            submit={(body) =>
              api(base + "/" + row.site._id, {
                method: "PUT",
                body: { ...body, target: Number(body.target) },
              })
            }
            onDone={() => {
              setEditing("");
              reload();
            }}
          >
            <h3>{row.site.name}</h3>
            <div className="fields">
              <Field
                label="Site status for this study"
                name="status"
                options={
                  row.status === "Pending"
                    ? terminal
                      ? ["Pending", "Closed"]
                      : ["Pending", "Active", "Closed"]
                    : row.status === "Active"
                      ? ["Active", "Closed"]
                      : ["Closed"]
                }
                defaultValue={row.status}
              />
              <Field
                label="Enrollment target"
                name="target"
                type="number"
                min="1"
                defaultValue={row.target}
                readOnly={terminal}
              />
            </div>
            <button type="button" onClick={() => setEditing("")}>
              Cancel edit
            </button>
          </Form>
        ))}
    </Panel>
  );
}
function Staff({ base, sites, staff, reload, role }) {
  const [adding, setAdding] = useState(false);
  return (
    <Panel title="Staff assignments">
      <button onClick={() => setAdding(!adding)}>
        {adding ? "Close form" : "Assign staff"}
      </button>
      {adding && (
        <Form
          button="Assign"
          submit={(body) =>
            api(base, {
              method: "POST",
              body: { user: body.user, ...(body.site && { site: body.site }) },
            })
          }
          onDone={() => {
            setAdding(false);
            reload();
          }}
        >
          <div className="fields">
            <SearchChoices
              path="/staff"
              label="Staff member"
              name="user"
              format={(row) => [row._id, row.name + " · " + row.role]}
            />
            <Field
              label="Assignment scope"
              name="site"
              optional
              options={pick(
                sites.map((row) => [row.site._id, row.site.name]),
                "Whole study",
              )}
            />
          </div>
          <small>
            CTMs use study scope. PIs and CRCs require a site. CRAs may use
            either scope.
          </small>
        </Form>
      )}
      <Table
        rows={staff}
        columns={[
          ["Staff member", (row) => row.user?.name || "Unavailable"],
          ["Role", (row) => row.user?.role],
          ["Scope", (row) => row.site?.name || "Whole study"],
          [
            "Manage",
            (row) =>
              row.user &&
              (role === "Admin" || row.site || row.user.role === "CRA") && (
                <Action
                  confirm="Remove this assignment?"
                  run={() =>
                    api(base, {
                      method: "DELETE",
                      body: {
                        user: row.user._id,
                        ...(row.site && { site: row.site._id }),
                      },
                    })
                  }
                  onDone={reload}
                >
                  Remove
                </Action>
              ),
          ],
        ]}
      />
    </Panel>
  );
}
export function StudyDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const base = "/studies/" + id;
  const { data, error, loading, reload } = useResource(base);
  const metrics = useResource("/analytics?study=" + id);
  const [edit, setEdit] = useState(false);
  const [tab, setTab] = useState("Overview");
  if (loading || error) return <Notice error={error}>Loading study…</Notice>;
  const { study, sites, protocols, staff } = data;
  const manager = ["Admin", "CTM"].includes(user.role);
  const terminal = ["Completed", "Cancelled"].includes(study.status);
  const next =
    {
      Draft: ["Active", "Cancelled"],
      Active: ["Enrollment Closed"],
      "Enrollment Closed": ["Completed", "Cancelled"],
    }[study.status] || [];
  return (
    <>
      <Link className="breadcrumb" to="/studies">
        Studies
      </Link>
      <Header
        title={study.code}
        subtitle={study.title}
        status={<Badge value={study.status} />}
      />
      <div className="tabs" aria-label="Study sections">
        {[
          "Overview",
          "Protocols",
          "Research sites",
          ...(manager ? ["Staff"] : []),
        ].map((label) => (
          <button
            key={label}
            aria-pressed={tab === label}
            className={tab === label ? "selected" : ""}
            onClick={() => setTab(label)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <div className="study-overview">
          <Panel title="Study details">
            <dl className="detail-list">
              <div>
                <dt>Sponsor</dt>
                <dd>{study.sponsor}</dd>
              </div>
              <div>
                <dt>Phase</dt>
                <dd>{study.phase}</dd>
              </div>
              <div>
                <dt>Study dates (UTC)</dt>
                <dd>
                  {date(study.startDate)} to {date(study.endDate)}
                </dd>
              </div>
              <div>
                <dt>Enrollment target</dt>
                <dd>{number(study.target)}</dd>
              </div>
            </dl>
            <p>{study.description}</p>
            {manager && !terminal && (
              <div className="actions">
                <button onClick={() => setEdit(!edit)}>
                  {edit ? "Close form" : "Edit study"}
                </button>
                {next.map((status) => (
                  <Action
                    key={status}
                    confirm={"Change study status to " + status + "?"}
                    run={() =>
                      api(base + "/status", {
                        method: "PATCH",
                        body: { status },
                      })
                    }
                    onDone={() => {
                      reload();
                      metrics.reload();
                    }}
                  >
                    {status === "Active"
                      ? "Activate"
                      : status === "Enrollment Closed"
                        ? "Close enrollment"
                        : status === "Completed"
                          ? "Complete study"
                          : "Cancel study"}
                  </Action>
                ))}
              </div>
            )}
            {edit && !terminal && (
              <StudyForm
                study={study}
                submit={(body) => api(base, { method: "PUT", body })}
                onDone={() => {
                  setEdit(false);
                  reload();
                  metrics.reload();
                }}
              />
            )}
          </Panel>
          <Panel title="Study progress">
            {metrics.data ? (
              <dl className="detail-list">
                <div>
                  <dt>Enrolled in your scope</dt>
                  <dd>
                    {metrics.data.enrolled} / {metrics.data.target}
                  </dd>
                </div>
                <div>
                  <dt>Active sites</dt>
                  <dd>{metrics.data.activeSites}</dd>
                </div>
                <div>
                  <dt>Overdue visits</dt>
                  <dd>{metrics.data.visits.overdue}</dd>
                </div>
                <div>
                  <dt>Open deviations</dt>
                  <dd>{metrics.data.openDeviations}</dd>
                </div>
              </dl>
            ) : (
              <Notice error={metrics.error}>Loading progress…</Notice>
            )}
            <Link to={"/participants?study=" + id}>View participants</Link>
          </Panel>
        </div>
      )}
      {tab === "Protocols" && (
        <Protocols
          base={base + "/protocols"}
          protocols={protocols}
          manage={manager && !terminal}
          reload={reload}
        />
      )}
      {tab === "Research sites" && (
        <StudySites
          base={base + "/sites"}
          sites={sites}
          manage={manager}
          reload={() => {
            reload();
            metrics.reload();
          }}
          terminal={terminal}
          canLink={user.role === "Admin"}
        />
      )}
      {tab === "Staff" && manager && (
        <Staff
          base={base + "/assignments"}
          sites={sites}
          staff={staff}
          reload={reload}
          role={user.role}
        />
      )}
    </>
  );
}
