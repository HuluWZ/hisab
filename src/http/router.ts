import { z } from "zod";
import deadlines from "../../config/deadlines.json" with { type: "json" };
import { today } from "../core/clock";
import { sha256 } from "../core/crypto";
import { AuthError, ForbiddenError, NotFoundError, toAppError, TooManyRequestsError, ValidationError } from "../core/errors";
import { log } from "../core/log";
import { nextDue, type Deadline } from "../domain/deadlines";
import { addDays, displayEthiopian } from "../domain/ethcal";
import { quotaLeft } from "../infra/gemini";
import { jobs, type JobName } from "../jobs/jobs";
import * as entries from "../repos/entries";
import * as inventory from "../repos/inventory";
import * as payables from "../repos/payables";
import * as people from "../repos/people";
import * as review from "../repos/review";
import * as ops from "../repos/ops";
import { approve, reject } from "../services/review";
import { agingBuckets, forecastData, stockStatus } from "../services/reports";
import { signSession, verifySession } from "./session";

type Method = "GET" | "POST";
type RouteContext = { user: people.Person; scope: entries.Scope; params: Record<string, string>; query: URLSearchParams; ip: string; body(): Promise<unknown> };
type Route = { method: Method; path: string; roles?: readonly people.Role[]; public?: boolean; handle(c: RouteContext & { user: people.Person }): Promise<unknown> };

const ALL = ["owner", "manager", "accountant"] as const;
const NOT_MANAGER = ["owner", "accountant"] as const;
const OWNER = ["owner"] as const;

const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_MINUTES = 10;

const loginBody = z.object({ code: z.string().trim().min(1) });
const approveBody = z.object({ category: z.string().min(1).optional(), amount: z.number().positive().optional(), counterparty: z.string().min(1).optional() });

const routes: Route[] = [
  {
    method: "POST", path: "/login", public: true,
    async handle(c) {
      const { code } = loginBody.parse(await c.body());
      const locked = () => new TooManyRequestsError(`Too many wrong codes. Try again in ${LOCKOUT_MINUTES} minutes, or send /login to the bot for a new code.`);
      // A locked-out address records nothing, so retrying cannot push its own unlock time forward.
      if ((await people.recentLoginFailures(c.ip, LOCKOUT_MINUTES)) >= MAX_LOGIN_FAILURES) throw locked();
      // Count the attempt before checking the code, so a burst of parallel guesses cannot all slip under the limit.
      await people.recordLoginAttempt(c.ip);
      if ((await people.recentLoginFailures(c.ip, LOCKOUT_MINUTES)) > MAX_LOGIN_FAILURES) throw locked();
      const userId = await people.redeemLoginCode(sha256(code));
      if (!userId) {
        await people.pruneLoginFailures(LOCKOUT_MINUTES * 6);
        throw new AuthError("That code is wrong or expired. Send /login to the bot for a new one.");
      }
      await people.forgetLoginAttempt(c.ip);
      return { token: signSession(userId) };
    },
  },
  {
    method: "GET", path: "/me", roles: ALL,
    async handle({ user }) {
      const [shop, branches] = await Promise.all([people.shopName(user.shopId), people.listBranches(user.shopId)]);
      const t = today();
      return { user: { id: user.id, name: user.name, role: user.role, branch_id: user.branchId }, shop, branches, today: t, todayEthiopian: displayEthiopian(t), quota: user.role === "manager" ? [] : await quotaLeft() };
    },
  },
  { method: "GET", path: "/entries", roles: ALL, handle: ({ scope, query }) => entries.list(scope, query.get("q") ?? "") },
  { method: "GET", path: "/review", roles: ALL, handle: ({ scope }) => review.list(scope.shopId, scope.branchId) },
  {
    method: "POST", path: "/review/:id/approve", roles: OWNER,
    async handle({ user, params, body }) {
      const edits = approveBody.parse(await body().catch(() => ({})) ?? {});
      return { message: await approve(user.shopId, Number(params.id), user.id, edits) };
    },
  },
  { method: "POST", path: "/review/:id/reject", roles: OWNER, handle: async ({ user, params }) => ({ message: await reject(user.shopId, Number(params.id), user.id) }) },
  {
    method: "GET", path: "/summary", roles: ALL,
    async handle({ scope }) {
      const t = today();
      const [daily, cats] = await Promise.all([entries.dailyTotals(scope, addDays(t, -13), t), entries.topSpending(scope, addDays(t, -30), t, 6)]);
      return { daily, cats };
    },
  },
  {
    method: "GET", path: "/deadlines", roles: ALL,
    async handle({ user }) {
      const t = today();
      const items = deadlines.deadlines.map((d) => {
        const due = nextDue(d as Deadline, t);
        return { id: d.id, label: d.label, rule: d.rule, due, dueEthiopian: displayEthiopian(due), verified: d.verified };
      });
      return { items, mine: await ops.customReminders(user.shopId, t) };
    },
  },
  { method: "GET", path: "/rules", roles: ALL, handle: ({ user }) => review.listRules(user.shopId) },
  { method: "POST", path: "/rules/:id/toggle", roles: OWNER, handle: async ({ user, params }) => { await review.toggleRule(user.shopId, Number(params.id)); return { ok: true }; } },
  { method: "GET", path: "/traces", roles: NOT_MANAGER, handle: ({ user }) => ops.listTraces(user.shopId) },
  {
    method: "GET", path: "/stock", roles: ALL,
    async handle({ scope }) {
      const t = today();
      const items = await inventory.listItems(scope.shopId);
      return Promise.all(items.map(async (i) => {
        const s = await stockStatus(i, scope.branchId, t);
        return { ...s, on_hand: s.onHand, days_left: s.daysLeft };
      }));
    },
  },
  {
    method: "GET", path: "/payables", roles: NOT_MANAGER,
    async handle({ user }) {
      const [rows, buckets] = await Promise.all([payables.listOpen(user.shopId), agingBuckets(user.shopId, today())]);
      return { rows, ...buckets };
    },
  },
  { method: "GET", path: "/forecast", roles: NOT_MANAGER, handle: ({ user }) => forecastData(user.shopId, today()) },
  {
    method: "GET", path: "/statement", roles: NOT_MANAGER,
    async handle({ user }) {
      const statement = await ops.latestStatement(user.shopId);
      return { statement, lines: statement ? await ops.statementLines(statement.id) : [] };
    },
  },
  {
    method: "POST", path: "/jobs/:name", roles: OWNER,
    async handle({ params }) {
      if (!Object.hasOwn(jobs, params.name!)) throw new NotFoundError("Job");
      const job = jobs[params.name as JobName];
      return { result: await job() };
    },
  },
];

const compiled = routes.map((r) => ({ route: r, pattern: new RegExp(`^${r.path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`) }));

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function authenticate(req: Request): Promise<people.Person> {
  const userId = verifySession(req.headers.get("authorization")?.replace(/^Bearer /, ""));
  const user = userId ? await people.findPersonById(userId) : null;
  if (!user) throw new AuthError("unauthorized");
  return user;
}

/** Framework-free handler: Netlify and the Docker server both call this with a standard Request. */
export async function handleApi(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "") || "/";
  try {
    const match = compiled.find((c) => c.route.method === req.method && c.pattern.test(path));
    if (!match) throw new NotFoundError("Route");
    const { route, pattern } = match;
    const params = pattern.exec(path)!.groups ?? {};

    const user = route.public ? ({} as people.Person) : await authenticate(req);
    if (route.roles && !route.roles.includes(user.role)) throw new ForbiddenError("do this");
    const scope: entries.Scope = { shopId: user.shopId, branchId: user.role === "manager" ? user.branchId : null }; // a manager only ever sees their own branch
    const ip = req.headers.get("x-nf-client-connection-ip") ?? "unknown"; // set by Netlify, or by the Docker server from the socket; x-forwarded-for is client-controlled, so it is ignored
    const body = async () => {
      try { return await req.json(); } catch { throw new ValidationError("Body must be JSON."); }
    };
    return json(await route.handle({ user, scope, params, query: url.searchParams, ip, body }));
  } catch (e) {
    const err = toAppError(e);
    if (!err.expected) log.error("api_failed", err, { path });
    return json({ error: err.expected ? err.message : "Internal error." }, err.status);
  }
}
