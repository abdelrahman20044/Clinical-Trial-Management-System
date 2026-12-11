import { useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useAuth } from "./Auth";
import { Field, Form, Notice } from "./components/ui";
import Dashboard from "./pages/Dashboard";
import { Studies, StudyDetails } from "./pages/Studies";
import { Sites, SiteDetails, Users, AuditLog } from "./pages/Admin";
import { Participants, ParticipantDetails } from "./pages/Participants";
import { Visits, Deviations } from "./pages/Operations";

const navigation = [
  ["/", "Overview"],
  ["/studies", "Studies"],
  ["/sites", "Research sites"],
  ["/participants", "Participants"],
  ["/visits", "Visits"],
  ["/deviations", "Deviations"],
  ["/audit", "Audit trail", ["Admin", "CTM", "CRA"]],
  ["/users", "Users", ["Admin"]],
];
function Login() {
  const { user, signIn, startupError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  if (user) return <Navigate to={location.state?.from || "/"} replace />;
  return (
    <main className="login-shell">
      <div className="login-panel">
        <div className="brand-symbol" aria-hidden="true">
          +
        </div>
        <h1>Clinical Trial Management</h1>
        <p>Sign in to your study operations workspace.</p>
        {startupError && <Notice error={startupError} />}
        <Form
          submit={signIn}
          onDone={() =>
            navigate(location.state?.from || "/", { replace: true })
          }
          button="Sign in"
        >
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
          />
        </Form>
      </div>
    </main>
  );
}
function Shell() {
  const { user, signOut } = useAuth();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const location = useLocation();
  if (!user)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  return (
    <div className="app-shell">
      <aside className={"sidebar" + (open ? " open" : "")}>
        <Link className="brand" to="/" onClick={() => setOpen(false)}>
          <span className="brand-symbol" aria-hidden="true">
            +
          </span>
          <span>
            Trial Operations<small>Clinical Trial Management</small>
          </span>
        </Link>
        <nav aria-label="Main navigation">
          {navigation
            .filter(([, , roles]) => !roles || roles.includes(user.role))
            .map(([to, title]) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                onClick={() => setOpen(false)}
              >
                {title}
              </NavLink>
            ))}
        </nav>
        <div className="workspace-label">Synthetic data workspace</div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button
            className="menu-toggle"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            Menu
          </button>
          <span className="workspace-title">Clinical operations</span>
          <div className="account">
            <span>
              <strong>{user.name}</strong>
              <small>{user.role}</small>
            </span>
            <button
              onClick={() =>
                signOut().catch((error) => setError(error.message))
              }
            >
              Sign out
            </button>
          </div>
        </header>
        <main className="content">
          {error && <Notice error={error} />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
function RequireRole({ roles, children }) {
  return roles.includes(useAuth().user.role) ? (
    children
  ) : (
    <Notice error="Your role cannot open this page." />
  );
}
export default function App() {
  const { ready } = useAuth();
  if (!ready)
    return (
      <main className="login-shell">
        <Notice>Loading workspace…</Notice>
      </main>
    );
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="studies" element={<Studies />} />
        <Route path="studies/:id" element={<StudyDetails />} />
        <Route path="sites" element={<Sites />} />
        <Route path="sites/:id" element={<SiteDetails />} />
        <Route path="participants" element={<Participants />} />
        <Route path="participants/:id" element={<ParticipantDetails />} />
        <Route path="visits" element={<Visits />} />
        <Route path="deviations" element={<Deviations />} />
        <Route
          path="audit"
          element={
            <RequireRole roles={["Admin", "CTM", "CRA"]}>
              <AuditLog />
            </RequireRole>
          }
        />
        <Route
          path="users"
          element={
            <RequireRole roles={["Admin"]}>
              <Users />
            </RequireRole>
          }
        />
        <Route path="*" element={<Notice error="Page not found." />} />
      </Route>
    </Routes>
  );
}
