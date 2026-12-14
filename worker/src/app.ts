/**
 * The API application. Port of backend/app/main.py.
 *
 * Request flow: settings/db injection -> CORS -> service-key gate -> routers.
 * Unmatched non-API paths fall through to the static SPA (ASSETS binding).
 */
import { Hono } from "hono";
import type { AppEnv } from "./env";
import { getSettings } from "./env";
import { getDb } from "./db/client";
import { HTTPError } from "./lib/errors";
import { cors, requestOrigin, withCors } from "./lib/cors";
import { serviceKeyGate } from "./auth/serviceAuth";
import { authOf, crossSiteGuard, orgPluginGuard } from "./auth/security";
import { shareOriginGuard } from "./lib/shareOrigin";
import { requestHost } from "./lib/request";

import { router as health } from "./routes/health";
import { router as redirect } from "./routes/redirect";
import { router as shortLinks } from "./routes/shortLinks";
import { router as filesServe } from "./routes/filesServe";
import { router as pageState } from "./routes/pageState";
import { router as auth } from "./routes/auth";
import { router as utm } from "./routes/utm";
import { router as journeys } from "./routes/journeys";
import { router as assetAnalytics } from "./routes/assetAnalytics";
import { router as projects } from "./routes/projects";
import { router as domains } from "./routes/domains";
import { router as files } from "./routes/files";
import { router as deliveries } from "./routes/deliveries";
import { router as qr } from "./routes/qr";
import { router as webhooks } from "./routes/webhooks";
import { router as org } from "./routes/org";
import { router as orgReporting } from "./routes/orgReporting";
import { router as content } from "./routes/content";
import { router as champvault } from "./routes/champvault";
import { router as rooms } from "./routes/rooms";
import { router as apiKeys } from "./routes/apiKeys";
import { router as internalProvisioning } from "./routes/internalProvisioning";
import { router as pages } from "./routes/pages";
import { router as system } from "./routes/system";
import { router as assistant } from "./routes/assistant";
import { router as orgInvites } from "./routes/orgInvites";
import { router as admin } from "./routes/admin";
import { router as config } from "./routes/config";
import { router as intranet } from "./intranet/routes";
import { intranetGate } from "./intranet/gate";
import { reportError, scrubPath } from "./lib/observability";
import { router as alerts } from "./routes/alerts";

export const app = new Hono<AppEnv>({ strict: false });

app.use("*", async (c, next) => {
  c.set("settings", getSettings(c.env));
  c.set("db", getDb(c.env.DB));
  await next();
});
app.use("*", cors);
app.use("*", intranetGate);
app.use("*", shareOriginGuard);
app.use("*", serviceKeyGate);

app.onError((err, c) => {
  let res: Response;
  if (err instanceof HTTPError) {
    res = c.json({ detail: err.detail }, err.status as 400);
    for (const [k, v] of Object.entries(err.headers)) res.headers.set(k, v);
  } else {
    const path = new URL(c.req.url).pathname;
    reportError(`Unhandled exception on ${c.req.method} ${scrubPath(path)}`, err, { component: "http", method: c.req.method, path });
    res = c.json({ detail: "Internal server error" }, 500);
  }
  return withCors(res, requestOrigin(c.var.settings ?? getSettings(c.env), c.req.header("origin"), c.req.url));
});

/** First path segments the SPA routes in frontend/src/App.tsx answer. Keep in step with that file. */
const SPA_FIRST_SEGMENTS = new Set([
  "", "sign-in", "sign-up", "forgot-password", "reset-password", "welcome", "presets", "analytics", "performance",
  "links", "projects", "campaigns", "files", "received", "pages", "vault", "library", "team", "settings", "admin", "accept-invitation",
  "index.html",
]);

app.notFound(async (c) => {
  const path = new URL(c.req.url).pathname;
  const isApi = path === "/api" || path.startsWith("/api/") || path === "/health";
  if (!isApi && !c.var.sharePlane && c.env.ASSETS && (c.req.method === "GET" || c.req.method === "HEAD")) {
    const res = await c.env.ASSETS.fetch(c.req.raw);
    // The SPA answers every path with index.html. For a path no screen of the app owns (a typo,
    // a deleted page's slug) send the same page with a real 404, so search engines drop it.
    if (res.status === 200 && !SPA_FIRST_SEGMENTS.has(path.split("/")[1] ?? "") && (res.headers.get("content-type") ?? "").includes("text/html")) {
      return new Response(res.body, { status: 404, headers: res.headers });
    }
    return res;
  }
  return c.json({ detail: "Not Found" }, 404);
});

// Browsers ask every host for /favicon.ico, including the share plane and Worker-rendered gate pages.
app.get("/favicon.ico", (c) => {
  const host = requestHost(c);
  const icon = host === "lakeb2b.com" || host.endsWith(".lakeb2b.com") ? "/lakeb2b-favicon.ico" : "/favicon.ico";
  return c.env.ASSETS ? c.env.ASSETS.fetch(new URL(icon, c.req.url)) : c.notFound();
});

const v1 = "/api/v1";
// Better Auth: sign-in/up, sessions, OAuth callbacks, org management. Before every router and the SPA fallback.
app.use("/api/auth/organization/*", orgPluginGuard);
app.on(["GET", "POST"], "/api/auth/*", (c) => authOf(c).handler(c.req.raw));
app.use(`${v1}/*`, crossSiteGuard);
app.route("/", health);
app.route("/", redirect);
app.route("/", shortLinks);
app.route("/", filesServe);
app.route("/api/pages", pageState);
app.route(`${v1}/auth`, auth);
app.route(`${v1}/utm`, utm);
app.route(`${v1}/analytics`, journeys);
app.route(`${v1}/analytics`, assetAnalytics);
app.route(`${v1}/projects`, projects);
app.route(`${v1}/domains`, domains);
app.route(`${v1}/files`, deliveries);
app.route(`${v1}/files`, files);
app.route(v1, qr);
app.route(`${v1}/webhooks`, webhooks);
app.route(`${v1}/org`, org);
app.route(`${v1}/org`, orgReporting);
app.route(`${v1}/org`, orgInvites);
app.route(`${v1}/admin`, admin);
app.route(`${v1}/config`, config);
app.route(`${v1}/content`, content);
app.route(`${v1}/champvault`, champvault);
app.route(`${v1}/rooms`, rooms);
app.route(`${v1}/api-keys`, apiKeys);
app.route(`${v1}/internal/provisioning`, internalProvisioning);
app.route(`${v1}/pages`, pages);
app.route(`${v1}/system`, system);
app.route(`${v1}/assistant`, assistant);
app.route(`${v1}/intranet`, intranet);
app.route(`${v1}/alerts`, alerts);
