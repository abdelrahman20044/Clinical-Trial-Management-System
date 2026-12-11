# Clinical Trial Management System

A MERN portfolio application for coordinating synthetic clinical trial operations. The included DIABETES-301 study has a target of 600 participants, six research sites across Egypt, Kenya, and Jordan, and a 24-week follow-up schedule. The system supports multiple studies.

## Start locally

Use Node.js 24 LTS, npm, and Docker Compose v2. Commands below use PowerShell from the repository root. Use `npm` in place of `npm.cmd` on macOS or Linux.

```powershell
npm.cmd install
Copy-Item backend/.env.example backend/.env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Put the generated value in `backend/.env` as `JWT_SECRET`. Set `DEMO_PASSWORD` to a password of at least 12 characters for the synthetic accounts.

```powershell
docker compose up -d --wait mongo
npm.cmd run seed
npm.cmd run dev:api
```

In a second terminal, run `npm.cmd run dev:web` and open [http://localhost:5173](http://localhost:5173). Use the same hostname throughout. Vite proxies API calls to port 3000. The health and OpenAPI URLs are `/api/health` and `/api/openapi.json`.

### Run with Docker Compose

Docker builds use the workspace lockfile. If it is missing, generate it with `npm.cmd install --package-lock-only` before building. Copy the root `.env.example` to `.env`, set a generated `JWT_SECRET`, and set a development `DEMO_PASSWORD`.

```powershell
docker compose up --build --wait
docker compose exec -T api npm run seed
curl.exe --fail http://localhost:8080/api/health
```

Open [http://localhost:8080](http://localhost:8080). The local Compose environment creates a single-node MongoDB replica set and binds published ports to loopback. Keep its network and volumes local. The Nginx container serves the React build with same-origin API proxying. To stop the stack, run `docker compose down`.

### Demo accounts

Each account uses the development-only password you set before seeding. Repeated seeding preserves existing records and passwords.

| Email                | Role                          | Demo scope              |
| -------------------- | ----------------------------- | ----------------------- |
| `admin@ctms.example` | System Admin                  | Global administration   |
| `ctm@ctms.example`   | Clinical Trial Manager        | DIABETES-301            |
| `cra@ctms.example`   | Clinical Research Associate   | First three study sites |
| `pi@ctms.example`    | Principal Investigator        | Alexandria study site   |
| `crc@ctms.example`   | Clinical Research Coordinator | Alexandria study site   |

To try enrollment, sign in as CRC, register a pseudonymous participant in Alexandria, read the protocol requirements, confirm eligibility, record consent, and enroll. The participant details page lists generated visits and status history.

## Scope and permissions

| Capability                                                     | Admin  | CTM                                            | CRA                    | PI            | CRC           |
| -------------------------------------------------------------- | ------ | ---------------------------------------------- | ---------------------- | ------------- | ------------- |
| Manage user accounts and global site catalog                   | Yes    |                                                |                        |               |               |
| Create studies and link catalog sites                          | Yes    |                                                |                        |               |               |
| Manage study status, protocols, and linked site targets/status | Global | Assigned study                                 |                        |               |               |
| Manage staff assignments                                       | Global | Assigned study, site staff and study-wide CRAs |                        |               |               |
| Read operational records and analytics                         | Global | Assigned study                                 | Assigned study or site | Assigned site | Assigned site |
| Register, screen, consent, enroll and update visits            |        |                                                |                        | Assigned site | Assigned site |
| Report deviations                                              |        | Assigned study                                 | Assigned scope         | Assigned site | Assigned site |
| Review and resolve deviations                                  |        | Assigned study                                 | Assigned scope         |               |               |
| Read audit trail                                               | Global | Assigned study                                 | Assigned scope         |               |               |

Admins retain setup authority. CTMs and CRAs use the audit trail. PIs and CRCs can see the participant status timeline within their access scope. Resource checks run on the API. Admins grant CTM study access. The assignment directory shows managers active staff names and roles.

## Architecture and data

```text
backend/src/
  routes/       API contracts and OpenAPI registration
  controllers/  scoped read endpoints and response shaping
  services/     authentication, lifecycle rules, transactions, and analytics
  models/       Mongoose schemas and indexes
  validation/   Zod request schemas
backend/tests/  Jest + Supertest against a real replica set
frontend/src/
  pages/        workflow screens
  components/   forms, tables, filters, and status badges
  api.js        Fetch, access tokens, and refresh coordination
```

- **Study and site** are independent entities. **StudySite** holds enrollment target and operational status for a particular pairing. **Assignment** grants a user a study or study-site scope. A study-level assignment does not carry over to another study using the same site.
- **Protocol** embeds visit templates because they are read as one immutable published version. Participants keep their screening version. Staff must reconfirm screening and consent if a newer version takes effect before enrollment. Enrollment pins the effective version and creates distinct **Visit** records so they can progress independently.
- **Participants** store codes, lifecycle status, and operational dates. A study-level serialization write forces concurrent lifecycle operations to retry, including study or site closure during enrollment. Enrollment, its audit record, and visits share a transaction. Compound unique keys protect participant codes and generated visits.
- **Audit** is an append-only application collection. Participant status history reads its status-change events. Automatic deviations are written with the visit update. The audit interface has no mutation endpoints.
- **Analytics** counts historical enrollments, including participants who later withdraw. Monthly counts and cumulative totals run in MongoDB. The dashboard fills zero-enrollment months and draws a constant target reference. A study selection with study-wide access uses the study target. Site-scoped and cross-study views use the sum of visible study-site targets.

### Lifecycle rules

- Activation requires an effective published protocol and an active study site. Enrollment requires an active study within its enrollment dates, an active study site, eligibility, and recorded consent dated on or after the screening protocol's effective date. Targets are planning values.
- Enrollment closure blocks registration and enrollment. Existing follow-up continues. A study cannot complete or cancel while screening, eligible, or enrolled participants remain. Resolve scheduled visits to complete a participant.
- Dates use UTC calendar days. Rescheduling records a new appointment date while preserving the original inclusive protocol window. A scheduled visit becomes overdue the day after the window ends. Withdrawal cancels pending visits and preserves completed visits. Missed visits and out-of-window completions create deviations.
- Published protocol versions are immutable. Publication requires increasing versions and nondecreasing effective dates. Existing enrollees keep their scheduled visits.

### Authentication

The frontend keeps a 10-minute JWT in memory. The API also verifies the JWT's server-side session on each protected request, so session revocation takes immediate effect on subsequent requests. A strict, HttpOnly refresh cookie is scoped to `/api/auth`. HTTPS enables its Secure flag and is required for production mode. Cookie-auth endpoints validate the configured Origin and require a custom request header. Login and refresh have separate rate limits. In Compose, Nginx overwrites the forwarded client address and the API trusts that single proxy. Leave `TRUST_SINGLE_PROXY` unset for direct API connections.

Refresh tokens are random 256-bit values. MongoDB stores their hashes. An atomic compare-and-set rotates the current hash and remembers the consumed hash for reuse detection. A reused token revokes the session family. Refresh sessions last seven days and tracking is bounded. The client deduplicates refresh requests and uses Web Locks where available for same-origin tabs. A tab returns to sign-in if refresh resolves to a different account. Logout uses the tab's signed access token to revoke its own session, even if another tab has replaced the cookie. Browsers without Web Locks may require fresh sign-in after simultaneous refreshes in different tabs.

### Verification

```powershell
npm.cmd run lint
npm.cmd run format:check
npm.cmd run test:api
npm.cmd run test:web
npm.cmd run build
npm.cmd audit
```

The backend suite uses a real MongoDB binary in a disposable single-node replica set. Its first run may download MongoDB. To use an available replica set, set `TEST_MONGO_URI` to its URI. Tests isolate themselves in a uniquely named test database and drop that database at the end. GitHub Actions also checks Compose health, seeds twice, runs the study-to-enrollment flow in Chromium, and uploads screenshots. It audits npm dependencies and scans the current checkout and reachable Git history for secrets.

## Limitations

The system is for education and synthetic data. The demo uses a single MongoDB node, an in-process rate limiter, and application-level audit records. Medical decisions, real participant data, electronic signature compliance, treatment allocation, public deployment, and clinical efficacy analysis are outside the scope.
