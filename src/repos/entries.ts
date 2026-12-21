import { q, type Query } from "../infra/db";

export type EntryKind = "income" | "expense";
export type EntrySource = "text" | "receipt" | "statement" | "review" | "system";

export type NewEntry = {
  shopId: number;
  branchId: number;
  createdBy: number | null;
  kind: EntryKind;
  amountSantim: number;
  origMinor?: number | null;
  origCurrency?: string;
  fxRate?: number | null;
  fxSource?: string | null;
  category: string;
  counterparty: string | null;
  note: string | null;
  occurredOn: string;
  source: EntrySource;
  confidence: number | null;
  reversesId?: number | null;
  idemKey: string;
};

/** Inserts into the append-only ledger. Returns the new id, or null when the idempotency key was already used. */
export async function insertEntry(e: NewEntry, query: Query = q): Promise<number | null> {
  const rows = await query<{ id: number }>(
    `insert into entries (shop_id, branch_id, created_by, kind, amount_santim, orig_amount_minor, orig_currency, fx_rate, fx_source,
                          category, counterparty, note, occurred_on, source, confidence, reverses_id, idem_key)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     on conflict (idem_key) do nothing returning id`,
    [e.shopId, e.branchId, e.createdBy, e.kind, e.amountSantim, e.origMinor ?? null, e.origCurrency ?? "ETB", e.fxRate ?? null, e.fxSource ?? null,
      e.category, e.counterparty, e.note, e.occurredOn, e.source, e.confidence, e.reversesId ?? null, e.idemKey],
  );
  return rows[0]?.id ?? null;
}

export const idemKeyUsed = async (key: string) => (await q("select 1 from entries where idem_key = $1", [key])).length > 0;

export async function findPosted(shopId: number, id: number) {
  return (await q<any>("select * from entries where id = $1 and shop_id = $2 and reverses_id is null", [id, shopId]))[0] ?? null;
}

/** A manager is scoped to one branch; owners and accountants see the whole shop (branchId null). */
export type Scope = { shopId: number; branchId: number | null };

/** The one place that decides what a person may see: a manager is confined to their own branch, everyone else gets the whole shop. */
export const scopeFor = (p: { shopId: number; role: string; branchId: number | null }): Scope => ({ shopId: p.shopId, branchId: p.role === "manager" ? p.branchId : null });
const IN_SCOPE = "shop_id = $1 and ($2::int is null or branch_id = $2) and occurred_on between $3::date and $4::date";
const bind = (s: Scope, from = "1970-01-01", to = "2999-12-31") => [s.shopId, s.branchId, from, to];

export async function totals(s: Scope, from?: string, to?: string) {
  const [r] = await q<{ income: number; expense: number }>(
    `select coalesce(sum(signed_santim) filter (where kind = 'income'), 0) income,
            coalesce(-sum(signed_santim) filter (where kind = 'expense'), 0) expense
     from ledger where ${IN_SCOPE}`, bind(s, from, to)); // by kind, so reversing an expense lowers expense instead of adding income
  return r!;
}

export const byCategory = (s: Scope, from?: string, to?: string, limit = 12) =>
  q<{ kind: string; category: string; total: number }>(
    `select kind, category, sum(signed_santim) total from ledger where ${IN_SCOPE} group by kind, category order by abs(sum(signed_santim)) desc limit ${limit}`, bind(s, from, to));

export const topSpending = (s: Scope, from: string, to: string, limit = 3) =>
  q<{ category: string; total: number }>(
    `select category, -sum(signed_santim) total from ledger where ${IN_SCOPE} and kind = 'expense' group by 1 having -sum(signed_santim) > 0 order by 2 desc limit ${limit}`, bind(s, from, to));

export const topCounterparties = (s: Scope, from?: string, to?: string) =>
  q<{ name: string; total: number }>(
    `select coalesce(counterparty, '(none)') name, sum(signed_santim) total from ledger where ${IN_SCOPE} group by 1 order by abs(sum(signed_santim)) desc limit 8`, bind(s, from, to));

export const recent = (s: Scope, from?: string, to?: string, limit = 10) =>
  q<any>(`select id, occurred_on date, kind, amount_santim, category, counterparty from ledger where ${IN_SCOPE} order by id desc limit ${limit}`, bind(s, from, to));

export const dailyTotals = (s: Scope, from: string, to: string) =>
  q<{ date: string; income: number; expense: number }>(
    `select occurred_on date, coalesce(sum(signed_santim) filter (where kind = 'income'), 0) income,
            coalesce(-sum(signed_santim) filter (where kind = 'expense'), 0) expense
     from ledger where ${IN_SCOPE} group by 1 order by 1`, bind(s, from, to));

export const list = (s: Scope, search: string, limit = 200) =>
  q<any>(
    `select e.id, e.occurred_on date, b.name branch, e.kind, e.amount_santim, e.orig_currency, e.fx_rate, e.category, e.counterparty,
            e.note, e.source, e.confidence, e.reverses_id, e.created_at
     from entries e join branches b on b.id = e.branch_id
     where e.shop_id = $1 and ($2::int is null or e.branch_id = $2) and ($3::text = '' or e.category ilike $3 or e.counterparty ilike $3)
     order by e.id desc limit ${limit}`, [s.shopId, s.branchId, search ? `%${search}%` : ""]);

export async function balance(shopId: number): Promise<number> {
  return (await q<{ b: number }>("select coalesce(sum(signed_santim), 0) b from ledger where shop_id = $1", [shopId]))[0]!.b;
}

export const dailyNet = (shopId: number, since: string) =>
  q<{ date: string; signed: number }>("select occurred_on date, sum(signed_santim) signed from ledger where shop_id = $1 and occurred_on >= $2::date group by 1", [shopId, since]);

/** An original entry that has not been reversed. Reversals, and the entries they cancel, are left out of history, duplicate checks and matching. */
const LIVE = "reverses_id is null and not exists (select 1 from entries r where r.reverses_id = entries.id)";

/** Earlier amounts for the same counterparty, or the same kind and category when there is no counterparty. */
export async function typicalAmounts(shopId: number, who: { counterparty: string | null; kind: EntryKind; category: string }): Promise<number[]> {
  const rows = who.counterparty
    ? await q<{ a: number }>(`select amount_santim a from entries where shop_id = $1 and lower(counterparty) = lower($2) and ${LIVE} order by id desc limit 20`, [shopId, who.counterparty])
    : await q<{ a: number }>(`select amount_santim a from entries where shop_id = $1 and kind = $2 and lower(category) = lower($3) and ${LIVE} order by id desc limit 20`, [shopId, who.kind, who.category]);
  return rows.map((r) => r.a);
}

export async function countNearDuplicates(shopId: number, d: { kind: EntryKind; amountSantim: number; counterparty: string | null }, window: { from: string; to: string }): Promise<number> {
  const [r] = await q<{ n: number }>(
    `select count(*) n from entries where shop_id = $1 and kind = $2 and amount_santim = $3 and ${LIVE}
       and occurred_on between $4::date and $5::date and lower(coalesce(counterparty, '')) = lower($6)`,
    [shopId, d.kind, d.amountSantim, window.from, window.to, d.counterparty ?? ""]);
  return r!.n;
}

export const between = (shopId: number, from: string, to: string) =>
  q<{ id: number; date: string; amount: number; counterparty: string | null }>(
    "select id, occurred_on date, signed_santim amount, counterparty from ledger where shop_id = $1 and occurred_on between $2::date and $3::date and reverses_id is null and not exists (select 1 from entries r where r.reverses_id = ledger.id)", [shopId, from, to]);

export const knownCounterparties = async (shopId: number) =>
  (await q<{ name: string }>("select distinct counterparty name from entries where shop_id = $1 and counterparty is not null union select distinct counterparty from payables where shop_id = $1", [shopId])).map((r) => r.name);

export const exportRows = (shopId: number) =>
  q<{ id: number; date: string; branch: string; kind: string; amount: number; signed: number; currency: string; category: string; counterparty: string | null; note: string | null; reverses_id: number | null }>(
    `select l.id, l.occurred_on date, b.name branch, l.kind, l.amount_santim amount, l.signed_santim signed, l.orig_currency currency,
            l.category, l.counterparty, l.note, l.reverses_id
     from ledger l join branches b on b.id = l.branch_id where l.shop_id = $1 order by l.id`, [shopId]);
