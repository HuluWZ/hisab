import { useCallback, useEffect, useState } from "react";
import { formatBirr } from "../../src/domain/money.ts";
import { ETH_MONTHS_AM, formatEthiopian, formatGregorian } from "../../src/domain/ethcal.ts";

const money = (s: unknown) => formatBirr(Number(s));
const token = () => localStorage.getItem("hisab_token") ?? "";

async function api(path: string, body?: unknown): Promise<any> {
  const r = await fetch("/api" + path, { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401 && path !== "/login" && token()) { localStorage.removeItem("hisab_token"); location.reload(); } // stale token: back to the login page, once
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? r.statusText);
  return data;
}

// Polls so a bot entry shows up within a few seconds (Netlify functions cannot hold a live socket open).
function useApi(path: string, everyMs = 5000) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => api(path).then(setData).catch((e) => setErr(e.message)), [path]);
  useEffect(() => { load(); const t = setInterval(load, everyMs); return () => clearInterval(t); }, [load, everyMs]);
  return { data, err, reload: load };
}

function Login() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="login card">
      <h2>Hisab dashboard</h2>
      <p className="mute">Send <b>/login</b> to the <a href="https://t.me/HisabBookkeeperBot" target="_blank" rel="noreferrer">Hisab bot</a> in Telegram and type the 6-digit code here. No password needed.</p>
      <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" inputMode="numeric" />{" "}
      <button className="act primary" onClick={() => api("/login", { code }).then((r) => { localStorage.setItem("hisab_token", r.token); location.reload(); }).catch((e) => setErr(e.message))}>Sign in</button>
      {err && <p className="out">{err}</p>}
    </div>
  );
}

const Empty = ({ what }: { what: string }) => <p className="mute">No {what} yet.</p>;

function Ledger() {
  const [q, setQ] = useState("");
  const { data } = useApi(`/entries?q=${encodeURIComponent(q)}`);
  return (
    <div className="card">
      <h2>Ledger <span className="mute">(append-only; a correction is a reversing entry)</span></h2>
      <input placeholder="Filter by category or name" value={q} onChange={(e) => setQ(e.target.value)} />
      {!data?.length ? <Empty what="entries" /> : (
        <table>
          <thead><tr><th>#</th><th>Date</th><th>Branch</th><th>Category</th><th>Counterparty</th><th className="num">Amount</th><th>Source</th></tr></thead>
          <tbody>{data.map((e: any) => (
            <tr key={e.id}>
              <td>{e.id}</td><td>{e.date}</td><td>{e.branch}</td><td>{e.category}</td>
              <td>{e.counterparty}{e.reverses_id && <span className="pill warn"> reverses #{e.reverses_id}</span>}</td>
              <td className={`num ${e.kind === "income" ? "in" : "out"}`}>{e.kind === "expense" ? "-" : ""}{money(e.amount_santim)}{e.orig_currency !== "ETB" && <div className="mute">{e.orig_currency} @ {Number(e.fx_rate).toFixed(2)}</div>}</td>
              <td><span className="pill">{e.source}</span></td>
            </tr>))}</tbody>
        </table>
      )}
    </div>
  );
}

function Review({ me }: { me: any }) {
  const { data, reload } = useApi("/review");
  const [cat, setCat] = useState<Record<number, string>>({});
  const act = (id: number, what: "approve" | "reject") => api(`/review/${id}/${what}`, what === "approve" ? { category: cat[id] || undefined } : {}).then(reload);
  const owner = me.user.role === "owner";
  return (
    <div className="card">
      <h2>Review queue <span className="mute">(the AI never changes the books silently)</span></h2>
      {!data?.length ? <Empty what="items" /> : (
        <table>
          <thead><tr><th>#</th><th>Proposed entry</th><th>Why held</th><th>Conf.</th><th>Status</th>{owner && <th>Decision</th>}</tr></thead>
          <tbody>{data.map((r: any) => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{r.payload.kind} {money(r.payload.santim)} · {r.payload.counterparty ?? "no name"} · {r.payload.category} · {r.payload.date}</td>
              <td>{r.reason}</td><td>{r.confidence}</td>
              <td><span className={`pill ${r.status === "pending" ? "warn" : r.status === "approved" ? "ok" : "bad"}`}>{r.status}</span></td>
              {owner && <td>{r.status === "pending" && <>
                <input size={10} placeholder="fix category" value={cat[r.id] ?? ""} onChange={(e) => setCat({ ...cat, [r.id]: e.target.value })} />{" "}
                <button className="act primary" onClick={() => act(r.id, "approve")}>Approve</button>{" "}
                <button className="act" onClick={() => act(r.id, "reject")}>Reject</button></>}</td>}
            </tr>))}</tbody>
        </table>
      )}
      {owner && <p className="mute">Fixing the category and approving teaches Hisab: that counterparty is filed the same way next time.</p>}
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; a: number; b?: number }[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b ?? 0]));
  const w = 28;
  return (
    <svg width="100%" viewBox={`0 0 ${rows.length * w} 120`} role="img" aria-label="bar chart">
      {rows.map((r, i) => (
        <g key={i} transform={`translate(${i * w},0)`}>
          <rect x={3} width={10} y={100 - (r.a / max) * 90} height={(r.a / max) * 90} fill="#1f6f5b" />
          {r.b !== undefined && <rect x={14} width={10} y={100 - (r.b / max) * 90} height={(r.b / max) * 90} fill="#a32929" />}
          <text x={14} y={114} fontSize={7} textAnchor="middle" fill="#6b665c">{r.label}</text>
        </g>))}
    </svg>
  );
}

function Summary() {
  const { data } = useApi("/summary");
  if (!data) return null;
  const inc = data.daily.reduce((s: number, d: any) => s + Number(d.income), 0), exp = data.daily.reduce((s: number, d: any) => s + Number(d.expense), 0);
  return (
    <div className="grid">
      <div className="card"><h2>Last 14 days</h2><p><span className="in">Income {money(inc)}</span> · <span className="out">Expenses {money(exp)}</span> · Net {money(inc - exp)}</p>
        <Bars rows={data.daily.map((d: any) => ({ label: d.date.slice(8), a: Number(d.income), b: Number(d.expense) }))} /><p className="mute">Green income, red expenses, by day.</p></div>
      <div className="card"><h2>Spending by category (30 days)</h2>
        {data.cats.length ? <table><tbody>{data.cats.map((c: any) => <tr key={c.category}><td>{c.category}</td><td className="num">{money(c.total)}</td></tr>)}</tbody></table> : <Empty what="spending" />}</div>
    </div>
  );
}

function Stock() {
  const { data } = useApi("/stock");
  return (
    <div className="card"><h2>Stock <span className="mute">(from messages and receipts, not scans; check "last counted")</span></h2>
      {!data?.length ? <Empty what="stock" /> : (
        <table><thead><tr><th>Title</th><th className="num">On hand</th><th className="num">Days left</th><th>Lead time</th><th>Last counted</th><th /></tr></thead>
          <tbody>{data.map((s: any) => (
            <tr key={s.id}><td>{s.title}</td><td className="num">{s.on_hand}</td><td className="num">{s.days_left ?? "–"}</td><td>{s.lead_days} d</td><td>{s.last_counted ?? "never"}</td>
              <td>{(s.reorder || (s.days_left !== null && s.days_left < s.lead_days)) && <span className="pill warn">reorder</span>}</td></tr>))}</tbody></table>)}
    </div>
  );
}

function Payables() {
  const { data } = useApi("/payables");
  if (!data) return null;
  const B = ({ t, b }: { t: string; b: any }) => <div className="card"><h2>{t}</h2><table><tbody>
    <tr><td>Not yet due</td><td className="num">{money(b.current)}</td></tr><tr><td>1–30 days late</td><td className="num">{money(b.d1_30)}</td></tr>
    <tr><td>31–60 days late</td><td className="num">{money(b.d31_60)}</td></tr><tr><td>60+ days late</td><td className="num out">{money(b.d60_plus)}</td></tr></tbody></table></div>;
  return (
    <>
      <div className="grid"><B t="You owe (aging)" b={data.owe} /><B t="Owed to you (aging)" b={data.owed} /></div>
      <div className="card"><h2>Open items</h2>{!data.rows.length ? <Empty what="payables" /> : <table><thead><tr><th>Who</th><th>Type</th><th>Due</th><th className="num">Open</th></tr></thead>
        <tbody>{data.rows.map((r: any) => <tr key={r.id}><td>{r.counterparty}</td><td>{r.direction}</td><td>{r.due_on}</td><td className="num">{money(Number(r.amount_santim) - Number(r.settled_santim))}</td></tr>)}</tbody></table>}</div>
    </>
  );
}

function Forecast() {
  const { data } = useApi("/forecast", 20000);
  if (!data) return null;
  const vals = data.days.map((d: any) => d.balance);
  const min = Math.min(0, ...vals), max = Math.max(1, ...vals), W = 600, H = 140;
  const pts = data.days.map((d: any, i: number) => `${(i / (data.days.length - 1)) * W},${H - ((d.balance - min) / (max - min)) * H}`).join(" ");
  return (
    <div className="card"><h2>30-day cash forecast</h2>
      {data.shortfall ? <div className="banner">Shortfall on {data.shortfall.date}: {money(data.shortfall.balance)}{data.shortfall.because.length ? ` (${data.shortfall.because.join(", ")})` : ""}</div> : <p className="in">No shortfall expected in the next 30 days.</p>}
      <svg width="100%" viewBox={`0 -4 ${W} ${H + 8}`}><line x1={0} x2={W} y1={H - ((0 - min) / (max - min)) * H} y2={H - ((0 - min) / (max - min)) * H} stroke="#a32929" strokeDasharray="4" /><polyline fill="none" stroke="#1f6f5b" strokeWidth={2} points={pts} /></svg>
      <p className="mute">Today's balance {money(data.balance)}. Based on {data.assumptions}.{data.lowConfidence && " Little history, so treat it as a rough guess."} Tax payments are not included.</p>
    </div>
  );
}

function Deadlines() {
  const { data } = useApi("/deadlines", 60000);
  if (!data) return null;
  return (
    <div className="card"><h2>Deadlines <span className="mute">(Ethiopian and Gregorian)</span></h2>
      <table><thead><tr><th>What</th><th>Ethiopian date</th><th>Gregorian</th><th>Source check</th></tr></thead><tbody>
        {data.items.map((d: any) => <tr key={d.id}><td>{d.label}<div className="mute">{d.rule}</div></td><td>{d.dueEthiopian}</td><td>{d.due}</td><td><span className={`pill ${d.verified ? "ok" : "warn"}`}>{d.verified ? "verified" : "confirm with MoR"}</span></td></tr>)}
        {data.mine.map((r: any, i: number) => <tr key={i}><td>{r.label}</td><td /><td>{r.due}</td><td><span className="pill">your reminder</span></td></tr>)}</tbody></table>
      <p className="mute">Hisab reminds 7, 3 and 1 days before. It does not calculate or file tax.</p></div>
  );
}

function Rules({ me }: { me: any }) {
  const { data, reload } = useApi("/rules");
  return (
    <div className="card"><h2>Learned rules <span className="mute">(from your corrections; applied before the AI)</span></h2>
      {!data?.length ? <Empty what="rules" /> : <table><thead><tr><th>Counterparty</th><th>Category</th><th className="num">Times used</th><th /></tr></thead><tbody>
        {data.map((r: any) => <tr key={r.id}><td>{r.counterparty_key}</td><td>{r.category}</td><td className="num">{r.hits}</td>
          <td>{me.user.role === "owner" ? <button className="act" onClick={() => api(`/rules/${r.id}/toggle`, {}).then(reload)}>{r.enabled ? "Switch off" : "Switch on"}</button> : r.enabled ? "on" : "off"}</td></tr>)}</tbody></table>}
    </div>
  );
}

function Traces() {
  const { data } = useApi("/traces");
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="card"><h2>Agent traces <span className="mute">(every run, so a wrong answer can be replayed)</span></h2>
      {!data?.length ? <Empty what="runs" /> : <table><thead><tr><th>When</th><th>Input</th><th>Tools</th><th className="num">ms</th><th className="num">tokens</th></tr></thead><tbody>
        {data.map((t: any) => <>
          <tr key={t.id} onClick={() => setOpen(open === t.id ? null : t.id)} style={{ cursor: "pointer" }}>
            <td>{new Date(t.created_at).toLocaleTimeString()}</td><td>{t.input}{t.error && <span className="pill bad"> error</span>}</td>
            <td>{t.tool_calls.map((c: any) => c.name).join(", ") || "none"}</td><td className="num">{t.latency_ms}</td><td className="num">{(t.tokens_in ?? 0) + (t.tokens_out ?? 0)}</td></tr>
          {open === t.id && <tr key={t.id + "d"}><td colSpan={5}><pre>{JSON.stringify({ model: t.model, tool_calls: t.tool_calls, reply: t.reply, error: t.error }, null, 2)}</pre></td></tr>}</>)}</tbody></table>}
    </div>
  );
}

function Reconcile() {
  const { data } = useApi("/statement", 10000);
  if (!data) return null;
  const counts: Record<string, number> = {};
  for (const l of data.lines) counts[l.class] = (counts[l.class] ?? 0) + 1;
  return (
    <div className="card"><h2>Statement reconciliation</h2>
      {!data.statement ? <p className="mute">Send a Telebirr or bank statement CSV (date, amount, description) to the bot to reconcile it.</p> : <>
        <p>{data.statement.filename}: {Object.entries(counts).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ")}</p>
        <table><thead><tr><th>Date</th><th>Description</th><th className="num">Amount</th><th>Result</th></tr></thead><tbody>
          {data.lines.map((l: any) => <tr key={l.id}><td>{l.date}</td><td>{l.description}</td><td className="num">{money(l.amount_santim)}</td>
            <td><span className={`pill ${l.class === "matched" ? "ok" : l.class === "unknown" ? "bad" : "warn"}`}>{l.class.replace("_", " ")}</span>{l.note && <div className="mute">{l.note}</div>}</td></tr>)}</tbody></table></>}
    </div>
  );
}

function Jobs() {
  const [out, setOut] = useState<Record<string, string>>({});
  const names = ["daily-reminders", "weekly-summary", "daily-alerts", "nightly-sheets-sync"];
  return (
    <div className="card"><h2>Scheduled jobs <span className="mute">(run on a schedule; fire one by hand to demo)</span></h2>
      <table><tbody>{names.map((n) => <tr key={n}><td><code>{n}</code></td><td><button className="act" onClick={() => api(`/jobs/${n}`, {}).then((r) => setOut({ ...out, [n]: r.result })).catch((e) => setOut({ ...out, [n]: e.message }))}>Run now</button></td><td className="mute">{out[n]}</td></tr>)}</tbody></table></div>
  );
}

export function App() {
  const [tab, setTab] = useState("Ledger");
  const { data: me } = useApi("/me", 30000);
  if (!token()) return <Login />;
  if (!me) return <main><p className="mute">Loading…</p></main>;
  const role = me.user.role;
  const tabs = role === "manager" ? ["Ledger", "Review", "Summary", "Stock", "Deadlines"] : ["Ledger", "Review", "Summary", "Stock", "Payables", "Forecast", "Reconcile", "Deadlines", "Rules", "Traces", ...(role === "owner" ? ["Jobs"] : [])];
  const view: Record<string, JSX.Element> = { Ledger: <Ledger />, Review: <Review me={me} />, Summary: <Summary />, Stock: <Stock />, Payables: <Payables />, Forecast: <Forecast />, Reconcile: <Reconcile />, Deadlines: <Deadlines />, Rules: <Rules me={me} />, Traces: <Traces />, Jobs: <Jobs /> };
  return (
    <>
      <header>
        <h1>Hisab</h1><span className="mute">{me.shop} · {me.user.name} ({role})</span>
        <span className="meta">{formatEthiopian(me.today, ETH_MONTHS_AM)} · {formatGregorian(me.today)}{me.quota[0] && <div>Gemini today: {me.quota[0].used}/{me.quota[0].budget} ({me.quota[0].model})</div>}</span>
        <button className="act" onClick={() => { localStorage.removeItem("hisab_token"); location.reload(); }}>Sign out</button>
      </header>
      <nav>{tabs.map((t) => <button key={t} className={t === tab ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</nav>
      <main>{view[tab]}</main>
    </>
  );
}
