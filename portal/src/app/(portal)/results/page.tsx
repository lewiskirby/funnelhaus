import Link from "next/link";
import { canViewSalesInsights } from "@/lib/sales-call-insights";
import type { Metadata } from "next";
import { formatDay } from "@/lib/calendar";
import { getClientEvents, getWebinarAttendance } from "@/lib/data";
import { getSales, getWebinarRegistrants, ghlContactsUrl, type Webinar } from "@/lib/ghl";
import { getAdSpend } from "@/lib/meta";
import { requireClient } from "@/lib/session";
import { RegistrantsDashboard } from "./registrants-dashboard";
import { SalesDashboard } from "./sales-dashboard";

export const metadata: Metadata = { title: "Results" };

// Placeholder tiles shown blurred behind the "coming soon" card.
const PREVIEW_KPIS = [
  "Revenue",
  "Ad spend",
  "ROAS",
  "Registrations",
  "Cost per registration",
  "Attendance rate",
  "Calls booked",
  "Close rate",
];

export default async function ResultsPage() {
  const client = await requireClient();
  const showCallInsights = await canViewSalesInsights(client.id);
  const ghlUrl = ghlContactsUrl(client.id);
  if (!ghlUrl) return <ComingSoon />;

  // A GHL failure shows a message below; details are logged in ghl.ts. A Meta failure only blanks the spend tiles.
  const [data, events, attendance, spend, sales] = await Promise.all([
    getWebinarRegistrants(client.id).catch(() => null),
    getClientEvents(client.id),
    getWebinarAttendance(client.id),
    getAdSpend(client.id).catch(() => "error" as const),
    getSales(client.id).catch(() => null),
  ]);
  // Only clients whose GHL has sales results (a call, a sale or cash) get the Sales performance tab.
  const hasSales = !!sales?.rows.some((r) => r.booked || r.attendance || r.sold || r.cash);

  // Upcoming webinars from the tracker show in the filter before anyone registers,
  // alongside every webinar tagged in GHL. Matched by date, so each appears once.
  const webinars = new Map<string, Webinar>();
  for (const e of events) {
    if (!/webinar/i.test(e.name)) continue;
    const key = e.start.slice(0, 10);
    webinars.set(key, { key, label: formatDay(key, { day: "numeric", month: "long", year: "numeric" }) });
  }
  for (const w of data?.webinars ?? []) webinars.set(w.key, w);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-[34px] leading-tight font-bold tracking-[-0.03em] text-ink sm:text-[40px]">Performance</h1>
        <p className="mt-2 text-[15px] text-muted">
          Your webinar registrants from GoHighLevel, where they came from{spend ? ", and what they cost" : ""}. Updated every few minutes.
        </p>
        {showCallInsights && (
          <Link href="/results/sales-call-insights" className="mt-4 inline-flex rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-brand">
            Sales Call Insights
          </Link>
        )}
      </header>
      {data ? (
        <RegistrantsDashboard
          registrants={data.registrants}
          tracksVip={data.tracksVip}
          tracksCalls={data.tracksCalls}
          attendance={attendance}
          spend={spend && spend !== "error" ? spend.rows : spend}
          currency={spend && spend !== "error" ? spend.currency : "USD"}
          webinars={[...webinars.values()]}
          fetchedAt={data.fetchedAt}
          ghlUrl={ghlUrl}
          sales={hasSales ? <SalesDashboard rows={sales!.rows} fetchedAt={sales!.fetchedAt} /> : undefined}
        />
      ) : (
        <p className="rounded-2xl bg-brand-soft px-5 py-4 text-[14.5px] text-brand">
          We couldn&apos;t load your registrants from GoHighLevel just now. Please refresh in a minute.
        </p>
      )}
    </div>
  );
}

function ComingSoon() {
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-[34px] leading-tight font-bold tracking-[-0.03em] text-ink sm:text-[40px]">Performance</h1>
        <p className="mt-2 text-[15px] text-muted">Your campaign results, updated as they come in.</p>
      </header>

      <section className="relative isolate overflow-hidden rounded-[28px] border border-line bg-white [clip-path:inset(0_round_28px)]">
        {/* Blurred preview of the future dashboard */}
        <div aria-hidden="true" className="pointer-events-none grid grid-cols-2 gap-4 p-6 opacity-60 blur-[6px] select-none sm:p-8 lg:grid-cols-4">
          {PREVIEW_KPIS.map((kpi, i) => (
            <div key={kpi} className="rounded-2xl bg-canvas p-5 ring-1 ring-line">
              <p className="text-[12px] text-muted">{kpi}</p>
              <p className="mt-2 text-[26px] font-bold tracking-tight text-ink">{["€48.2k", "€9.1k", "5.3×", "1,284", "€7.09", "41%", "96", "22%"][i]}</p>
              <div className="mt-4 flex h-8 items-end gap-1">
                {[40, 55, 35, 70, 60, 85, 75].map((h, j) => (
                  <span key={j} className="flex-1 rounded-sm bg-brand/25" style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
          ))}
          <div className="col-span-2 h-56 rounded-2xl bg-canvas ring-1 ring-line lg:col-span-4" />
        </div>

        {/* Coming soon card */}
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-white/40 via-white/70 to-white/90 p-6">
          <div className="max-w-md text-center">
            <div className="mx-auto mb-6 flex size-24 animate-[float_4s_ease-in-out_infinite] items-center justify-center rounded-[28px] bg-white text-[52px] shadow-[0_20px_50px_-12px_rgba(112,0,0,0.25)] ring-1 ring-line">
              🚀
            </div>
            <p className="mb-3 inline-flex rounded-full bg-brand-soft px-3 py-1 text-[12px] font-semibold text-brand">
              Coming soon
            </p>
            <h2 className="text-[28px] leading-tight font-bold tracking-[-0.03em] text-ink">Your performance dashboard is on its way</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Revenue, ad spend, ROAS, registrations and calls booked, all in one live view. We&apos;ll let you know the moment it&apos;s ready.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
