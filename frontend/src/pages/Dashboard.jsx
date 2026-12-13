import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Header,
  Notice,
  Panel,
  ScopeFields,
  Table,
  number,
  useResource,
} from "../components/ui";
import { query } from "../api";

const percent = (count, total) =>
  total ? Math.round((count * 100) / total) + "%" : "—";
const monthLabel = (month) =>
  new Date(month + "-01T00:00:00Z").toLocaleDateString("en", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });

function Enrollment({ data }) {
  const { trend, enrolled, target, targetBasis } = data;
  return (
    <Panel title="Cumulative enrollment">
      <div className="enrollment">
        <strong>
          {number(enrolled)} / {number(target)}
        </strong>
        <span>{targetBasis}</span>
        {target > 0 && (
          <span className="badge good">{percent(enrolled, target)}</span>
        )}
      </div>
      {trend.length ? (
        <>
          <div
            className="chart"
            role="img"
            aria-label="Cumulative participant enrollment by month"
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trend}
                margin={{ top: 25, right: 26, left: 0, bottom: 5 }}
              >
                <defs>
                  <pattern
                    id="hatch"
                    width="6"
                    height="6"
                    patternUnits="userSpaceOnUse"
                  >
                    <path d="M0 6L6 0" stroke="#b9d9ca" strokeWidth="1.4" />
                  </pattern>
                </defs>
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 4"
                  stroke="#d5e1d9"
                />
                <XAxis
                  dataKey="month"
                  tickFormatter={monthLabel}
                  minTickGap={14}
                  tickLine={false}
                  axisLine={false}
                  fontSize={12}
                  padding={{ left: 18, right: 10 }}
                />
                <YAxis
                  allowDecimals={false}
                  width={40}
                  axisLine={false}
                  tickLine={false}
                  fontSize={12}
                  domain={[0, "auto"]}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    const point = payload?.[0]?.payload;
                    return active && point ? (
                      <div className="chart-tip">
                        <b>{monthLabel(point.month)}</b>
                        <p>New: {number(point.count)}</p>
                        <p>Cumulative: {number(point.cumulative)}</p>
                      </div>
                    ) : null;
                  }}
                />
                <Area
                  isAnimationActive={false}
                  dataKey="cumulative"
                  type="linear"
                  stroke="#14735f"
                  strokeWidth={3}
                  fill="url(#hatch)"
                  fillOpacity={1}
                  dot={
                    trend.length <= 18
                      ? { r: 4, fill: "#fff", strokeWidth: 2 }
                      : false
                  }
                >
                  {trend.length <= 8 && (
                    <LabelList
                      dataKey="cumulative"
                      position="top"
                      offset={9}
                      fill="#173b36"
                      fontSize={13}
                    />
                  )}
                </Area>
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {trend.length > 1 && trend.length <= 8 && (
            <div className="monthly">
              <span>New</span>
              {trend.map((row) => (
                <b key={row.month} title={row.month}>
                  +{number(row.count)}
                </b>
              ))}
            </div>
          )}
          <details className="data-details">
            <summary>Monthly values</summary>
            <Table
              rows={trend}
              columns={[
                ["Month", (r) => r.month],
                ["Monthly", (r) => number(r.count)],
                ["Cumulative", (r) => number(r.cumulative)],
              ]}
            />
          </details>
        </>
      ) : (
        <Notice>No enrollments in this scope yet.</Notice>
      )}
    </Panel>
  );
}
const symbols = [
  "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18",
  "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  "M10 5q2-4 4 0l8 14q1 2-2 2H4q-3 0-2-2zM12 10v4m0 3v.1",
  "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6",
];
function Summary({ data }) {
  const metrics = [
    ["Upcoming visits", data.visits.upcoming, "Next 30 days"],
    ["Overdue visits", data.visits.overdue],
    ["Open deviations", data.openDeviations],
    ["Completed visits", data.visits.completed],
  ];
  return (
    <Panel title="Visit & deviation summary">
      {metrics.map(([label, value, hint], index) => (
        <div
          key={label}
          className={"metric" + (index === 1 && value ? " warning" : "")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d={symbols[index]} />
          </svg>
          <div>
            {label}
            {hint && <small>{hint}</small>}
          </div>
          <strong>{number(value)}</strong>
        </div>
      ))}
    </Panel>
  );
}
const colors = {
  Enrolled: "#126456",
  Eligible: "#d79736",
  Screening: "#80afab",
  Withdrawn: "#bb5840",
  Completed: "#426a91",
  "Screen Failed": "#895f52",
};
function Status({ rows }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const sorted = [...rows].sort((a, b) => b.count - a.count);
  return (
    <Panel title="Participant status">
      {total ? (
        <>
          <small>{number(total)} total</small>
          <div className="segments" aria-hidden="true">
            {sorted.map((row) => (
              <span
                key={row._id}
                style={{ flex: row.count, background: colors[row._id] }}
              />
            ))}
          </div>
          {sorted.map((row) => (
            <div className="state" key={row._id}>
              <span style={{ background: colors[row._id] }} />
              {row._id}
              <b>{number(row.count)}</b>
              <span>{((100 * row.count) / total).toFixed(1)}%</span>
            </div>
          ))}
        </>
      ) : (
        <Notice>No participants in this scope yet.</Notice>
      )}
    </Panel>
  );
}

export default function Dashboard() {
  const [study, setStudy] = useState("");
  const [site, setSite] = useState("");
  const { data, loading, error } = useResource(
    query("/analytics", { study, site }),
  );
  return (
    <>
      <Header title="Operational overview">
        <ScopeFields {...{ study, setStudy, site, setSite }} />
      </Header>
      {loading && <Notice>Loading operational metrics.</Notice>}
      {error && <Notice error={error} />}
      {data && (
        <div className="dashboard">
          <Enrollment data={data} />
          <Summary data={data} />
          <Panel title="Enrollment by research site">
            <small>
              {number(data.activeSites)} active research{" "}
              {data.activeSites === 1 ? "site" : "sites"}
            </small>
            <Table
              rows={data.sites}
              columns={[
                ["Research site", (r) => <strong>{r.name}</strong>],
                ["Enrolled", (r) => number(r.count)],
                ["Target", (r) => number(r.target)],
                [
                  "Progress",
                  (r) => (
                    <div className="progress">
                      {r.target > 0 && (
                        <progress
                          aria-label={r.name}
                          value={Math.min(r.count, r.target)}
                          max={r.target}
                        />
                      )}
                      {percent(r.count, r.target)}
                    </div>
                  ),
                ],
              ]}
            />
          </Panel>
          <Status rows={data.statuses} />
        </div>
      )}
    </>
  );
}
