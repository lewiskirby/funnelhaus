"use client";

import { useState } from "react";

const BAR = "#2a78d6"; // the first categorical slot, as on the donut
const DAY_MS = 86_400_000;

/** "2026-11-28" → "Sat 28 Nov" (the key is already the viewer's own day). */
const longDay = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const shortDay = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const nextDay = (key: string) => new Date(Date.parse(`${key}T12:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/** A round step for the y axis that gives three or four gridlines. */
const niceStep = (max: number) => {
  const raw = Math.max(1, max / 4);
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
};

/**
 * Registrants per day as bars, oldest on the left. `days` are YYYY-MM-DD in the viewer's time zone; days
 * between the first and last with nobody registering show as empty slots so gaps are visible.
 */
export function RegistrantsByDay({ days, lastDay }: { days: string[]; lastDay?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const counts = new Map<string, number>();
  for (const d of days) counts.set(d, (counts.get(d) ?? 0) + 1);
  const keys = [...counts.keys()].sort();
  if (!keys.length) return <p className="py-6 text-[13px] text-muted">No sign-ups with a known day yet.</p>;

  const end = lastDay && lastDay > keys[keys.length - 1] ? lastDay : keys[keys.length - 1];
  const series: { day: string; count: number }[] = [];
  for (let d = keys[0]; d <= end && series.length < 400; d = nextDay(d)) series.push({ day: d, count: counts.get(d) ?? 0 });

  const max = Math.max(...series.map((s) => s.count));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const best = series.reduce((b, s) => (s.count > b.count ? s : b), series[0]);
  // Roughly six date labels along the bottom, always including the last day.
  const every = Math.max(1, Math.ceil(series.length / 6));
  const labelled = (i: number) => i === series.length - 1 || (i % every === 0 && series.length - 1 - i >= every / 2);
  const focus = hover !== null ? series[hover] : null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 text-[13px] text-muted">
        <span>
          {series.length} {series.length === 1 ? "day" : "days"} · busiest {longDay(best.day)} with{" "}
          <span className="font-semibold text-ink">{best.count.toLocaleString("en-GB")}</span>
        </span>
        <span className="min-h-[1.25em] font-medium text-ink tabular-nums" aria-live="polite">
          {focus ? `${longDay(focus.day)} · ${focus.count.toLocaleString("en-GB")} ${focus.count === 1 ? "registrant" : "registrants"}` : ""}
        </span>
      </div>
      <div className="flex gap-2 pt-3">
        {/* y axis */}
        <div className="relative h-52 w-7 shrink-0 text-right text-[11px] text-faint tabular-nums">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-52" role="img" aria-label={`Registrants by day: ${series.map((s) => `${longDay(s.day)} ${s.count}`).join(", ")}`}>
            {ticks.map((t) => (
              <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? "border-line" : "border-line/60 border-dashed"}`} style={{ bottom: `${(t / top) * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
              {series.map((s, i) => (
                <div
                  key={s.day}
                  className="flex h-full min-w-0 flex-1 cursor-default items-end"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  tabIndex={0}
                  aria-label={`${longDay(s.day)}: ${s.count}`}
                >
                  <div
                    className="w-full rounded-t-[4px] transition-opacity"
                    style={{
                      height: s.count ? `max(${(s.count / top) * 100}%, 2px)` : 0,
                      background: BAR,
                      opacity: hover !== null && hover !== i ? 0.45 : 1,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
          {/* x axis */}
          <div className="mt-2 flex gap-[2px] text-[11px] text-faint">
            {series.map((s, i) => (
              <div key={s.day} className="relative min-w-0 flex-1">
                {labelled(i) && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{shortDay(s.day)}</span>}
              </div>
            ))}
          </div>
          <div className="h-4" />
        </div>
      </div>
    </div>
  );
}
