import "server-only";
import { ghlLocationId } from "./ghl";
import { getSession } from "./session";

type Quote = { line_id: number; quote: string; label?: string };
export type CallInsight = {
  recording_id: string;
  call_number: number | null;
  rep: string;
  prospect_name: string;
  scheduled_start: string | null;
  share_url: string | null;
  attendance: string;
  outcome: string | null;
  offer: string | null;
  llm_status: string;
  summary: string | null;
  mistakes: string | null;
  desires: string[];
  pains: string[];
  objections: string[];
  desire_quotes: Quote[];
  pain_quotes: Quote[];
  business_model_quotes: Quote[];
  coach_investment_quotes: Quote[];
  confirmed_tags: { kind: string; label: string }[];
  review_candidates: { kind: string; label: string }[];
};

export type SalesCallInsights = {
  calls: CallInsight[];
  journeys: { prospect_id: string; prospect_name: string; latest_dated_outcome: string | null; calls: CallInsight[] }[];
  totals: { calls: number; attended: number; analyzed: number; sold: number; no_shows: number; missing_recordings: number; pending: number; errors: number; prospects: number; initial_calls: number; follow_up_calls: number; unsequenced_calls: number; recordings: number; close_rate: number | null; show_up_rate: number | null };
  coverage: { attended: number; analyzed: number };
  facets: { reps: string[]; offers: string[]; outcomes: string[] };
  rankings: Record<"desires" | "pains" | "objections", { label: string; count: number }[]>;
  undated_reports: number;
};

const TCS_LOCATION = "WgeDf11I8yBah6LRzZL1";

export async function canViewSalesInsights(clientId: string) {
  if (ghlLocationId(clientId) !== TCS_LOCATION) return false;
  const session = await getSession();
  const authorizedUsers = (process.env.SALES_INSIGHTS_PORTAL_USER_IDS || "")
    .split(",").map((id) => id.trim()).filter(Boolean);
  if (!session || session.client?.id !== clientId) return false;
  if (session.user) return authorizedUsers.includes(session.user.id);
  return session.isAdmin && process.env.SALES_INSIGHTS_ALLOW_SHARED_ADMIN === "true";
}

export async function getSalesCallInsights(clientId: string, filters: URLSearchParams): Promise<SalesCallInsights> {
  if (!await canViewSalesInsights(clientId)) throw new Error("Unexpected Sales Call Insights client");
  const origin = process.env.SALES_INSIGHTS_API_ORIGIN;
  const token = process.env.SALES_INSIGHTS_PORTAL_TOKEN;
  if (!origin || !token || token.length < 32) throw new Error("Sales Call Insights is not configured");
  const server = new URL(origin);
  if (server.protocol !== "https:" || server.username || server.password ||
      server.pathname !== "/" || server.search || server.hash) {
    throw new Error("Invalid Sales Call Insights service origin");
  }
  const url = new URL("/api/sales-intelligence", server);
  url.search = filters.toString();
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, "x-tcs-location": TCS_LOCATION },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Sales Call Insights service is unavailable");
  return response.json();
}
