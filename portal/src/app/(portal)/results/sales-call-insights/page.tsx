import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireClient } from "@/lib/session";
import { canViewSalesInsights, getSalesCallInsights, type CallInsight } from "@/lib/sales-call-insights";

export const metadata: Metadata = { title: "Sales Call Insights" };
const route = "/results/sales-call-insights";
const inputClass = "h-10 min-w-0 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink";
const labelClass = "min-w-0 space-y-1 text-sm font-medium text-muted";
const panel = "rounded-2xl border border-line bg-white p-5";
const label = (value: string) => value === "__unreported" ? "Not recorded" : value.replaceAll("_", " ");
const pct = (n: number, d: number) => d ? `${Math.round(n / d * 100)}%` : "—";

function verifiedRecording(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const hosts = ["fathom.video", "www.fathom.video", "app.fathom.video", "fathom.ai", "app.fathom.ai"];
    if (url.protocol === "https:" && hosts.includes(url.hostname) && !url.username && !url.password && !url.port &&
      /^\/(share|calls)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return url.href;
  } catch { /* Invalid URLs are not rendered. */ }
  return null;
}

function FilterSelect({ name, title, value, options }: { name: string; title: string; value: string; options: string[] }) {
  return <label className={labelClass}><span>{title}</span><select className={inputClass} name={name} defaultValue={value}>
    <option value="">All</option>
    {(value && !options.includes(value) ? [value, ...options] : options).map((option) =>
      <option key={option} value={option}>{label(option)}</option>)}
  </select></label>;
}

function CallDetails({ call }: { call: CallInsight }) {
  const recording = verifiedRecording(call.share_url);
  const evidence = [
    ["Desire quotes", call.desire_quotes], ["Pain quotes", call.pain_quotes],
    ["Business model quotes", call.business_model_quotes], ["Coaching investment quotes", call.coach_investment_quotes],
  ] as const;
  return <details className="border-t border-line px-4 py-4 sm:px-5">
    <summary className="cursor-pointer space-y-1 break-words">
      <span className="font-semibold text-ink">{call.prospect_name}</span>
      <span className="block text-sm text-muted">
        {call.rep} · {call.scheduled_start ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(call.scheduled_start)) + " UTC" : "Date not reconciled"}
      </span>
      <span className="block text-sm text-muted capitalize">{label(call.outcome ?? call.attendance)} · {call.offer || "Offer not recorded"} · {label(call.llm_status)}</span>
    </summary>
    <div className="mt-4 space-y-4 break-words text-sm text-ink">
      {recording ? <a href={recording} target="_blank" rel="noreferrer" className="font-semibold text-brand underline">Open Fathom recording</a> : <p className="text-muted">No recording link available.</p>}
      {call.summary && <section><h3 className="font-semibold">Call summary</h3><p className="whitespace-pre-line">{call.summary}</p></section>}
      {call.mistakes && <section><h3 className="font-semibold">Coaching notes</h3><p className="whitespace-pre-line">{call.mistakes}</p></section>}
      {(["desires", "pains", "objections"] as const).map((kind) => call[kind].length > 0 && <section key={kind}>
        <h3 className="font-semibold capitalize">{kind}</h3><ul className="list-disc pl-5">{call[kind].map((tag, i) => <li key={i}>{tag}</li>)}</ul>
      </section>)}
      {evidence.map(([title, quotes]) => quotes.length > 0 && <section key={title}>
        <h3 className="font-semibold">{title}</h3>
        {quotes.map((quote, i) => <blockquote key={i} className="my-2 border-l-2 border-line pl-3">“{quote.quote}” <span className="text-muted">· Line {quote.line_id}</span></blockquote>)}
      </section>)}
      {([["Confirmed context",call.confirmed_tags],["Context for review",call.review_candidates]] as const).map(([title,tags]) => tags.length > 0 && <section key={title}><h3 className="font-semibold">{title}</h3><ul className="list-disc pl-5">{tags.map((tag,i) => <li key={i}>{tag.label}</li>)}</ul></section>)}
    </div>
  </details>;
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const client = await requireClient();
  if (!await canViewSalesInsights(client.id)) notFound();

  const input = await searchParams;
  const params = new URLSearchParams();
  for (const name of ["q", "outcome", "rep", "offer", "recording", "from", "to", "page"]) {
    const value = input[name];
    if (typeof value === "string" && value.trim()) params.set(name, value.trim().slice(0, 200));
  }
  const data = await getSalesCallInsights(client.id, params).catch(() => null);
  const page = Math.min(100000, Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1));
  const pageUrl = (value: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(value));
    return `${route}?${next}`;
  };

  return <div className="space-y-6">
    <header>
      <Link href="/results" className="text-sm font-semibold text-brand">← Results</Link>
      <h1 className="mt-2 text-[34px] font-bold tracking-tight text-ink sm:text-[40px]">Sales Call Insights</h1>
      <p className="mt-2 text-sm text-muted">Explore submitted call reports, Fathom recordings, and prospect feedback.</p>
    </header>
    {!data ? <p role="status" className={panel}>Sales Call Insights is temporarily unavailable.</p> : <>
      <form action={route} method="get" className={`${panel} grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3`}>
        <label className={labelClass}><span>Prospect</span><input name="q" className={inputClass} defaultValue={params.get("q") ?? ""} maxLength={200} placeholder="Search by prospect name" /></label>
        <FilterSelect name="outcome" title="Outcome" value={params.get("outcome") ?? ""} options={[...data.facets.outcomes,"__unreported"]} />
        <FilterSelect name="rep" title="Closer" value={params.get("rep") ?? ""} options={[...data.facets.reps,"__unreported"]} />
        <FilterSelect name="recording" title="Fathom recording" value={params.get("recording") ?? ""} options={["attached", "missing"]} />
        <FilterSelect name="offer" title="Offer" value={params.get("offer") ?? ""} options={[...data.facets.offers,"__unreported"]} />
        <label className={labelClass}><span>From (UTC)</span><input name="from" type="date" className={inputClass} defaultValue={params.get("from") ?? ""} /></label>
        <label className={labelClass}><span>To (UTC)</span><input name="to" type="date" className={inputClass} defaultValue={params.get("to") ?? ""} /></label>
        <div className="flex items-center gap-4 sm:col-span-2 xl:col-span-3">
          <button type="submit" className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">Apply filters</button>
          <Link href={route} className="text-sm font-semibold text-brand">Reset filters</Link>
        </div>
      </form>
      <section aria-label="Filtered call metrics" className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          ["Calls taken", data.totals.attended], ["Reported sales", data.totals.sold],
          ["Close rate", data.totals.close_rate == null ? "—" : `${data.totals.close_rate}%`],
          ["Show-up rate", data.totals.show_up_rate == null ? "—" : `${data.totals.show_up_rate}%`],
          ["Analyzed coverage", pct(data.coverage.analyzed, data.coverage.attended)],
          ["Missing recordings", data.totals.missing_recordings],
          ["Unique prospects", data.totals.prospects], ["Initial dated calls", data.totals.initial_calls],
          ["Follow-up calls", data.totals.follow_up_calls], ["Unsequenced calls", data.totals.unsequenced_calls],
        ].map(([title, value]) => <div key={title} className={panel}><h2 className="text-sm text-muted">{title}</h2><p className="mt-1 text-2xl font-semibold text-ink">{value}</p></div>)}
      </section>
      <p className="text-sm text-muted">These KPIs use matching call reports. Cash collected, AOV and cash per call use GHL financial data in <Link className="font-semibold text-brand underline" href="/results">Results</Link>.</p>
      {data.undated_reports > 0 && <p className="text-sm text-muted">Reports without a reconciled call date are excluded when a date filter is active.</p>}
      <section aria-label="Voice of the prospect" className="grid gap-3 md:grid-cols-3">
        {(["desires", "pains", "objections"] as const).map((kind) => <div key={kind} className={panel}><h2 className="font-semibold capitalize">{kind}</h2>
          {data.rankings[kind].length ? <ul className="mt-2 space-y-1 text-sm">{data.rankings[kind].map(({label: tag,count}) => <li key={tag} className="flex justify-between gap-2"><span className="break-words">{tag}</span><span>{count}</span></li>)}</ul> : <p className="mt-2 text-sm text-muted">No analyzed matches.</p>}
        </div>)}
      </section>
      <section aria-labelledby="calls-heading" className="rounded-2xl border border-line bg-white">
        <h2 id="calls-heading" className="p-5 font-semibold">Prospect journeys ({data.totals.prospects})</h2>
        {data.journeys.length ? data.journeys.map((journey) => <section key={journey.prospect_id} className="border-t border-line">
          <div className="bg-canvas px-5 py-3"><h3 className="font-semibold text-ink">{journey.prospect_name}</h3>
            <p className="text-sm text-muted">{journey.calls.length} matching calls · Latest dated outcome: {label(journey.latest_dated_outcome ?? "__unreported")}</p></div>
          {journey.calls.map((call) => <div key={call.recording_id}>
            <p className="px-5 pt-3 text-xs font-semibold text-muted">{call.call_number===null?"Call order unverified":call.call_number===1?"Initial call":`Follow-up · Call ${call.call_number}`}</p>
            <CallDetails call={call} />
          </div>)}
        </section>) : <p className="px-5 pb-5 text-sm text-muted">No matching reports. Try changing the filters.</p>}
        <nav aria-label="Call pages" className="flex flex-wrap gap-5 px-5 pb-4 text-sm font-semibold text-brand">
          {page > 1 && <Link href={pageUrl(page - 1)}>Previous page</Link>}
          {page * 20 < data.totals.prospects && <Link href={pageUrl(page + 1)}>Next page</Link>}
        </nav>
      </section>
    </>}
  </div>;
}
