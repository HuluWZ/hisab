// Docker / self-hosted entry point: the same handlers Netlify runs, behind one Node process.
// It serves the API and the built dashboard, polls Telegram, and fires the scheduled jobs.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { env } from "../config/env";
import { log } from "../core/log";
import { startPolling } from "../bot/poller";
import { handleUpdate } from "../bot/bot";
import { parseUpdate } from "../bot/update";
import { handleApi } from "../http/router";
import { jobs, type JobName } from "../jobs/jobs";
import { SCHEDULES } from "../jobs/schedule";
import { cronMatches } from "./cron";

const WEB_ROOT = join(process.cwd(), "web", "dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };

async function readBody(req: import("node:http").IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function serveStatic(pathname: string): Promise<{ body: Buffer; type: string }> {
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const file = join(WEB_ROOT, safe === "/" ? "index.html" : safe);
  try {
    return { body: await readFile(file), type: TYPES[extname(file)] ?? "application/octet-stream" };
  } catch {
    return { body: await readFile(join(WEB_ROOT, "index.html")), type: "text/html" }; // single-page app fallback
  }
}

function startScheduler() {
  let lastMinute = -1;
  setInterval(() => {
    const now = new Date();
    const minute = Math.floor(now.getTime() / 60_000);
    if (minute === lastMinute) return;
    lastMinute = minute;
    for (const [name, expr] of Object.entries(SCHEDULES)) {
      if (cronMatches(expr, now)) jobs[name as JobName]().then((r) => log.info("job_done", { job: name, result: r }), (e) => log.error("job_failed", e, { job: name }));
    }
  }, 10_000).unref();
}

try {
  env(); // fail at startup, with every problem listed, rather than on the first request
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      const body = ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : new Uint8Array(await readBody(req));
      // The client address comes from the socket, never from a header the caller controls (the login lockout keys on it).
      const headers = { ...(req.headers as Record<string, string>), "x-nf-client-connection-ip": req.socket.remoteAddress ?? "unknown" };
      const r = await handleApi(new Request(url, { method: req.method, headers, body }));
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    if (url.pathname === "/telegram-webhook" && req.method === "POST") {
      if (req.headers["x-telegram-bot-api-secret-token"] !== env().TELEGRAM_WEBHOOK_SECRET) return void res.writeHead(403).end();
      const update = parseUpdate((await readBody(req)).toString());
      if (!update) return void res.writeHead(400).end();
      res.writeHead(202).end();
      return void handleUpdate(update).catch((e) => log.error("webhook_update_failed", e));
    }
    const file = await serveStatic(url.pathname);
    res.writeHead(200, { "content-type": file.type }).end(file.body);
  } catch (e) {
    log.error("request_failed", e);
    res.writeHead(500).end("Internal error");
  }
}).listen(env().PORT, () => log.info("server_listening", { port: env().PORT }));

startScheduler();
if (env().TELEGRAM_MODE === "polling") void startPolling();
