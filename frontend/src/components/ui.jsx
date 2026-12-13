import { Fragment, useEffect, useState } from "react";
import { api, query } from "../api";

export function useResource(path, version = 0) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    if (!path) return;
    api(path)
      .then((data) => {
        if (active)
          setState({
            path,
            revision,
            version,
            data,
            error: "",
            loading: false,
          });
      })
      .catch((error) => {
        if (active)
          setState({
            path,
            revision,
            version,
            data: null,
            error: error.message,
            loading: false,
          });
      });
    return () => {
      active = false;
    };
  }, [path, revision, version]);
  const current =
    state.path === path &&
    state.revision === revision &&
    state.version === version;
  return {
    ...(current ? state : { data: null, error: "", loading: !!path }),
    reload: () => setRevision(revision + 1),
  };
}
export function Notice({ error, children }) {
  return error ? (
    <p className="notice error" role="alert">
      {error}
    </p>
  ) : (
    <p className="notice">{children}</p>
  );
}
export function Badge({ value }) {
  const tone = [
    "Active",
    "Available",
    "Eligible",
    "Enrolled",
    "Completed",
    "Published",
    "Resolved",
  ].includes(value)
    ? "good"
    : [
          "Overdue",
          "Missed",
          "Screen Failed",
          "Cancelled",
          "Closed",
          "Withdrawn",
        ].includes(value)
      ? "bad"
      : [
            "Open",
            "Under Review",
            "Enrollment Closed",
            "Screening",
            "Pending",
            "Scheduled",
          ].includes(value)
        ? "pending"
        : "neutral";
  return <span className={"badge " + tone}>{value}</span>;
}
export function Field({
  label,
  name,
  type = "text",
  options,
  optional = false,
  defaultValue,
  children,
  ...attributes
}) {
  const props = { name, required: !optional, defaultValue, ...attributes };
  return (
    <label className="field">
      <span>{label}</span>
      {options ? (
        <select {...props}>
          {options.map((item) => {
            const [value, text] = Array.isArray(item) ? item : [item, item];
            return (
              <option key={value} value={value}>
                {text}
              </option>
            );
          })}
        </select>
      ) : type === "textarea" ? (
        <textarea {...props} rows={3} />
      ) : (
        <input type={type} {...props} />
      )}
      {children}
    </label>
  );
}
export function Header({ status, title, subtitle, children }) {
  return (
    <div className="page-heading">
      <div>
        <div className="title-line">
          <h1>{title}</h1>
          {status}
        </div>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Panel({ title, children }) {
  return (
    <section className="panel">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}
export function Table({
  columns,
  rows,
  expandedId,
  editor,
  empty = "No records match these filters.",
}) {
  if (!rows?.length) return <Notice>{empty}</Notice>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map(([title]) => (
              <th key={title} scope="col">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <Fragment key={row._id || index}>
              <tr className={row.overdue ? "late" : undefined}>
                {columns.map(([title, render]) => (
                  <td key={title} data-label={title}>
                    {render(row)}
                  </td>
                ))}
              </tr>
              {editor && expandedId === row._id && (
                <tr className="editor">
                  <td colSpan={columns.length}>{editor}</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const date = (value) => (value ? String(value).slice(0, 10) : "—");
export const number = (value) => new Intl.NumberFormat("en").format(value);
export const today = () => new Date().toISOString().slice(0, 10);
export const values = (form) => Object.fromEntries(new FormData(form));
export const pick = (items, label = "Select…") => [["", label], ...items];
export function Form({ submit, onDone, button = "Save", children, confirm }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function handle(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    setError("");
    try {
      const result = await submit(values(form));
      if (!onDone) form.reset();
      onDone?.(result);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={handle} className="record-form">
      <fieldset disabled={busy}>
        {children}
        <div className="form-footer">
          <button className="primary" disabled={busy}>
            {busy ? "Working…" : button}
          </button>
        </div>
      </fieldset>
      {error && <Notice error={error} />}
    </form>
  );
}
export function Action({ children, run, onDone, confirm }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function click() {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    setError("");
    try {
      await run();
      onDone?.();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="action-feedback">
      <button type="button" disabled={busy} onClick={click}>
        {busy ? "Working…" : children}
      </button>
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
export function List({
  path,
  columns,
  statuses,
  filter = {},
  searchLabel = "Search",
  sort = false,
  revision = 0,
  empty,
  expandedId,
  editor,
}) {
  const [controls, setControls] = useState({
    q: "",
    status: "",
    sort: "newest",
    page: 1,
  });
  const [search, setSearch] = useState("");
  const url = query(path, { ...filter, ...controls });
  const result = useResource(url, revision);
  function change(patch) {
    setControls((previous) => ({ ...previous, page: 1, ...patch }));
  }
  return (
    <>
      <div className="toolbar">
        <form
          className="search-form"
          onSubmit={(e) => {
            e.preventDefault();
            change({ q: search.trim() });
          }}
        >
          <label>
            <span className="sr-only">{searchLabel}</span>
            <input
              type="search"
              placeholder={searchLabel}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button>Search</button>
          {controls.q && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                change({ q: "" });
              }}
            >
              Clear
            </button>
          )}
        </form>
        {statuses && (
          <label className="inline-field">
            Status{" "}
            <select
              value={controls.status}
              onChange={(e) => change({ status: e.target.value })}
            >
              <option value="">All statuses</option>
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
        )}
        {sort && (
          <label className="inline-field">
            Sort{" "}
            <select
              value={controls.sort}
              onChange={(e) => change({ sort: e.target.value })}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name or code</option>
            </select>
          </label>
        )}
      </div>
      {result.loading && <Notice>Loading records…</Notice>}
      {result.error && <Notice error={result.error} />}
      {result.data && (
        <>
          <Table
            expandedId={expandedId}
            editor={editor}
            columns={columns}
            rows={result.data.items}
            empty={empty}
          />
          {result.data.total > result.data.limit && (
            <div className="pagination">
              <span>
                {result.data.total} records · Page {controls.page} of{" "}
                {Math.ceil(result.data.total / result.data.limit)}
              </span>
              <button
                disabled={controls.page === 1}
                onClick={() => change({ page: controls.page - 1 })}
              >
                Previous
              </button>
              <button
                disabled={
                  controls.page * result.data.limit >= result.data.total
                }
                onClick={() => change({ page: controls.page + 1 })}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
export function ScopeFields({
  study,
  setStudy,
  site,
  setSite,
  required = false,
}) {
  const studies = useResource("/studies?limit=100&sort=name");
  const links = useResource(study ? query("/study-sites", { study }) : null);
  return (
    <div className="fields">
      <Field
        label="Study"
        name="study"
        optional={!required}
        options={pick(
          (studies.data?.items || []).map((item) => [item._id, item.code]),
          required ? "Select study" : "All studies",
        )}
        value={study}
        onChange={(e) => {
          setStudy(e.target.value);
          setSite("");
        }}
      />
      <Field
        label="Research site"
        name="site"
        optional={!required}
        options={pick(
          (links.data || []).map((item) => [item.site._id, item.site.name]),
          required ? "Select site" : "All sites",
        )}
        value={site}
        disabled={!study || links.loading}
        onChange={(e) => setSite(e.target.value)}
      />
      {(studies.error || links.error) && (
        <Notice error={studies.error || links.error} />
      )}
    </div>
  );
}
