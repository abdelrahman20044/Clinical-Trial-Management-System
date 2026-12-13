import { lazy, Suspense, useState } from "react";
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
import { Studies, StudyDetails } from "./pages/Studies";
import { Sites, SiteDetails, Users, AuditLog } from "./pages/Admin";
import { Participants, ParticipantDetails } from "./pages/Participants";
import { Visits, Deviations } from "./pages/Operations";

const Dashboard = lazy(() => import("./pages/Dashboard"));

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
function Brand() {
  return (
    <span className="brand">
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 36 36">
        {Array.from({ length: 16 }, (_, n) => (
          <path
            key={n}
            transform={"rotate(" + n * 22.5 + " 18 18)"}
            stroke="#bbeecc"
            strokeWidth="2.5"
            d={n % 4 ? "M18 1v9" : "M18 1v14"}
          />
        ))}
      </svg>
      Meridian
    </span>
  );
}
function Login() {
  const { user, signIn, startupError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  if (user) return <Navigate to={location.state?.from || "/"} replace />;
  return (
    <main className="login-shell">
      <div className="login-identity">
        <Brand />
        <span>Synthetic data workspace</span>
      </div>
      <div className="login-panel">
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
      <header
        className="masthead"
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            document.getElementById("menu").focus();
          }
        }}
      >
        <Link to="/" onClick={() => setOpen(false)}>
          <Brand />
        </Link>
        <button
          id="menu"
          className="menu-toggle"
          aria-controls="navigation"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Close menu" : "Menu"}
        </button>
        <nav
          className={open ? "open" : ""}
          id="navigation"
          aria-label="Main navigation"
        >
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
        <div className="account">
          <span className="avatar" aria-hidden="true">
            {user.name
              .split(" ")
              .slice(0, 2)
              .map((part) => part[0])
              .join("")}
          </span>
          <span>
            <strong>{user.name}</strong>
            <small>{user.role}</small>
          </span>
          <button
            aria-label="Sign out"
            title="Sign out"
            onClick={() => signOut().catch((error) => setError(error.message))}
          >
            <svg
              aria-hidden="true"
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <path d="M11 4H4v16h7M9 12h12m-5-5 5 5-5 5" />
            </svg>
          </button>
        </div>
      </header>
      <main className="content">
        {error && <Notice error={error} />}
        <Outlet />
      </main>
      <footer>Synthetic data workspace</footer>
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
        <Route
          index
          element={
            <Suspense fallback={<Notice>Loading overview.</Notice>}>
              <Dashboard />
            </Suspense>
          }
        />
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
