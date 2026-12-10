// Pure helpers for customer-reported quotes. No DOM access, so node tests can import this file.
// Data: /data/consumer-quotes.json. Each entry is one public post quoted for commentary, with a citation.

export const POST_TYPES = {
  quote: "Quote / estimate",
  complaint: "Complaint",
  question: "Question",
  praise: "Praise"
};

export const CUSTOMER_SOURCE = "customer_reported";

/** "2024-12-24" or "2026-02" → "YYYY-MM-DD" for sorting and month filters (month-only dates use day 01). */
export function chartDate(postDate) {
  const s = String(postDate || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  return "";
}

export function hasAmount(entry) {
  return Number.isFinite(entry.low) && Number.isFinite(entry.high) && entry.low <= entry.high;
}

/** Human label for the post date that says how exact it is. */
export function dateText(entry) {
  if (entry.date_precision === "month") {
    const [y, m] = String(entry.post_date).split("-");
    const name = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(m) - 1];
    return `${name} ${y}`;
  }
  if (entry.date_precision === "estimated") return `about ${entry.post_date}`;
  return entry.post_date;
}

/**
 * Turn customer-reported entries into rows the regional chart understands.
 * Only entries with a dollar amount are returned. Their source_type is "customer_reported".
 */
export function consumerToChartEntries(data) {
  const out = [];
  for (const e of data?.entries || []) {
    if (!hasAmount(e)) continue;
    out.push({
      id: e.id,
      company: e.company,
      company_type: "contractor",
      region: e.region,
      state: e.state,
      city: e.city,
      job_type: e.job_type,
      job_label: `${e.job_label} (${POST_TYPES[e.type] || e.type}, ${e.platform})`,
      source_type: CUSTOMER_SOURCE,
      amount_kind: e.low === e.high ? "price_point" : "price_range",
      low: e.low,
      high: e.high,
      typical: null,
      date: chartDate(e.post_date),
      date_basis: e.date_basis,
      retrieved_at: e.retrieved_at,
      url: e.url,
      notes: `Customer-reported, not verified. ${e.amount_text}.`,
      included: null,
      conditions: null
    });
  }
  return out;
}

export function filterConsumer(entries, f = {}) {
  return entries.filter((e) => {
    if (f.company && e.company !== f.company) return false;
    if (f.type && e.type !== f.type) return false;
    if (f.platform && e.platform !== f.platform) return false;
    if (f.region && e.region !== f.region) return false;
    if (f.year && String(chartDate(e.post_date)).slice(0, 4) !== String(f.year)) return false;
    if (f.withAmount && !hasAmount(e)) return false;
    return true;
  });
}

export function sortConsumer(entries, by = "date") {
  const copy = [...entries];
  const mid = (e) => (hasAmount(e) ? (e.low + e.high) / 2 : -1);
  const cmp = {
    date: (a, b) => chartDate(b.post_date).localeCompare(chartDate(a.post_date)),
    amount: (a, b) => mid(b) - mid(a),
    company: (a, b) => a.company.localeCompare(b.company) || chartDate(b.post_date).localeCompare(chartDate(a.post_date))
  }[by] || (() => 0);
  return copy.sort(cmp);
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;

/** True when a string looks like it carries an email address or a phone number. */
export function looksLikePii(text) {
  return EMAIL.test(String(text || "")) || PHONE.test(String(text || ""));
}
