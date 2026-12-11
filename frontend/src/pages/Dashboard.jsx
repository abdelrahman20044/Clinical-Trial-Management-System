import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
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

export default function Dashboard() {
  const [study, setStudy] = useState("");
  const [site, setSite] = useState("");
  const { data, error, loading } = useResource(
    query("/analytics", { study, site }),
  );
  const metrics = data && [
    [
      "Enrollment",
      number(data.enrolled) + " / " + number(data.target),
      data.targetBasis,
    ],
    ["Active research sites", number(data.activeSites)],
    ["Upcoming visits", number(data.visits.upcoming), "Next 30 days"],
    ["Overdue visits", number(data.visits.overdue)],
    ["Completed visits", number(data.visits.completed)],
    ["Open deviations", number(data.openDeviations)],
  ];
  return (
    <>
      <Header
        title="Operational overview"
        subtitle="Enrollment, visits, and deviations across your assigned studies."
      />
      <Panel>
        <ScopeFields {...{ study, setStudy, site, setSite }} />
      </Panel>
      {loading && <Notice>Loading operational metrics…</Notice>}
      {error && <Notice error={error} />}
      {data && (
        <>
          <div className="metrics">
            {metrics.map(([label, value, hint]) => (
              <div className="metric" key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
                {hint && <small>{hint}</small>}
              </div>
            ))}
          </div>
          <div className="dashboard-grid">
            <Panel title="Enrollment trend">
              {data.trend.length ? (
                <div
                  className="chart"
                  role="img"
                  aria-label="Monthly enrollment and cumulative enrollment against target"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={data.trend.map((row) => ({
                        ...row,
                        target: data.target,
                      }))}
                      margin={{ top: 12, right: 0, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid stroke="#e3eaf0" vertical={false} />
                      <XAxis
                        dataKey="month"
                        fontSize={11}
                        tickLine={false}
                        minTickGap={12}
                      />
                      <YAxis
                        yAxisId="total"
                        width={40}
                        fontSize={11}
                        allowDecimals={false}
                      />
                      <YAxis
                        yAxisId="monthly"
                        orientation="right"
                        width={32}
                        fontSize={11}
                        allowDecimals={false}
                      />
                      <Tooltip />
                      <Legend />
                      <Bar
                        yAxisId="monthly"
                        dataKey="count"
                        name="Monthly (right axis)"
                        fill="#a6cdd9"
                        maxBarSize={28}
                      />
                      <Line
                        yAxisId="total"
                        dataKey="cumulative"
                        name="Cumulative"
                        stroke="#236782"
                        strokeWidth={2}
                      />
                      <Line
                        yAxisId="total"
                        dataKey="target"
                        name="Overall target"
                        stroke="#747f8a"
                        strokeDasharray="5 5"
                        dot={false}
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Notice>No enrollments in this scope yet.</Notice>
              )}
              {data.trend.length > 0 && (
                <details className="data-details">
                  <summary>Monthly values</summary>
                  <Table
                    rows={data.trend}
                    columns={[
                      ["Month", (row) => row.month],
                      ["Monthly", (row) => row.count],
                      ["Cumulative", (row) => row.cumulative],
                    ]}
                  />
                </details>
              )}
            </Panel>
            <Panel title="Participant status">
              {data.statuses.length ? (
                <div
                  className="chart"
                  role="img"
                  aria-label="Participant counts by status"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={data.statuses}
                      margin={{ left: 8, right: 18 }}
                    >
                      <CartesianGrid stroke="#e3eaf0" horizontal={false} />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        fontSize={11}
                      />
                      <YAxis
                        type="category"
                        dataKey="_id"
                        width={92}
                        fontSize={11}
                      />
                      <Tooltip />
                      <Bar
                        dataKey="count"
                        name="Participants"
                        fill="#236782"
                        maxBarSize={24}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Notice>No participants in this scope yet.</Notice>
              )}
            </Panel>
          </div>
          <Panel title="Enrollment by research site">
            <Table
              rows={data.sites}
              columns={[
                ["Research site", (row) => row.name],
                ["Enrolled", (row) => number(row.count)],
                ["Target", (row) => number(row.target)],
                [
                  "Progress",
                  (row) =>
                    row.target
                      ? Math.round((row.count / row.target) * 100) + "%"
                      : "—",
                ],
              ]}
            />
          </Panel>
        </>
      )}
    </>
  );
}
