# Meridian · Clinical Trial Management System

Meridian is a full-stack application for coordinating clinical trials across research sites. Study managers publish protocols and monitor enrollment. Site staff screen participants, record consent and manage follow-up visits. Monitors review deviations and trace changes through the audit trail.

> **Educational portfolio project.** Use synthetic data only. Meridian is not validated for clinical use, medical decisions, regulated electronic signatures or real participant records.

![Operational overview showing cumulative enrollment, site targets, visit counts and participant status](docs/screenshots/overview.png)

The seeded **DIABETES-301** study spans six sites in Egypt, Kenya and Jordan. Of 36 synthetic participants, 24 have enrolled against a target of 600. The screenshots come from Chromium runs of the application. Dates and visit counts depend on when the demo was seeded.

## From protocol to follow-up

1. **Set up a study.** An administrator links research sites and assigns staff. Activation requires an active study site and an effective published protocol. Each site has its own enrollment target and status.
2. **Screen and enroll.** Site staff register a participant code, confirm eligibility and record consent. If a newer protocol takes effect before enrollment, staff must repeat screening and consent. Published versions are immutable.
3. **Generate visits.** Enrollment fixes the protocol version and creates the visit schedule in one transaction. DIABETES-301 includes baseline and weeks 4, 8, 12, 16 and 24. Closing enrollment stops new registrations and enrollments while existing follow-up continues.
4. **Manage exceptions.** Rescheduling requires a reason and preserves the original protocol window. Marking a visit missed or completing it outside the window creates a deviation for review. Withdrawal cancels pending visits and retains completed visits.
5. **Monitor progress.** The overview separates cumulative enrollments from current participant status. Historical counts include later withdrawals. The chart carries the cumulative total through months with zero new enrollments. The target appears above the chart.

![Participant P-003 with status history, protocol windows and the inline Week 8 rescheduling form](docs/screenshots/participant-visits.png)

Visit dates use UTC calendar days. Both window boundaries are inclusive. A scheduled visit becomes overdue the day after its window closes.

## Technology and architecture

| Layer                                    | Implementation                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| [Web client](frontend/src)               | React 19, JavaScript, React Router, Vite, Tailwind CSS and Recharts                     |
| [REST API](backend/src)                  | Node.js 24, Express, Zod validation and OpenAPI                                         |
| [Persistence](backend/src/models)        | MongoDB 8 replica set, Mongoose, compound unique indexes and transactions               |
| [Local infrastructure](compose.yml)      | Docker Compose and Nginx with a same-origin `/api` proxy                                |
| [Verification](.github/workflows/ci.yml) | Jest, Supertest, Vitest, React Testing Library, Playwright, Gitleaks and GitHub Actions |

The repository uses npm workspaces. The React client sends requests through [a shared Fetch client](frontend/src/api.js). Express routes validate requests, controllers shape responses and [services](backend/src/services) enforce access and lifecycle rules.

- **Study and site isolation.** `StudySite` links a reusable research site to a study. An `Assignment` grants access to a study or a site within that study. The API checks both role and scope. Access to a site in one study does not grant access to the same site in another.
- **Concurrent enrollment.** A study-level write serializes conflicting operations. Enrollment, generated visits and the audit event commit together or roll back together. Unique indexes protect participant codes and generated visits.
- **Sessions.** The browser holds a short-lived access token in memory. The API checks the session on protected requests and rotates the HttpOnly refresh cookie. Reusing a consumed refresh token revokes its session family. The client coordinates refreshes across tabs where Web Locks are available.
- **Traceability.** The audit trail records changes and supplies the participant status history. The application exposes no audit update or delete endpoints.

## Run locally

Run the PowerShell examples from the repository root. Choose one setup. Both use the same local MongoDB volume. On macOS or Linux, use `npm`, `cp` and `curl` in place of `npm.cmd`, `Copy-Item` and `curl.exe`.

### Option 1 · Docker Compose

Use Docker with Linux containers and Compose v2. On first setup, copy the [Compose environment template](.env.example).

```powershell
Copy-Item .env.example .env
```

Set `JWT_SECRET` to a new random secret of at least 32 bytes and `DEMO_PASSWORD` to a separate development password of 12–72 ASCII characters. Use a password manager or generate a secret with Node.js using the command below. Keep both values local.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

```powershell
docker compose up --build --wait
docker compose exec -T api npm run seed
curl.exe --fail http://localhost:8080/api/health
```

Open [Meridian on port 8080](http://localhost:8080). The [OpenAPI document](http://localhost:8080/api/openapi.json) is available while the stack runs. Nginx serves the production frontend build and forwards API requests to Express. The MongoDB and web ports bind to loopback.

Stop the stack with `docker compose down`. This retains the database volume. Repeating the seed leaves an existing DIABETES-301 study and its accounts unchanged, including their passwords.

### Option 2 · Local development with hot reload

Use Node.js 24, npm and Docker Compose v2. For this setup, copy the [API environment template](backend/.env.example) on first use and set `JWT_SECRET` and `DEMO_PASSWORD` in `backend/.env` as described above. Leave the default origin and MongoDB URI in place.

```powershell
npm.cmd ci
Copy-Item backend/.env.example backend/.env
```

After editing `backend/.env`, run the following in the first terminal.

```powershell
docker compose up -d --wait mongo
npm.cmd run seed
npm.cmd run dev:api
```

In a second terminal at the repository root, start Vite.

```powershell
npm.cmd run dev:web
```

Open [Meridian on port 5173](http://localhost:5173). Use `localhost` consistently so the browser origin matches `APP_ORIGIN`. Vite proxies `/api` to port 3000. Keep `TRUST_SINGLE_PROXY` unset for direct API connections.

## Explore the demo

Use the `DEMO_PASSWORD` supplied during the first seed. Sign in as the **CRC** to try enrollment. In **Participants**, select DIABETES-301 and Alexandria Research Center, register a new synthetic code, confirm eligibility, record consent and enroll. Open the participant record to inspect the six generated visits.

| Account              | Role                          | Demo access                                           |
| -------------------- | ----------------------------- | ----------------------------------------------------- |
| `admin@ctms.example` | Administrator                 | Manage users, studies, sites and assignments globally |
| `ctm@ctms.example`   | Clinical Trial Manager        | Manage DIABETES-301, its protocols and linked sites   |
| `cra@ctms.example`   | Clinical Research Associate   | Monitor Alexandria, Mansoura and Nairobi              |
| `pi@ctms.example`    | Principal Investigator        | Manage participants and visits in Alexandria          |
| `crc@ctms.example`   | Clinical Research Coordinator | Manage participants and visits in Alexandria          |

<details>
<summary>Role and resource permissions</summary>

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

</details>

## Testing and verification

Use Node.js 24 and run these commands from the repository root. The API tests use a disposable MongoDB replica set and may download a MongoDB binary on the first run.

```powershell
npm.cmd ci
npm.cmd run lint
npm.cmd run format:check
npm.cmd run test:api
npm.cmd run test:web
npm.cmd run build
npm.cmd audit --omit=dev
npm.cmd audit
```

To reuse the local Compose replica set, start the `mongo` service and set `TEST_MONGO_URI` to `mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true` before running the API tests. The [integration suite](backend/tests/ctms.test.js) creates a uniquely named test database and drops it after the run.

On pushes and pull requests, GitHub Actions also scans the checkout and Git history for secrets, starts the full stack, checks readiness and seeds twice. The [Chromium workflow](.github/scripts/browser-smoke.cjs) exercises role-based navigation, enrollment, visit generation and inline rescheduling. Screenshots are available in the `ctms-browser-screenshots` run artifact.

## Scope and limitations

The demo uses a single-node replica set, in-process rate limiting and application-level audit records. It does not provide database high availability or independently tamper-proof audit storage. Treatment allocation and clinical efficacy analysis are outside the project scope.
