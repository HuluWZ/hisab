import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

// Stateless session token: base64url(payload).hmac. Dashboard login is a one-time code sent by the bot, so there are no passwords.
const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (data: string) => createHmac("sha256", env().SESSION_SECRET).update(data).digest("base64url");

export function signSession(userId: number, ttlHours = 12): string {
  const payload = b64(JSON.stringify({ uid: userId, exp: Date.now() + ttlHours * 3600_000 }));
  return `${payload}.${mac(payload)}`;
}

export function verifySession(token: string | null | undefined): number | null {
  const [payload, sig] = (token ?? "").split(".");
  if (!payload || !sig) return null;
  const good = Buffer.from(mac(payload));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
  return exp > Date.now() ? uid : null;
}
