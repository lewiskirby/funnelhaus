// Reads webinar registrants from a client's GoHighLevel sub-account. Server-only:
// tokens never reach the browser, and only dates, webinar names, sources, sales team names and
// sales amounts leave the server (never contacts' names, emails or phone numbers).
//
// GHL_CLIENTS (env) maps a Notion client id to its GHL sub-account:
//   {"<notion client id>": {"locationId": "...", "token": "pit-...", "appUrl": "https://app.gohighlevel.com"}}
// The token is a Private Integration token with contacts.readonly and
// locations/customFields.readonly, plus calendars.readonly and calendars/events.readonly
// for calls booked from the calendar (without them, calls come from custom fields only).

import "server-only";
import type { Registrant, SalesRow } from "@/lib/types";

type Account = { locationId: string; token: string; appUrl?: string; registrantTag?: string };

const API = "https://services.leadconnectorhq.com";
const CACHE_MS = 5 * 60_000;
const PAGE = 100;
const MAX_PAGES = 100; // 10,000 registrants
const normalise = (id: string) => id.replace(/-/g, "").toLowerCase();

function accounts(): Record<string, Account> {
  try {
    const parsed = JSON.parse(process.env.GHL_CLIENTS ?? "{}") as Record<string, Account>;
    return Object.fromEntries(Object.entries(parsed).map(([id, a]) => [normalise(id), a]));
  } catch {
    console.error("GHL_CLIENTS is not valid JSON");
    return {};
  }
}

const accountFor = (clientId: string): Account | undefined => accounts()[normalise(clientId)];

/** Return the tenant's configured GHL location when connected. */
export function ghlLocationId(clientId: string): string | null {
  const account = accountFor(clientId);
  return account?.locationId && account.token ? account.locationId : null;
}

/** Where to open this client's contacts in GoHighLevel, or null if they aren't connected. */
export function ghlContactsUrl(clientId: string): string | null {
  const account = accountFor(clientId);
  if (!account?.locationId || !account.token) return null;
  const app = (account.appUrl ?? "https://app.gohighlevel.com").replace(/\/+$/, "");
  return `${app}/v2/location/${account.locationId}/contacts/smart_list/All`;
}

async function ghl<T>(account: Account, path: string, init: { method?: string; body?: unknown; version?: string } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${account.token}`,
      Version: init.version ?? "2021-07-28",
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    // Log details server-side; the page shows a friendly message.
    console.error(`GHL ${init.method ?? "GET"} ${path} failed: ${res.status} ${await res.text()}`);
    throw new Error("GHL request failed");
  }
  return res.json() as Promise<T>;
}

type Attribution = { utmSource?: string; utmMedium?: string; utmCampaign?: string; campaign?: string; utmContent?: string } | null;
type Contact = {
  id: string;
  dateAdded: string;
  tags?: string[];
  customFields?: { id: string; value?: unknown }[];
  attributionSource?: Attribution;
  lastAttributionSource?: Attribution;
  searchAfter?: unknown[];
};

type FieldKey =
  | "utm_source"
  | "utm_medium"
  | "utm_campaign"
  | "utm_content"
  | "trakyo_source"
  | "trakyo_content"
  | "trakyo_last_touch"
  | "vip_ticket_purchased"
  | "appointment_booked_date"
  | "appointment_date"
  | "call_date"
  | "closer"
  | "attendance"
  | "appointment_booked";
const FIELD_KEYS: FieldKey[] = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "trakyo_source",
  "trakyo_content",
  "trakyo_last_touch",
  "vip_ticket_purchased",
  "appointment_booked_date",
  "appointment_date",
  "call_date",
  "closer",
  "attendance",
  "appointment_booked",
];
// Any of these filled in means the contact has a call booked (or had one). The first with a date gives the day.
const CALL_DATE_FIELDS: FieldKey[] = ["appointment_booked_date", "appointment_date", "call_date"];
const CALL_FIELDS: FieldKey[] = [...CALL_DATE_FIELDS, "closer", "attendance", "appointment_booked"];

/** The ids of the UTM, Trakyo, VIP and call-booked custom fields, by their field key (contact.utm_source and so on). */
async function fieldIds(account: Account): Promise<Partial<Record<FieldKey, string>>> {
  const { customFields } = await ghl<{ customFields: { id: string; fieldKey?: string }[] }>(
    account,
    `/locations/${account.locationId}/customFields`,
  );
  return Object.fromEntries(FIELD_KEYS.map((k) => [k, customFields.find((f) => f.fieldKey === `contact.${k}`)?.id]));
}

// Per-webinar tags look like "14-october-2026-webinar", "1nov2026-registered" or "2026-11-10-registered";
// attendees also get "14oct2026-attended" (or "2026-11-10-attended").
type TagKind = "registered" | "attended";
const WEBINAR_TAGS: Record<TagKind, RegExp[]> = {
  registered: [/^(\d{1,2})-([a-z]+)-(\d{4})-webinar$/, /^(\d{1,2})([a-z]+)(\d{4})-registered$/],
  attended: [/^(\d{1,2})([a-z]+)(\d{4})-attended$/],
};
const NUMERIC_WEBINAR_TAG: Record<TagKind, RegExp> = {
  registered: /^(\d{4})-(\d{2})-(\d{2})-registered$/,
  attended: /^(\d{4})-(\d{2})-(\d{2})-attended$/,
};
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** "14-october-2026-webinar", "14oct2026-registered" or "2026-10-14-registered" → { key: "2026-10-14", label: "14 October 2026" }. */
function webinarOf(tag: string, kind: TagKind = "registered"): { key: string; label: string } | null {
  const name = tag.trim().toLowerCase();
  const numeric = NUMERIC_WEBINAR_TAG[kind].exec(name);
  const m = numeric ?? WEBINAR_TAGS[kind].map((re) => re.exec(name)).find(Boolean);
  if (!m) return null;
  const month = numeric ? Number(numeric[2]) - 1 : MONTHS.findIndex((mo) => m[2].length >= 3 && mo.startsWith(m[2]));
  const day = Number(numeric ? numeric[3] : m[1]);
  const year = numeric ? numeric[1] : m[3];
  const date = new Date(Date.UTC(Number(year), month, day, 12));
  if (month < 0 || date.getUTCDate() !== day) return null;
  return { key: date.toISOString().slice(0, 10), label: `${day} ${capital(MONTHS[month])} ${year}` };
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

// UTM sources are short codes ("ig"); Trakyo names the platform ("Instagram"). Both end up as the latter.
const SOURCE_NAMES: Record<string, string> = {
  ig: "Instagram",
  instagram: "Instagram",
  fb: "Facebook",
  facebook: "Facebook",
  meta: "Meta",
  yt: "YouTube",
  youtube: "YouTube",
  skool: "Skool",
  email: "Email",
  newsletter: "Email",
  whatsapp: "WhatsApp",
  discord: "Discord",
  tiktok: "TikTok",
  referrer: "Referrer",
};
const sourceName = (s?: string) => (s ? (SOURCE_NAMES[s.toLowerCase()] ?? s) : undefined);
const PLATFORMS = new Set(Object.values(SOURCE_NAMES).map((n) => n.toLowerCase()));
const PAID = /^(paid|cpc|ppc|ads?|paid_?social)$/i;
const mostCommon = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
};

// Trakyo touches read "Instagram · IG BIO → Register · 30 Oct 2026, 21:26 UTC"; the time is dropped.
const touch = (s?: string) => s?.replace(/\s*·\s*\d{1,2} \w+ \d{4}, \d{1,2}:\d{2} UTC$/, "");

export type Webinar = { key: string; label: string };

/** Every webinar with a tag in GHL, even before anyone has registered for it. */
async function fetchWebinarTags(account: Account): Promise<Webinar[]> {
  const { tags } = await ghl<{ tags: { name: string }[] }>(account, `/locations/${account.locationId}/tags`);
  return (tags ?? []).map((t) => webinarOf(t.name)).filter((w): w is Webinar => w !== null);
}

type CalendarEvent = { contactId?: string; dateAdded?: string; appointmentStatus?: string; deleted?: boolean };
const BOOKINGS_BACK_MS = 365 * 86_400_000;
const BOOKINGS_AHEAD_MS = 180 * 86_400_000;

/**
 * The day each contact last booked a call on any of the location's calendars (cancelled bookings left out),
 * or null when the token can't read calendars.
 */
async function fetchBookings(account: Account): Promise<Map<string, string> | null> {
  try {
    const { calendars } = await ghl<{ calendars: { id: string }[] }>(account, `/calendars/?locationId=${account.locationId}`, { version: "2021-04-15" });
    const now = Date.now();
    const lists = await Promise.all(
      (calendars ?? []).map((c) =>
        ghl<{ events?: CalendarEvent[] }>(
          account,
          `/calendars/events?locationId=${account.locationId}&calendarId=${c.id}&startTime=${now - BOOKINGS_BACK_MS}&endTime=${now + BOOKINGS_AHEAD_MS}`,
          { version: "2021-04-15" },
        ),
      ),
    );
    const booked = new Map<string, string>();
    for (const e of lists.flatMap((l) => l.events ?? [])) {
      if (!e.contactId || !e.dateAdded || e.deleted || e.appointmentStatus === "cancelled") continue;
      const day = e.dateAdded.slice(0, 10);
      if (day > (booked.get(e.contactId) ?? "")) booked.set(e.contactId, day);
    }
    return booked;
  } catch {
    return null; // logged in ghl(); usually a token without the calendar scopes
  }
}

async function fetchRegistrants(account: Account): Promise<{ registrants: Registrant[]; tracksVip: boolean; tracksCalls: boolean }> {
  const [ids, bookings] = await Promise.all([fieldIds(account), fetchBookings(account)]);
  const contacts: Contact[] = [];
  let searchAfter: unknown[] | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await ghl<{ contacts: Contact[] }>(account, "/contacts/search", {
      method: "POST",
      body: {
        locationId: account.locationId,
        pageLimit: PAGE,
        filters: [{ field: "tags", operator: "contains", value: account.registrantTag ?? "webinar-registrant" }],
        sort: [{ field: "dateAdded", direction: "desc" }],
        ...(searchAfter ? { searchAfter } : {}),
      },
    });
    const batch = res.contacts ?? [];
    contacts.push(...batch);
    searchAfter = batch[batch.length - 1]?.searchAfter;
    if (batch.length < PAGE || !searchAfter) break;
  }

  // Trakyo (first touch) comes first, as UTMs were retired; UTMs, then GHL's own attribution, fill in for older contacts.
  const rows = contacts.map((c) => {
    const field = (key: FieldKey) => {
      const id = ids[key];
      return id ? text(c.customFields?.find((f) => f.id === id)?.value) : undefined;
    };
    const first = c.attributionSource ?? {};
    const last = c.lastAttributionSource ?? {};
    const utm = {
      source: field("utm_source") ?? text(first.utmSource) ?? text(last.utmSource),
      medium: field("utm_medium") ?? text(first.utmMedium) ?? text(last.utmMedium),
      campaign: field("utm_campaign") ?? text(first.utmCampaign ?? first.campaign) ?? text(last.utmCampaign ?? last.campaign),
      content: field("utm_content") ?? text(first.utmContent) ?? text(last.utmContent),
    };
    const trakyo = { source: field("trakyo_source"), content: field("trakyo_content"), last: touch(field("trakyo_last_touch")) };
    const webinars = new Map<string, Webinar>();
    for (const w of (c.tags ?? []).map((t) => webinarOf(t))) if (w) webinars.set(w.key, w);
    return { c, utm, trakyo, webinars: [...webinars.values()] };
  });

  // Trakyo files ad clicks under the ad campaign ("[Webinar] Purchase Campaign") with the ad's name as content.
  // A Trakyo source is an ad campaign when it isn't a platform and most of its people have a paid UTM.
  const paidShare = new Map<string, { paid: number; tagged: number }>();
  for (const { utm, trakyo } of rows) {
    if (!trakyo.source || !utm.medium) continue;
    const s = paidShare.get(trakyo.source) ?? { paid: 0, tagged: 0 };
    s.tagged++;
    if (PAID.test(utm.medium)) s.paid++;
    paidShare.set(trakyo.source, s);
  }
  const isAdCampaign = (source?: string) => {
    const s = source ? paidShare.get(source) : undefined;
    return !!s && !PLATFORMS.has(source!.toLowerCase()) && s.paid * 2 > s.tagged;
  };
  // Paid UTMs carry either the Meta ad id (named after what Trakyo called that ad for other people)
  // or, where the ads use {{ad.name}}, the ad's own name, which is used as it is.
  const namesById = new Map<string, string[]>();
  for (const { utm, trakyo } of rows) {
    if (!utm.content || !trakyo.content || !isAdCampaign(trakyo.source)) continue;
    namesById.set(utm.content, [...(namesById.get(utm.content) ?? []), trakyo.content]);
  }
  // Only people whose UTM medium is paid count as coming from an ad, so cost per registrant never
  // counts anyone the ads didn't bring in. Trakyo still names the ad when it knows it.
  const adOf = ({ utm, trakyo }: (typeof rows)[number]) => {
    if (!utm.medium || !PAID.test(utm.medium)) return undefined;
    if (isAdCampaign(trakyo.source)) return trakyo.content ?? "Unnamed ad";
    const name = utm.content ? mostCommon(namesById.get(utm.content) ?? []) : undefined;
    if (name) return name;
    if (!utm.content) return "Unnamed ad";
    return /^\d+$/.test(utm.content) ? `Ad ${utm.content}` : utm.content;
  };

  // "VIP Ticket Purchased" is set to Yes when someone buys the VIP upgrade; clients without the field have no VIP numbers.
  const vipField = ids.vip_ticket_purchased;
  // Calls booked: a booking on the GHL calendar, or any of the call fields filled in (the setters fill these
  // in by hand, and "Appointment Booked" = yes on accounts without dates). GHL date fields are midnight UTC,
  // so only the day is kept. The calendar's booking day wins over a field's.
  const tracksCalls = bookings !== null || CALL_FIELDS.some((k) => ids[k]);
  const callOf = (c: Contact) => {
    const field = (key: FieldKey) => {
      const id = ids[key];
      return id ? text(c.customFields?.find((f) => f.id === id)?.value) : undefined;
    };
    const fromCalendar = bookings?.get(c.id);
    const fieldDay = CALL_DATE_FIELDS.map(field).find(Boolean)?.slice(0, 10);
    const flagged = CALL_FIELDS.some((k) => (k === "appointment_booked" ? /^(yes|true)$/i.test(field(k) ?? "") : field(k)));
    return { callBooked: !!fromCalendar || flagged, callBookedOn: fromCalendar ?? fieldDay };
  };
  // The UTM fields hold the latest registration's link. Links made for a webinar carry utm_campaign
  // "YYMMDD_webinar", which says which registration they belong to.
  const registrationOf = (u: (typeof rows)[number]["utm"], webinars: Webinar[]) => {
    const m = u.source && u.campaign?.match(/^(\d{2})(\d{2})(\d{2})_webinar$/i);
    if (!m) return undefined;
    const webinar = `20${m[1]}-${m[2]}-${m[3]}`;
    if (!webinars.some((w) => w.key === webinar)) return undefined;
    return { webinar, source: sourceName(u.source)!, content: u.content };
  };
  const registrants = rows.map((row) => {
    const { c, utm, trakyo, webinars } = row;
    return {
      addedAt: c.dateAdded,
      webinars,
      source: sourceName(trakyo.source ?? utm.source),
      ad: adOf(row),
      content: trakyo.content ?? (trakyo.source ? undefined : (utm.content ?? utm.campaign)),
      lastTouch: trakyo.last,
      registration: registrationOf(utm, webinars),
      tracking: trakyo.source ? "Trakyo" : utm.source ? "UTM" : "Not tracked",
      vip: vipField ? c.customFields?.find((f) => f.id === vipField)?.value === "Yes" : undefined,
      attended: [...new Set((c.tags ?? []).map((t) => webinarOf(t, "attended")?.key).filter((k): k is string => !!k))],
      ...callOf(c),
    } satisfies Registrant;
  });
  return { registrants, tracksVip: !!vipField, tracksCalls };
}

type Fetched = { registrants: Registrant[]; tracksVip: boolean; tracksCalls: boolean; webinars: Webinar[]; fetchedAt: number };
const cache = new Map<string, { at: number; result: Promise<Fetched> }>();

/**
 * This client's webinar registrants (newest first) and every webinar tagged in GHL,
 * or null if they aren't connected to GHL. Cached for 5 minutes.
 */
export async function getWebinarRegistrants(clientId: string): Promise<Fetched | null> {
  const account = accountFor(clientId);
  if (!account?.locationId || !account.token) return null;
  const key = normalise(clientId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const at = Date.now();
  const result = Promise.all([fetchRegistrants(account), fetchWebinarTags(account).catch(() => [])]).then(([{ registrants, tracksVip, tracksCalls }, webinars]) => ({
    registrants,
    tracksVip,
    tracksCalls,
    webinars,
    fetchedAt: at,
  }));
  cache.set(key, { at, result });
  result.catch(() => cache.delete(key)); // don't keep failures
  return result;
}

// ── Sales performance ───────────────────────────────
// Every contact in the sub-account with the fields the sales team fills in (Payment Desk and the
// setters): Closer, Setter, Triager, Attendance, Call Outcome, Cash Collected, Agreed Total Investment.
// Calls come from the sales calendars (personal and follow-up calendars left out).

const SALES_TZ = "America/New_York";
const SALES_FIELDS = [
  "closer",
  "setter",
  "triager",
  "utm_source",
  "utm_medium",
  "attendance",
  "call_outcome",
  "cash_collected",
  "agreed_total_investment",
  "appointment_booked_date",
  "appointment_date",
  "call_date",
] as const;
type SalesField = (typeof SALES_FIELDS)[number];
const ALL_PAGE = 500;
const salesDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: SALES_TZ });
const isSalesCalendar = (name: string) => !/personal|follow/i.test(name);

type SalesCalls = { active?: string; cancelled?: string; actives: number; cancels: number };

/** Each contact's sales bookings: the latest that wasn't cancelled and the latest that was (ISO start times), and how many of each. */
async function fetchSalesCalls(account: Account): Promise<Map<string, SalesCalls>> {
  const { calendars } = await ghl<{
    calendars: { id: string; name: string }[];
  }>(account, `/calendars/?locationId=${account.locationId}`, {
    version: "2021-04-15",
  });
  const now = Date.now();
  const lists = await Promise.all(
    (calendars ?? [])
      .filter((c) => isSalesCalendar(c.name))
      .map((c) =>
        ghl<{ events?: (CalendarEvent & { startTime?: string })[] }>(
          account,
          `/calendars/events?locationId=${account.locationId}&calendarId=${c.id}&startTime=${now - BOOKINGS_BACK_MS}&endTime=${now + BOOKINGS_AHEAD_MS}`,
          { version: "2021-04-15" },
        ),
      ),
  );
  const calls = new Map<string, SalesCalls>();
  for (const e of lists.flatMap((l) => l.events ?? [])) {
    if (!e.contactId || !e.startTime || e.deleted) continue;
    const at = new Date(e.startTime).toISOString();
    const c = calls.get(e.contactId) ?? { actives: 0, cancels: 0 };
    if (e.appointmentStatus === "cancelled") {
      c.cancels++;
      if (at > (c.cancelled ?? "")) c.cancelled = at;
    } else {
      c.actives++;
      if (at > (c.active ?? "")) c.active = at;
    }
    calls.set(e.contactId, c);
  }
  return calls;
}

/** Every contact in the sub-account (up to 10,000), fetched 500 at a time in parallel. */
async function fetchAllContacts(account: Account): Promise<Contact[]> {
  const page = (n: number) =>
    ghl<{ contacts: Contact[]; total?: number }>(account, "/contacts/search", {
      method: "POST",
      body: {
        locationId: account.locationId,
        pageLimit: ALL_PAGE,
        page: n,
        sort: [{ field: "dateAdded", direction: "desc" }],
      },
    });
  const first = await page(1);
  const pages = Math.min(Math.ceil((first.total ?? 0) / ALL_PAGE), 20);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 2)));
  const byId = new Map<string, Contact>();
  for (const c of [first, ...rest].flatMap((p) => p.contacts ?? [])) byId.set(c.id, c);
  return [...byId.values()];
}

async function fetchSales(account: Account): Promise<SalesRow[]> {
  const [{ customFields }, calls, contacts] = await Promise.all([
    ghl<{ customFields: { id: string; fieldKey?: string }[] }>(account, `/locations/${account.locationId}/customFields`),
    fetchSalesCalls(account).catch(() => new Map<string, SalesCalls>()),
    fetchAllContacts(account),
  ]);
  const ids = Object.fromEntries(SALES_FIELDS.map((k) => [k, customFields.find((f) => f.fieldKey === `contact.${k}`)?.id])) as Record<
    SalesField,
    string | undefined
  >;
  const registrantTag = account.registrantTag ?? "webinar-registrant";
  const grouped = new Map<string, SalesRow>();
  const rows: SalesRow[] = [];
  for (const c of contacts) {
    const tags = (c.tags ?? []).map((t) => t.toLowerCase());
    const raw = (k: SalesField) => (ids[k] ? c.customFields?.find((f) => f.id === ids[k])?.value : undefined);
    const field = (k: SalesField) => text(raw(k));
    const amount = (k: SalesField) => {
      const v = Number(raw(k));
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    const closer = field("closer");
    if (tags.includes("test") || /\btest\b/i.test(closer ?? "")) continue; // test contacts (tag "test") and webhook tests
    const first = c.attributionSource ?? {};
    const lower = (s?: string) => s?.toLowerCase();
    const cal = calls.get(c.id);
    const attendance = field("attendance");
    // A booking that was cancelled and never rebooked is a cancellation; cancelled (or moved) and booked again is a reschedule.
    // Attended or No Show in the Attendance field wins over the calendar.
    const held = /^(attended|no show)$/i.test(attendance ?? "");
    const cancelled = !held && ((!!cal && !cal.actives) || /^cancel/i.test(attendance ?? ""));
    const rescheduled = !cancelled && ((!!cal && cal.actives > 0 && (cal.cancels > 0 || cal.actives > 1)) || /^resched/i.test(attendance ?? ""));
    const callAt = cal?.active ?? cal?.cancelled;
    // GHL date fields are midnight UTC: keep the day as it is.
    const fieldDay = (field("call_date") ?? field("appointment_date"))?.slice(0, 10);
    const row: SalesRow = {
      n: 1,
      added: salesDay(c.dateAdded),
      registrant: tags.includes(registrantTag) || undefined,
      closer,
      setter: field("setter"),
      triager: field("triager"),
      source: lower(field("utm_source") ?? text(first.utmSource)),
      medium: lower(field("utm_medium") ?? text(first.utmMedium)),
      callDay: callAt ? salesDay(callAt) : fieldDay,
      booked: !!cal || !!field("appointment_booked_date") || cancelled || undefined, // a cancelled call was booked first
      attendance,
      cancelled: cancelled || undefined,
      rescheduled: rescheduled || undefined,
      sold: /^sold$/i.test(field("call_outcome") ?? "") || undefined,
      cash: amount("cash_collected"),
      agreed: amount("agreed_total_investment"),
    };
    for (const k of Object.keys(row) as (keyof SalesRow)[]) if (row[k] === undefined) delete row[k];
    const hasCall = row.callDay || row.booked || row.cancelled || row.attendance || row.sold || row.cash || row.agreed;
    if (hasCall) {
      rows.push(row);
      continue;
    }
    const key = JSON.stringify(row);
    const same = grouped.get(key);
    if (same) same.n++;
    else grouped.set(key, row);
  }
  return [...rows, ...grouped.values()];
}

const salesCache = new Map<string, { at: number; result: Promise<{ rows: SalesRow[]; fetchedAt: number }> }>();

/** This client's contacts for the Sales performance report, or null if they aren't connected to GHL. Cached for 5 minutes. */
export async function getSales(clientId: string): Promise<{ rows: SalesRow[]; fetchedAt: number } | null> {
  const account = accountFor(clientId);
  if (!account?.locationId || !account.token) return null;
  const key = normalise(clientId);
  const hit = salesCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const at = Date.now();
  const result = fetchSales(account).then((rows) => ({ rows, fetchedAt: at }));
  salesCache.set(key, { at, result });
  result.catch(() => salesCache.delete(key));
  return result;
}
