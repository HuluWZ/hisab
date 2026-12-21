import { q, tx } from "../infra/db";

export type Role = "owner" | "manager" | "accountant";
export type Person = { id: number; shopId: number; name: string; role: Role; branchId: number | null };
export type Branch = { id: number; name: string };

const toPerson = (r: any): Person => ({ id: r.id, shopId: r.shop_id, name: r.name, role: r.role, branchId: r.branch_id });

export const findPerson = async (telegramId: number) =>
  (await q("select id, shop_id, name, role, branch_id from users where telegram_id = $1", [telegramId])).map(toPerson)[0] ?? null;

export const findPersonById = async (id: number) =>
  (await q("select id, shop_id, name, role, branch_id from users where id = $1", [id])).map(toPerson)[0] ?? null;

export const listBranches = (shopId: number) => q<Branch>("select id, name from branches where shop_id = $1 order by id", [shopId]);

export const shopName = async (shopId: number) => (await q<{ name: string }>("select name from shops where id = $1", [shopId]))[0]!.name;

export async function createShopWithOwner(telegramId: number, displayName: string) {
  await tx(async (query) => {
    const shop = (await query<{ id: number }>("insert into shops (name) values ($1) returning id", [`${displayName}'s shop`]))[0]!;
    await query("insert into branches (shop_id, name) values ($1, 'Main')", [shop.id]);
    await query("insert into users (shop_id, telegram_id, name, role, branch_id) values ($1,$2,$3,'owner',null)", [shop.id, telegramId, displayName]);
  });
}

export const addBranch = (shopId: number, name: string) => q("insert into branches (shop_id, name) values ($1,$2) on conflict do nothing", [shopId, name]);

export const addPerson = (shopId: number, telegramId: number, role: Role, branchId: number | null) =>
  q("insert into users (shop_id, telegram_id, name, role, branch_id) values ($1,$2,$3,$4,$5) on conflict (telegram_id) do nothing returning id", [shopId, telegramId, `User ${telegramId}`, role, branchId]);

export const ownerTelegramIds = async (shopId: number) =>
  (await q<{ telegram_id: number }>("select telegram_id from users where shop_id = $1 and role = 'owner'", [shopId])).map((r) => r.telegram_id);

/** Real shops only: evaluation runs create throwaway `eval-*` shops that must never get alerts. */
export const realShopIds = async () => (await q<{ id: number }>("select id from shops where name not like 'eval-%' order by id")).map((r) => r.id);

export async function issueLoginCode(userId: number, codeHash: string) {
  await q("delete from login_codes where user_id = $1", [userId]);
  await q("insert into login_codes (user_id, code_hash, expires_at) values ($1,$2, now() + interval '10 minutes')", [userId, codeHash]);
}

/** One-time: the code is deleted as it is redeemed. */
export const redeemLoginCode = async (codeHash: string) =>
  (await q<{ user_id: number }>("delete from login_codes where code_hash = $1 and expires_at > now() returning user_id", [codeHash]))[0]?.user_id ?? null;

export const shopSheet = async (shopId: number) => (await q<{ name: string; sheet_id: string | null }>("select name, sheet_id from shops where id = $1", [shopId]))[0]!;
export const saveSheetId = (shopId: number, sheetId: string) => q("update shops set sheet_id = $2 where id = $1", [shopId, sheetId]);

export const recentLoginFailures = async (ip: string, windowMinutes: number) =>
  (await q<{ n: number }>("select count(*) n from login_failures where ip = $1 and at > now() - make_interval(mins => $2)", [ip, windowMinutes]))[0]!.n;

export const recordLoginAttempt = (ip: string) => q("insert into login_failures (ip) values ($1)", [ip]);

/** A successful sign-in is not a failure: drop the attempt that was counted before the code was checked. */
export const forgetLoginAttempt = (ip: string) =>
  q("delete from login_failures where ctid = (select ctid from login_failures where ip = $1 order by at desc limit 1)", [ip]);

/** Old rows are dead weight once they fall outside the lockout window. */
export const pruneLoginFailures = (olderThanMinutes: number) => q("delete from login_failures where at < now() - make_interval(mins => $1)", [olderThanMinutes]);
