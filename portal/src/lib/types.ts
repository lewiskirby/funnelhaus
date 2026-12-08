// Shapes of the records the portal reads from Notion.
// Each type mirrors one of the master databases in the portal brief.

export type TaskStatus = "Not Started" | "In Progress" | "Complete";

export type ClientIcon = { type: "emoji"; value: string } | { type: "image"; url: string };

export interface Client {
  id: string;
  name: string;
  icon?: ClientIcon;
  contactFirstName: string;
  contactEmails: string[];
  status: "Onboarding" | "Active" | "Inactive";
  rawStatus?: string; // the exact Notion Status, e.g. "No Status"
  portalEnabled: boolean;
  // Folder links shown in the Resources card.
  driveFolderUrl?: string; // Client Database → "Google Drive Folder"
  assetFolderUrl?: string; // Client Database → "Asset upload folder"
}

// A person who can sign in to a client's portal (Portal Users database).
export interface PortalUser {
  id: string;
  name: string;
  email: string;
  clientId: string;
  active: boolean;
  role: "Client" | "FunnelHaus team"; // FunnelHaus team members see every client and have no clientId
  addedBy?: string; // "Onboarding form" | "FunnelHaus" | "Client"
  lastSignedIn?: string; // ISO date-time
}

// A task from the Client Tasks database. Only these fields are read; SOP stays in Notion.
export interface Task {
  id: string;
  name: string;
  status: TaskStatus;
  icon?: string; // the task page's emoji
  clientResponse?: string;
  priority?: string; // Priority Group, e.g. "Priority Group 1"
}

export interface TaskRecord extends Task {
  clientId: string;
  templateId?: string; // Task Templates page this task was created from
}

// An ad from the Ad Creatives database, as a client sees it on their Ads board.
// An Ad Creatives Status in Notion, e.g. "Ready to film". The board's columns are
// read from the database, so this is whatever statuses it has (minus Rejected and Unused).
export type AdStage = string;
export interface AdCreative {
  id: string;
  name: string; // "Ad ID" in Notion
  stage: AdStage;
  format?: string;
  lengthSeconds?: string;
  due?: string; // ISO date
  driveUrl?: string;
}

// A row in Organic Content: an Instagram reel, carousel, story or image post.
export interface ContentPost {
  id: string;
  name: string;
  stage: string; // Status in Notion
  postType?: string; // Reel, Carousel, Story, Single image
  format?: string; // Talking head, B-roll…
  funnelStage?: string; // Top, Middle, Bottom
  cta?: string; // None, Comment keyword, DM keyword, Link in bio, Follow
  ctaKeyword?: string;
  due?: string; // ISO date
  fileUrl?: string;
  inspirationUrl?: string;
}

/** A resource from "Resources to Use in Conversations" that a post's keyword sends. */
export interface Freebie {
  name: string;
  url?: string;
}

// An entry in the Client Events database (webinars, calls, launches…).
export interface ClientEvent {
  id: string;
  name: string;
  start: string; // ISO date, or date-time with the offset it was set in
  end?: string;
  allDay: boolean;
  links?: RichText[]; // "Client links", e.g. the webinar or Zoom links
  editable?: boolean; // linked to this client only, so they may edit or delete it
}

// A milestone or event from the Project Management Tracker, on the client's launch calendar.
// Only rows with Milestone or Event ticked are shown, and only these fields leave the server.
export interface LaunchTask {
  id: string;
  title: string;
  start: string; // YYYY-MM-DD, the day it was set on
  end?: string; // YYYY-MM-DD, for items that run over several days
  time?: string; // e.g. "20:00 GMT-4", the clock time it was set in
  done: boolean;
  milestone: boolean;
  event: boolean;
  icon?: ClientIcon; // the page's icon in Notion
  links?: RichText[]; // "Client links", e.g. registration or Zoom links
  posted?: boolean; // milestones only: "Posted" ticked, confirmed by the client
  hasContent?: boolean; // milestones only, on the calendar: the page has a body or Client links
}

// One top-level block of a milestone page in the portal's editor. Text blocks
// can be edited; everything else (images, tables, sub-pages) stays as it is.
export type EditableBlock =
  | { id: string; kind: "text"; type: string; text: string; formatted: boolean; hasChildren: boolean }
  | { id: string; kind: "locked"; label: string };

export type BlockEdits = {
  updates: { id: string; from: string; text: string }[]; // `from`: the text when the editor opened
  inserts: { after: string | null; texts: string[] }[]; // new paragraphs after a block (null: at the start)
  deletes: { id: string; from: string }[];
};

// A webinar registrant from the client's GoHighLevel, reduced to what the Results page needs.
// No names, emails or phone numbers ever leave the server.
export interface Registrant {
  addedAt: string; // ISO date-time they were added to GHL
  webinars: { key: string; label: string }[]; // from tags like "14oct2026-registered" or "14-october-2026-webinar"
  source?: string; // Trakyo source, or utm_source when Trakyo has none
  ad?: string; // the ad's name for people who came from an ad (Trakyo, or the Meta ad id in utm_content)
  content?: string; // Trakyo content (post, ad or video), or utm_content / utm_campaign
  lastTouch?: string; // Trakyo last touch, "Instagram · IG BIO → Register"
  // How they signed up for one webinar, from the UTMs on a link made for it (utm_campaign "261129_webinar").
  // For that webinar (and under "All webinars") it wins over the first touch above, so someone who first came
  // from Instagram but registered again from an email counts as Email.
  registration?: { webinar: string; source: string; content?: string };
  tracking: "Trakyo" | "UTM" | "Not tracked";
  vip?: boolean; // bought the VIP upgrade (GHL field "VIP Ticket Purchased" = Yes); undefined if the client has no such field
  attended: string[]; // webinar days (YYYY-MM-DD) they attended, from tags like "14oct2026-attended"
  callBooked: boolean; // booked a call: on the GHL calendar, or a call field (Appointment Booked Date, Call Date, Closer...) is filled in
  callBookedOn?: string; // YYYY-MM-DD the call was booked (calendar) or from the call's date fields; undefined if no day is known
}

// One ad's Meta spend on one ad-account day, in the client's currency (see meta.ts).
export interface SpendRow {
  day: string; // YYYY-MM-DD
  campaign: string; // Meta campaign name, as Trakyo shows it for ad clicks
  ad: string; // Meta ad name, matching the registrants' Ad value
  amount: number; // spend in the client's currency
  impressions: number;
  linkClicks: number; // Meta's inline link clicks
  lpv: number; // landing page views
}

// Page content from Notion, reduced to what the portal renders.
export interface RichText {
  text: string;
  href?: string;
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
  underline?: boolean;
  code?: boolean;
}

export type ContentBlock =
  | {
      type: "paragraph" | "heading_1" | "heading_2" | "heading_3" | "quote" | "bulleted_list_item" | "numbered_list_item" | "toggle";
      text: RichText[];
      children?: ContentBlock[];
    }
  | { type: "to_do"; text: RichText[]; checked: boolean; children?: ContentBlock[] }
  | { type: "callout"; text: RichText[]; icon?: string; children?: ContentBlock[] }
  | { type: "code"; text: RichText[]; language?: string }
  | { type: "divider" }
  | { type: "image"; url: string; caption: RichText[] }
  | { type: "media"; url: string; caption: RichText[] }
  | { type: "subpage"; id: string; title: string; flag?: string } // `flag`: a translated version, e.g. "🇩🇪"
  | { type: "translation"; flag: string; label: string; blocks: ContentBlock[] }
  | TableBlock;

// A Notion table. A header cell reading "Your Answer" makes that column fillable
// by the client; `index` is the table's position on the page, used to save answers.
export interface TableBlock {
  type: "table";
  index: number;
  header: boolean;
  answerColumn?: number;
  rows: RichText[][][]; // rows → cells → text
  rowIds?: string[]; // Notion block ids; server-only, never passed to the browser
}

// One contact (or several identical ones, `n`) for the Sales performance report, from GHL (see ghl.ts).
// Days are in the sales team's time zone (America/New_York). Only team names and UTMs leave the server.
export interface SalesRow {
  n: number; // contacts with exactly these values (leads with no call are grouped)
  added: string; // YYYY-MM-DD the contact was added to GHL
  registrant?: boolean; // has the webinar-registrant tag
  closer?: string;
  setter?: string;
  triager?: string;
  source?: string; // utm_source, lower case
  medium?: string; // utm_medium, lower case
  callDay?: string; // YYYY-MM-DD of their (latest) sales call
  booked?: boolean; // booked a sales call on a sales calendar (even if later cancelled), or Appointment Booked Date is filled in
  attendance?: string; // "Attended", "No Show", "Cancelled", "Rescheduled"
  cancelled?: boolean; // every booking was cancelled and none rebooked (calendar), or Attendance = Cancelled
  rescheduled?: boolean; // cancelled or moved a booking and booked again (calendar), or Attendance = Rescheduled
  sold?: boolean; // Call Outcome = Sold
  cash?: number; // Cash Collected
  agreed?: number; // Agreed Total Investment
}
