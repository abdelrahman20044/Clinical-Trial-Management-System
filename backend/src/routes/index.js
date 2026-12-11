const { Router } = require("express");
const { z } = require("zod");
const {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} = require("@asteasolutions/zod-to-openapi");
const { rateLimit } = require("express-rate-limit");
extendZodWithOpenApi(z);
const s = require("../validation/schemas");
const { roles } = require("../config");
const { auth, publicUser } = require("../services/auth");
const study = require("../services/studies");
const people = require("../services/participants");
const visits = require("../services/visits");
const { saveUser } = require("../services/users");
const { analytics } = require("../services/analytics");
const read = require("../controllers/operations");

function routes(config) {
  const router = Router();
  const registry = new OpenAPIRegistry();
  const json = (schema) => ({ "application/json": { schema } });
  const authResponse = z.object({
    accessToken: z.string(),
    user: z.object({
      _id: s.id,
      name: z.string(),
      email: z.email(),
      role: z.enum(roles),
      active: z.boolean(),
    }),
  });
  const participantResponse = z
    .object({
      _id: s.id,
      study: s.id,
      site: s.id,
      code: z.string(),
      status: z.string(),
      screeningProtocol: s.id,
      protocol: s.id.optional(),
      consentDate: z.iso.datetime().nullable().optional(),
      enrolledAt: z.iso.datetime().optional(),
    })
    .passthrough();
  const metricCount = z.number().int().nonnegative();
  const analyticsResponse = z.object({
    target: metricCount,
    targetBasis: z.string(),
    enrolled: metricCount,
    activeSites: metricCount,
    openDeviations: metricCount,
    visits: z.object({
      completed: metricCount,
      overdue: metricCount,
      upcoming: metricCount,
    }),
    trend: z.array(
      z.object({
        month: z.string(),
        count: metricCount,
        cumulative: metricCount,
      }),
    ),
    sites: z.array(
      z.object({
        _id: s.id,
        name: z.string(),
        count: metricCount,
        target: metricCount,
      }),
    ),
    statuses: z.array(z.object({ _id: z.string(), count: metricCount })),
  });
  registry.registerPath({
    method: "get",
    path: "/health",
    summary: "Check API and writable replica-set primary",
    responses: {
      200: {
        description: "Ready",
        content: json(z.object({ status: z.literal("ready") })),
      },
      503: { description: "MongoDB is unavailable or has no writable primary" },
    },
  });
  const security = registry.registerComponent("securitySchemes", "bearerAuth", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
  });
  const refreshCookie = registry.registerComponent(
    "securitySchemes",
    "refreshCookie",
    { type: "apiKey", in: "cookie", name: "ctms_refresh" },
  );
  const { login, logout, refresh, authenticate, csrf } = auth(config);
  const authLimit = (limit) =>
    rateLimit({
      windowMs: 15 * 60000,
      limit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Too many authentication requests. Try again later." },
      skip: () => config.environment === "test",
    });
  const loginLimit = authLimit(30);
  const refreshLimit = authLimit(120);
  const validate =
    ({ body, query, params }) =>
    (req, res, next) => {
      req.input = body?.parse(req.body ?? {});
      req.filters = query?.parse(req.query);
      req.resourceParams = params?.parse(req.params);
      next();
    };
  function add(method, path, summary, options, handler) {
    const {
      body,
      query,
      authRoute,
      created,
      noContent,
      responseSchema = z.unknown(),
    } = options;
    const params = Object.fromEntries(
      [...path.matchAll(/:(\w+)/g)].map(([, name]) => [name, s.id]),
    );
    const pathSchema = Object.keys(params).length
      ? z.object(params)
      : undefined;
    const responseStatus = noContent ? 204 : created ? 201 : 200;
    registry.registerPath({
      method,
      path: path.replace(/:(\w+)/g, "{$1}"),
      summary,
      tags: [path.split("/")[1]],
      security: authRoute
        ? path === "/auth/login"
          ? []
          : [
              { [refreshCookie.name]: [] },
              ...(path === "/auth/logout" ? [{ [security.name]: [] }] : []),
            ]
        : [{ [security.name]: [] }],
      request: {
        params: pathSchema,
        query,
        headers: authRoute
          ? z.object({ "X-CTMS-Request": z.literal("1") })
          : undefined,
        ...(body && {
          body: {
            required: body !== s.empty,
            content: { "application/json": { schema: body } },
          },
        }),
      },
      responses: {
        [responseStatus]: {
          description: noContent ? "No content" : "Successful response",
          ...(!noContent && { content: json(responseSchema) }),
        },
        400: { description: "Invalid input" },
        401: { description: "Authentication required" },
        403: { description: "Action forbidden" },
        404: { description: "Resource unavailable" },
        409: { description: "Business rule conflict" },
        429: { description: "Rate limited" },
      },
    });
    const authMiddleware = [csrf];
    if (path === "/auth/login") authMiddleware.push(loginLimit);
    if (path === "/auth/refresh") authMiddleware.push(refreshLimit);
    router[method](
      path,
      ...(authRoute ? authMiddleware : [authenticate]),
      validate({ body, query, params: pathSchema }),
      authRoute
        ? handler
        : async (req, res) => {
            const result = await handler(
              req.user,
              req.resourceParams,
              req.input,
              req.filters,
            );
            res
              .set("Cache-Control", "no-store")
              .status(responseStatus)
              .json(result);
          },
    );
  }
  add(
    "post",
    "/auth/login",
    "Authenticate and issue a refresh cookie",
    { body: s.login, authRoute: true, responseSchema: authResponse },
    login,
  );
  add(
    "post",
    "/auth/refresh",
    "Rotate the refresh token",
    { body: s.empty, authRoute: true, responseSchema: authResponse },
    refresh,
  );
  add(
    "post",
    "/auth/logout",
    "Revoke the session and clear the refresh cookie",
    { body: s.empty, authRoute: true, noContent: true },
    logout,
  );
  add("get", "/me", "Read current user", {}, publicUser);
  add(
    "get",
    "/studies",
    "List accessible studies",
    { query: s.list },
    (u, p, b, q) => read.studies(u, q),
  );
  add(
    "post",
    "/studies",
    "Create study",
    { body: s.study, created: true },
    (u, p, b) => study.createStudy(u, b),
  );
  add("get", "/studies/:id", "Read study, sites and protocols", {}, (u, p) =>
    read.studyDetail(u, p.id),
  );
  add("put", "/studies/:id", "Edit study", { body: s.study }, (u, p, b) =>
    study.editStudy(u, p.id, b),
  );
  add(
    "patch",
    "/studies/:id/status",
    "Transition study status",
    { body: s.studyStatus },
    (u, p, b) => study.statusStudy(u, p.id, b),
  );
  add(
    "post",
    "/studies/:id/assignments",
    "Add staff assignment",
    { body: s.assignment, created: true },
    (u, p, b) => study.assign(u, p.id, b),
  );
  add(
    "delete",
    "/studies/:id/assignments",
    "Remove staff assignment",
    { body: s.assignment },
    (u, p, b) => study.assign(u, p.id, b, true),
  );
  add(
    "post",
    "/studies/:id/protocols",
    "Create draft protocol",
    { body: s.protocol, created: true },
    (u, p, b) => study.saveProtocol(u, p.id, null, b),
  );
  add(
    "put",
    "/studies/:id/protocols/:protocol",
    "Edit draft protocol",
    { body: s.protocol },
    (u, p, b) => study.saveProtocol(u, p.id, p.protocol, b),
  );
  add(
    "post",
    "/studies/:id/protocols/:protocol/publish",
    "Publish immutable protocol",
    { body: s.empty },
    (u, p) => study.publish(u, p.id, p.protocol),
  );
  add(
    "get",
    "/sites",
    "List accessible research sites",
    { query: s.list },
    (u, p, b, q) => read.sites(u, q),
  );
  add(
    "get",
    "/sites/catalog",
    "List sites available for study setup",
    { query: s.list },
    (u, p, b, q) => read.catalog(u, q),
  );
  add(
    "post",
    "/sites",
    "Create research site",
    { body: s.site, created: true },
    (u, p, b) => study.saveSite(u, null, b),
  );
  add("get", "/sites/:id", "Read research site", {}, (u, p) =>
    read.getSite(u, p.id),
  );
  add("put", "/sites/:id", "Edit research site", { body: s.site }, (u, p, b) =>
    study.saveSite(u, p.id, b),
  );
  add(
    "get",
    "/study-sites",
    "List accessible study-site links",
    { query: s.scope },
    (u, p, b, q) => read.lookup(u, q),
  );
  add(
    "post",
    "/studies/:id/sites",
    "Link a site to a study",
    { body: s.siteLink, created: true },
    (u, p, b) => study.addSite(u, p.id, b),
  );
  add(
    "put",
    "/studies/:id/sites/:site",
    "Set study site status or target",
    { body: s.siteLinkUpdate },
    (u, p, b) => study.editStudySite(u, p.id, p.site, b),
  );
  add(
    "get",
    "/participants",
    "List participants",
    { query: s.list },
    (u, p, b, q) => read.participants(u, q),
  );
  add(
    "post",
    "/participants",
    "Register a pseudonymous participant",
    { body: s.participant, created: true, responseSchema: participantResponse },
    (u, p, b) => people.register(u, b),
  );
  add(
    "get",
    "/participants/:id",
    "Read participant, protocol and status history",
    {},
    (u, p) => people.detail(u, p.id),
  );
  add(
    "post",
    "/participants/:id/actions",
    "Perform participant lifecycle action",
    { body: s.participantAction, responseSchema: participantResponse },
    (u, p, b) => people.participantAction(u, p.id, b),
  );
  add(
    "get",
    "/participants/:id/visits",
    "List participant visits",
    { query: s.list },
    (u, p, b, q) => read.visits(u, q, p.id),
  );
  add("get", "/visits", "List visits", { query: s.list }, (u, p, b, q) =>
    read.visits(u, q),
  );
  add(
    "post",
    "/visits/:id/actions",
    "Perform visit action",
    { body: s.visitAction },
    (u, p, b) => visits.visitAction(u, p.id, b),
  );
  add(
    "get",
    "/deviations",
    "List deviations",
    { query: s.list },
    (u, p, b, q) => read.deviations(u, q),
  );
  add(
    "post",
    "/deviations",
    "Report operational deviation",
    { body: s.deviation, created: true },
    (u, p, b) => visits.reportDeviation(u, b),
  );
  add(
    "patch",
    "/deviations/:id",
    "Review or resolve deviation",
    { body: s.deviationAction },
    (u, p, b) => visits.reviewDeviation(u, p.id, b),
  );
  add(
    "get",
    "/audit",
    "List authorized audit events",
    { query: s.auditList },
    (u, p, b, q) => read.audit(u, q),
  );
  add(
    "get",
    "/analytics",
    "Read operational metrics and monthly enrollment",
    { query: s.scope, responseSchema: analyticsResponse },
    (u, p, b, q) => analytics(u, q),
  );
  add("get", "/users", "List users", { query: s.list }, (u, p, b, q) =>
    read.users(u, q),
  );
  add(
    "get",
    "/staff",
    "List active assignment candidates",
    { query: s.list },
    (u, p, b, q) => read.users(u, q, true),
  );
  add(
    "post",
    "/users",
    "Create user",
    { body: s.user, created: true },
    (u, p, b) => saveUser(u, null, b),
  );
  add(
    "put",
    "/users/:id",
    "Edit user role and activation",
    { body: s.userUpdate },
    (u, p, b) => saveUser(u, p.id, b),
  );
  const document = new OpenApiGeneratorV31(
    registry.definitions,
  ).generateDocument({
    openapi: "3.1.0",
    info: { title: "Clinical Trial Management System", version: "1.0.0" },
    servers: [{ url: "/api" }],
  });
  router.get("/openapi.json", (req, res) => res.json(document));
  return router;
}
module.exports = { routes };
