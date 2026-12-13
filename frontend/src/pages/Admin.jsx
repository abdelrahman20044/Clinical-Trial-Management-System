import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, query } from "../api";
import { useAuth } from "../Auth";
import {
  Badge,
  Field,
  Form,
  Header,
  List,
  Notice,
  Panel,
  ScopeFields,
  Table,
  number,
  useResource,
} from "../components/ui";
const roles = ["Admin", "CTM", "CRA", "PI", "CRC"];
function SiteForm({ site, onDone }) {
  return (
    <Form
      submit={(body) =>
        api("/sites" + (site ? "/" + site._id : ""), {
          method: site ? "PUT" : "POST",
          body,
        })
      }
      onDone={onDone}
    >
      <div className="fields">
        <Field name="code" label="Site code" defaultValue={site?.code} />
        <Field name="name" label="Site name" defaultValue={site?.name} />
        <Field name="city" label="City" defaultValue={site?.city} />
        <Field name="country" label="Country" defaultValue={site?.country} />
        <Field
          name="status"
          label="Global status"
          options={["Available", "Closed"]}
          defaultValue={site?.status}
        />
      </div>
    </Form>
  );
}
export function Sites() {
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Header
        title="Research sites"
        subtitle="View site availability, study assignments, and enrollment."
      >
        {user.role === "Admin" && (
          <button className="primary" onClick={() => setAdding(!adding)}>
            {adding ? "Close form" : "New research site"}
          </button>
        )}
      </Header>
      {adding && (
        <Panel title="New research site">
          <SiteForm onDone={(row) => navigate("/sites/" + row._id)} />
        </Panel>
      )}
      <Panel>
        <List
          path="/sites"
          statuses={["Available", "Closed"]}
          sort
          searchLabel="Search site name or location"
          columns={[
            [
              "Research site",
              (row) => (
                <Link to={"/sites/" + row._id}>
                  {row.name}
                  <small className="cell-detail">{row.code}</small>
                </Link>
              ),
            ],
            ["City", (row) => row.city],
            ["Country", (row) => row.country],
            ["Availability", (row) => <Badge value={row.status} />],
          ]}
        />
      </Panel>
    </>
  );
}
export function SiteDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: site, error, loading, reload } = useResource("/sites/" + id);
  const links = useResource(query("/study-sites", { site: id }));
  const metrics = useResource(query("/analytics", { site: id }));
  const [editing, setEditing] = useState(false);
  if (loading || error) return <Notice error={error}>Loading site…</Notice>;
  return (
    <>
      <Link className="breadcrumb" to="/sites">
        Research sites
      </Link>
      <Header
        title={site.name}
        status={<Badge value={site.status} />}
        subtitle={site.code + " · " + site.city + ", " + site.country}
      >
        {user.role === "Admin" && (
          <button onClick={() => setEditing(!editing)}>
            {editing ? "Close form" : "Edit site"}
          </button>
        )}
      </Header>
      {editing && (
        <Panel title="Edit research site">
          <SiteForm
            site={site}
            onDone={() => {
              setEditing(false);
              reload();
            }}
          />
        </Panel>
      )}
      <div className="site-summary">
        <Panel title="Operations summary">
          {metrics.data ? (
            <dl className="detail-list">
              <div>
                <dt>Enrollment across assigned studies</dt>
                <dd>
                  {number(metrics.data.enrolled)} /{" "}
                  {number(metrics.data.target)}
                </dd>
              </div>
              <div>
                <dt>Upcoming visits</dt>
                <dd>{metrics.data.visits.upcoming}</dd>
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
            <Notice error={metrics.error}>Loading metrics…</Notice>
          )}
        </Panel>
      </div>
      <Panel title="Study assignments">
        {links.data ? (
          <Table
            rows={links.data}
            columns={[
              [
                "Study",
                (row) => (
                  <Link to={"/studies/" + (row.study?._id || row.study)}>
                    {row.study?.code || "Study details"}
                  </Link>
                ),
              ],
              ["Enrollment target", (row) => number(row.target)],
              ["Site status", (row) => <Badge value={row.status} />],
            ]}
          />
        ) : (
          <Notice error={links.error}>Loading assignments…</Notice>
        )}
      </Panel>
    </>
  );
}
export function Users() {
  const [selected, setSelected] = useState(null);
  const [revision, setRevision] = useState(0);
  const editing = selected && selected !== "new";
  const done = () => {
    setSelected(null);
    setRevision((value) => value + 1);
  };
  return (
    <>
      <Header
        title="Users"
        subtitle="Manage accounts and roles. Staff access is assigned within each study."
      >
        <button
          className="primary"
          onClick={() => setSelected(selected === "new" ? null : "new")}
        >
          {selected === "new" ? "Close form" : "New user"}
        </button>
      </Header>
      {selected && (
        <Panel title={editing ? "Edit " + selected.name : "New user"}>
          <Form
            key={editing ? selected._id : "new"}
            onDone={done}
            submit={({ active, ...body }) =>
              api("/users" + (editing ? "/" + selected._id : ""), {
                method: editing ? "PUT" : "POST",
                body: editing ? { ...body, active: active === "true" } : body,
              })
            }
          >
            <div className="fields">
              <Field
                label="Name"
                name="name"
                defaultValue={editing ? selected.name : ""}
              />
              {!editing && (
                <>
                  <Field label="Email address" name="email" type="email" />
                  <Field
                    label="Initial password"
                    name="password"
                    type="password"
                    minLength="12"
                    autoComplete="new-password"
                  />
                </>
              )}
              <Field
                label="Role"
                name="role"
                options={roles}
                defaultValue={editing ? selected.role : "CRC"}
              />
              {editing && (
                <Field
                  label="Account status"
                  name="active"
                  options={[
                    ["true", "Active"],
                    ["false", "Disabled"],
                  ]}
                  defaultValue={String(selected.active)}
                />
              )}
            </div>
            <button type="button" onClick={() => setSelected(null)}>
              Cancel
            </button>
          </Form>
        </Panel>
      )}
      <Panel>
        <List
          path="/users"
          revision={revision}
          sort
          searchLabel="Search name or email"
          columns={[
            [
              "Name",
              (row) => (
                <>
                  {row.name}
                  <small className="cell-detail">{row.email}</small>
                </>
              ),
            ],
            ["Role", (row) => row.role],
            [
              "Account",
              (row) => <Badge value={row.active ? "Active" : "Disabled"} />,
            ],
            [
              "Manage",
              (row) => (
                <button onClick={() => setSelected(row)}>Edit user</button>
              ),
            ],
          ]}
        />
      </Panel>
    </>
  );
}
function readable(value) {
  if (value === null || value === undefined) return "—";
  return typeof value === "object"
    ? JSON.stringify(value, null, 2)
    : String(value);
}
export function AuditLog() {
  const [study, setStudy] = useState("");
  const [site, setSite] = useState("");
  const [entityType, setEntityType] = useState("");
  return (
    <>
      <Header
        title="Audit trail"
        subtitle="Review recorded changes to clinical operations and access."
      />
      <Panel>
        <div className="audit-filters">
          <ScopeFields {...{ study, setStudy, site, setSite }} />
          <Field
            label="Entity type"
            optional
            options={[
              ["", "All entity types"],
              "Study",
              "Site",
              "StudySite",
              "Protocol",
              "Assignment",
              "Participant",
              "Visit",
              "Deviation",
              "User",
            ]}
            value={entityType}
            onChange={(event) => setEntityType(event.target.value)}
          />
        </div>
        <List
          key={[study, site, entityType].join("|")}
          path="/audit"
          filter={{ study, site, entityType }}
          searchLabel="Search action or entity type"
          columns={[
            [
              "Time (UTC)",
              (row) =>
                new Date(row.createdAt)
                  .toISOString()
                  .slice(0, 19)
                  .replace("T", " "),
            ],
            ["Actor", (row) => row.actor?.name || "Former staff"],
            ["Action", (row) => row.action],
            [
              "Context",
              (row) => (
                <>
                  {row.study?.code || "Global"}
                  <small className="cell-detail">{row.site?.name}</small>
                </>
              ),
            ],
            [
              "Changes",
              (row) => (
                <details>
                  <summary>{row.entityType}</summary>
                  <small className="cell-detail">{row.entityId}</small>
                  <dl className="audit-changes">
                    {Object.entries(row.changes || {}).map(([field, value]) => (
                      <div key={field}>
                        <dt>{field}</dt>
                        <dd>
                          {value &&
                          typeof value === "object" &&
                          "from" in value ? (
                            <>
                              <pre>{readable(value.from)}</pre>
                              <span>→</span>
                              <pre>{readable(value.to)}</pre>
                            </>
                          ) : (
                            <pre>{readable(value)}</pre>
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ),
            ],
          ]}
        />
      </Panel>
    </>
  );
}
