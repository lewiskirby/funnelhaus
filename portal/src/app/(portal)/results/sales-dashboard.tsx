"use client";

import { useState, useSyncExternalStore } from "react";
import type { SalesRow } from "@/lib/types";
import { MetricGroup, MetricRow, Select } from "./registrants-dashboard";

// Days are worked out on the server in the sales team's time zone (see ghl.ts), so "today" is too.
const SALES_TZ = "America/New_York";
const noopSubscribe = () => () => {};
const dayIn = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: SALES_TZ });

type Dimension = "closer" | "setter" | "triager" | "source" | "medium";
const DIMENSIONS: { key: Dimension; label: string }[] = [
  { key: "closer", label: "Closer" },
  { key: "setter", label: "Setter" },
  { key: "triager", label: "Triager" },
  { key: "source", label: "utm_source" },
  { key: "medium", label: "utm_medium" },
];
type Filters = Record<Dimension, string>;
const NO_FILTERS: Filters = {
  closer: "",
  setter: "",
  triager: "",
  source: "",
  medium: "",
};
const NOT_SET = "(not set)";

const RANGES = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "custom", label: "Custom…" },
] as const;
type Range = (typeof RANGES)[number]["key"];

const formatMoney = (v: number) =>
  v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  });
const n = (v: number) => v.toLocaleString("en-GB");
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
const per = (a: number, b: number) => (b ? formatMoney(a / b) : "—");

export function SalesDashboard({ rows, fetchedAt }: { rows: SalesRow[]; fetchedAt: number }) {
  const today = useSyncExternalStore(
    noopSubscribe,
    () => dayIn(Date.now()),
    () => dayIn(fetchedAt),
  );
  const [range, setRange] = useState<Range>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);

  // [first day, last day] of the range, inclusive; null for all time.
  const span = ((): [string, string] | null => {
    const back = (d: number) => dayIn(Date.parse(`${today}T12:00:00Z`) - d * 86_400_000);
    switch (range) {
      case "all":
        return null;
      case "today":
        return [today, today];
      case "yesterday":
        return [back(1), back(1)];
      case "7":
        return [back(6), today];
      case "30":
        return [back(29), today];
      case "month":
        return [`${today.slice(0, 8)}01`, today];
      case "lastMonth": {
        const end = back(Number(today.slice(8, 10)));
        return [`${end.slice(0, 8)}01`, end];
      }
      case "custom":
        return [from || "0000-00-00", to || "9999-99-99"];
    }
  })();
  const inSpan = (day?: string) => !span || (!!day && day >= span[0] && day <= span[1]);

  const valueOf = (r: SalesRow, d: Dimension) => r[d] ?? NOT_SET;
  const matches = (r: SalesRow) => DIMENSIONS.every(({ key }) => !filters[key] || valueOf(r, key) === filters[key]);
  const optionsFor = (d: Dimension) =>
    [...new Set(rows.map((r) => valueOf(r, d)))].sort((a, b) => Number(a === NOT_SET) - Number(b === NOT_SET) || a.localeCompare(b));

  // Leads count by the day they were added; everything about calls by the day of the call.
  const t = {
    leads: 0,
    registrants: 0,
    booked: 0,
    attended: 0,
    noShows: 0,
    cancelled: 0,
    rescheduled: 0,
    pending: 0,
    sold: 0,
    cash: 0,
    agreed: 0,
  };
  for (const r of rows) {
    if (!matches(r)) continue;
    if (inSpan(r.added)) {
      t.leads += r.n;
      if (r.registrant) t.registrants += r.n;
    }
    if (!inSpan(r.callDay)) continue;
    if (r.booked) t.booked++;
    if (r.attendance === "Attended") t.attended++;
    if (r.attendance === "No Show") t.noShows++;
    if (r.cancelled) t.cancelled++;
    if (r.rescheduled) t.rescheduled++;
    if (r.booked && !r.cancelled && r.attendance !== "Attended" && r.attendance !== "No Show") t.pending++;
    if (r.sold) t.sold++;
    t.cash += r.cash ?? 0;
    t.agreed += r.agreed ?? 0;
  }

  const active = DIMENSIONS.filter(({ key }) => filters[key]);
  const setFilter = (d: Dimension, v: string) => setFilters((f) => ({ ...f, [d]: v }));
  const clearAll = () => {
    setFilters(NO_FILTERS);
    setRange("all");
    setFrom("");
    setTo("");
  };
  const when = range === "all" ? "All time" : range === "custom" ? `${from || "start"} to ${to || "today"}` : RANGES.find((r) => r.key === range)!.label;

  return (
    <>
      <section className="card p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Select label="Date" value={range} onChange={(v) => setRange(v as Range)}>
            {RANGES.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </Select>
          {DIMENSIONS.map(({ key, label }) => (
            <Select key={key} label={label} value={filters[key]} onChange={(v) => setFilter(key, v)}>
              <option value="">All</option>
              {optionsFor(key).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </Select>
          ))}
        </div>
        {range === "custom" && (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:max-w-md">
            <DateInput label="From" value={from} max={to || undefined} onChange={setFrom} />
            <DateInput label="To" value={to} min={from || undefined} onChange={setTo} />
          </div>
        )}
        {(active.length > 0 || range !== "all") && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {active.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key, "")}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-canvas px-3 py-1 text-[12.5px] font-medium text-ink ring-1 ring-line hover:ring-faint"
              >
                {label}: {filters[key]}{" "}
                <span aria-hidden="true" className="text-muted">
                  ×
                </span>
                <span className="sr-only">Remove filter</span>
              </button>
            ))}
            <button type="button" onClick={clearAll} className="ml-auto cursor-pointer text-[13px] font-semibold text-brand hover:underline">
              Clear filters
            </button>
          </div>
        )}
      </section>

      <MetricGroup title="Revenue">
        <MetricRow label="Cash collected" value={formatMoney(t.cash)} hint={`Cash Collected in GHL · ${when}`} accent />
        <MetricRow label="Agreed investment" value={formatMoney(t.agreed)} hint="Agreed Total Investment, paid or not" />
        <MetricRow label="AOV" value={per(t.cash, t.sold)} hint="Cash collected ÷ sales" />
        <MetricRow label="Cash per booked call" value={per(t.cash, t.booked)} hint="Cash collected ÷ calls booked" />
        <MetricRow label="Cash per call" value={per(t.cash, t.attended)} hint="Cash collected ÷ attended calls" />
      </MetricGroup>

      <MetricGroup title="Calls">
        <MetricRow label="Calls booked" value={n(t.booked)} hint="People who booked on the Advisory Call calendars, including later cancellations" accent />
        <MetricRow label="Attended calls" value={n(t.attended)} hint="Attendance = Attended" />
        <MetricRow label="No-shows" value={n(t.noShows)} hint="Booked, didn't cancel, didn't turn up (Attendance = No Show)" />
        <MetricRow label="Cancelled" value={n(t.cancelled)} hint="Cancelled and never rebooked, or Attendance = Cancelled" />
        <MetricRow label="Rescheduled" value={n(t.rescheduled)} hint="Cancelled or moved, then booked again (they also count above once the new call happens)" />
        <MetricRow label="Upcoming or not marked" value={n(t.pending)} hint="Booked, not cancelled, no Attended or No Show yet" />
        <MetricRow label="Show-up rate" value={pct(t.attended, t.attended + t.noShows)} hint="Attended ÷ (attended + no-shows); cancellations left out" />
        <MetricRow label="Cancellation rate" value={pct(t.cancelled, t.booked)} hint="Cancelled ÷ calls booked" />
        <MetricRow label="Sales" value={n(t.sold)} hint="Call Outcome = Sold" />
        <MetricRow label="Close rate" value={pct(t.sold, t.attended)} hint="Sales ÷ attended calls" />
      </MetricGroup>

      <MetricGroup title="Leads">
        <MetricRow label="CRM leads" value={n(t.leads)} hint="Contacts added to GHL" accent />
        <MetricRow label="Webinar registrants" value={n(t.registrants)} hint="Contacts added with the webinar-registrant tag" />
      </MetricGroup>

      <p className="text-[12.5px] text-muted">
        From GoHighLevel, updated every few minutes. Calls, sales and cash count by the day of the call; leads by the day they were added. Days are in Eastern
        Time. Test contacts are left out.
      </p>
    </>
  );
}

function DateInput({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (v: string) => void }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[12px] font-medium text-muted">{label}</span>
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-line bg-white px-3 py-2 text-[13.5px] text-ink focus:border-brand/40 focus:outline-none"
      />
    </label>
  );
}
