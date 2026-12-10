// Pure helpers for the regional reference-price chart. No DOM access, so node tests can import this file.
export const JOB_LABELS = {
  furnace_replacement: "Furnace replacement",
  ac_replacement: "AC replacement",
  heat_pump: "Heat pump",
  full_system: "Full system / install",
  repair: "Repair / service call",
  tune_up: "Tune-up",
  inspection: "Inspection",
  membership: "Membership",
  duct_cleaning: "Duct cleaning"
};

export const SOURCE_LABELS = {
  coupon: "Coupon / promotion",
  advertised_price: "Advertised price",
  financing_offer: "Financing offer",
  membership_price: "Membership price",
  cost_guide: "Regional cost guide",
  news_guide: "News / local guide",
  customer_reported: "Customer-reported (post, review or complaint)"
};

export const KIND_LABELS = {
  price_range: "Price range",
  price_point: "Price",
  discount_usd: "$ off",
  monthly_payment: "Per month",
  percent_off: "% off"
};

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function monthOf(date) {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(date || ""));
  if (!m) return null;
  const n = Number(m[2]);
  return n >= 1 && n <= 12 ? { year: Number(m[1]), month: n, name: MONTHS[n - 1] } : null;
}

export function hasUsd(entry) {
  return entry.amount_kind !== "percent_off" && Number.isFinite(entry.low) && Number.isFinite(entry.high);
}

export const DEFAULT_KINDS = ["price_range", "price_point"];

/** Entries that can be drawn on the dollar axis for the chosen amount kinds. */
export function plottable(entry, kinds = DEFAULT_KINDS) {
  return hasUsd(entry) && kinds.includes(entry.amount_kind);
}

export function emptyFilters(maxCost) {
  return { region: "", state: "", company: "", job: "", month: "", year: "", source: "", minCost: 0, maxCost, kinds: [...DEFAULT_KINDS] };
}

/**
 * Table filter. Cost slider keeps entries whose [low, high] overlaps [minCost, maxCost].
 * Percent-off entries have no dollar amount, so they are hidden once the cost slider is narrowed.
 * Amount kinds only change what is drawn, not what the table lists.
 */
export function filterEntries(entries, f, fullMax = f.maxCost) {
  const narrowed = f.minCost > 0 || f.maxCost < fullMax;
  return entries.filter((e) => {
    if (f.region && e.region !== f.region) return false;
    if (f.state && e.state !== f.state) return false;
    if (f.company && e.company !== f.company) return false;
    if (f.job && e.job_type !== f.job) return false;
    if (f.source && e.source_type !== f.source) return false;
    if (f.month) {
      const m = monthOf(e.date);
      if (!m || String(m.month) !== String(f.month)) return false;
    }
    if (f.year) {
      const m = monthOf(e.date);
      if (!m || String(m.year) !== String(f.year)) return false;
    }
    if (!hasUsd(e)) return !narrowed;
    return e.high >= f.minCost && e.low <= f.maxCost;
  });
}

export function sortEntries(entries, by = "cost") {
  const copy = [...entries];
  const mid = (e) => (hasUsd(e) ? (e.low + e.high) / 2 : Number.POSITIVE_INFINITY);
  const cmp = {
    cost: (a, b) => mid(a) - mid(b),
    cost_desc: (a, b) => mid(b) - mid(a),
    company: (a, b) => a.company.localeCompare(b.company) || mid(a) - mid(b),
    date: (a, b) => String(b.date).localeCompare(String(a.date)) || mid(a) - mid(b),
    region: (a, b) => a.region.localeCompare(b.region) || a.state.localeCompare(b.state) || mid(a) - mid(b),
    job: (a, b) => a.job_type.localeCompare(b.job_type) || mid(a) - mid(b)
  }[by] || ((a, b) => mid(a) - mid(b));
  return copy.sort(cmp);
}

export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function summarize(entries) {
  const usd = entries.filter(hasUsd);
  const lows = usd.map((e) => e.low);
  const highs = usd.map((e) => e.high);
  return {
    count: entries.length,
    withDollarAmounts: usd.length,
    lowest: lows.length ? Math.min(...lows) : null,
    highest: highs.length ? Math.max(...highs) : null,
    medianMidpoint: median(usd.map((e) => (e.low + e.high) / 2))
  };
}

/** Map a dollar value to 0..1 on a linear or log axis. Log axes floor the domain at $1. */
export function makeScale(kind, min, max) {
  if (kind === "log") {
    const lo = Math.log10(Math.max(1, min));
    const hi = Math.log10(Math.max(2, max, min + 1));
    return (v) => Math.min(1, Math.max(0, (Math.log10(Math.max(1, v)) - lo) / (hi - lo || 1)));
  }
  const span = max - min || 1;
  return (v) => Math.min(1, Math.max(0, (v - min) / span));
}

export function niceTicks(kind, min, max) {
  if (kind === "log") {
    const out = [];
    for (let p = 0; p <= 6; p += 1) {
      for (const m of [1, 2, 5]) {
        const v = m * 10 ** p;
        if (v >= Math.max(1, min) && v <= max) out.push(v);
      }
    }
    return out.length ? out : [Math.max(1, min), max];
  }
  const span = Math.max(1, max - min);
  const rough = span / 6;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) || rough;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

export function money(value, kind) {
  if (!Number.isFinite(value)) return "";
  const text = value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
  return kind === "percent_off" ? `${text}%` : `$${text}`;
}

export function amountText(e) {
  if (e.amount_kind === "percent_off") return `${e.low}% off`;
  if (e.amount_kind === "discount_usd") return `${money(e.low)} off`;
  if (e.amount_kind === "monthly_payment") return `${money(e.low)}/month`;
  if (e.amount_kind === "price_range") return `${money(e.low)} to ${money(e.high)}${Number.isFinite(e.typical) ? ` (avg ${money(e.typical)})` : ""}`;
  return money(e.low);
}

export function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_COLUMNS = ["id", "company", "region", "state", "city", "job_type", "job_label", "source_type", "amount_kind", "low", "high", "typical", "date", "retrieved_at", "url"];

export function toCsv(entries) {
  return [CSV_COLUMNS.join(","), ...entries.map((e) => CSV_COLUMNS.map((c) => csvEscape(e[c])).join(","))].join("\n") + "\n";
}

export function uniqueSorted(entries, key) {
  return [...new Set(entries.map((e) => e[key]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}
