// One-time Google sign-in for Sheets export. Prints a URL, catches the redirect on localhost:8888,
// and appends GOOGLE_REFRESH_TOKEN to .env. The token is never printed.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { env } from "../src/config/env";

const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_REDIRECT_URI: redirect } = env();
if (!clientId || !clientSecret || !redirect) throw new Error("Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in .env first.");
const u = new URL(redirect);
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
  client_id: clientId, redirect_uri: redirect, response_type: "code",
  scope: "https://www.googleapis.com/auth/drive.file", access_type: "offline", prompt: "consent",
});
console.log("Open this URL, sign in with the test-user Google account, and allow access:\n\n" + url + "\n");

createServer(async (req, res) => {
  const reqUrl = new URL(req.url!, `http://${req.headers.host}`);
  if (reqUrl.pathname !== u.pathname) { res.writeHead(404).end(); return; }
  const code = reqUrl.searchParams.get("code");
  const tok: any = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: code ?? "", client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: "authorization_code" }) })).json();
  if (!tok.refresh_token) { res.end(`No refresh token: ${tok.error_description ?? tok.error}`); console.error("failed:", tok.error); process.exit(1); }
  appendFileSync(".env", `GOOGLE_REFRESH_TOKEN="${tok.refresh_token}"\n`);
  res.end("Connected. You can close this tab.");
  console.log("GOOGLE_REFRESH_TOKEN saved to .env");
  process.exit(0);
}).listen(Number(u.port));
