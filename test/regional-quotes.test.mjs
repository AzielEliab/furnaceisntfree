import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  JOB_LABELS, SOURCE_LABELS, KIND_LABELS, amountText, emptyFilters, filterEntries, hasUsd, makeScale, median,
  monthOf, niceTicks, plottable, sortEntries, summarize, toCsv
} from "../public/js/regional-core.js";

const publicDir = path.resolve("public");
const dataset = JSON.parse(await readFile(path.join(publicDir, "data", "regional-quotes-2026.json"), "utf8"));
const entries = dataset.entries;
const REGION_STATES = dataset.meta.regions;

test("regional dataset: every entry has the required fields, a 2026 date and an https source", () => {
  assert.ok(entries.length >= 40);
  const ids = new Set();
  for (const e of entries) {
    for (const key of ["id", "company", "company_type", "region", "state", "city", "job_type", "job_label", "source_type", "amount_kind", "date", "date_basis", "retrieved_at", "url"]) {
      assert.ok(typeof e[key] === "string" && e[key].length > 0, `${e.id} missing ${key}`);
    }
    assert.equal(ids.has(e.id), false, `duplicate id ${e.id}`);
    ids.add(e.id);
    assert.match(e.date, /^2026-\d{2}-\d{2}$/, `${e.id} date must be in 2026`);
    assert.match(e.retrieved_at, /^2026-\d{2}-\d{2}$/);
    assert.ok(monthOf(e.date), `${e.id} date must parse`);
    assert.match(e.url, /^https:\/\/[^\s]+$/, `${e.id} url`);
    assert.ok(e.date <= e.retrieved_at, `${e.id} date cannot be after retrieval`);
    assert.ok(Number.isFinite(e.low) && Number.isFinite(e.high) && e.low >= 0 && e.low <= e.high, `${e.id} amounts`);
    if (Number.isFinite(e.typical)) assert.ok(e.typical >= e.low && e.typical <= e.high, `${e.id} typical inside range`);
    assert.ok(JOB_LABELS[e.job_type], `${e.id} job_type ${e.job_type}`);
    assert.ok(SOURCE_LABELS[e.source_type], `${e.id} source_type ${e.source_type}`);
    assert.ok(KIND_LABELS[e.amount_kind], `${e.id} amount_kind ${e.amount_kind}`);
    assert.ok(REGION_STATES[e.region]?.includes(e.state), `${e.id} state ${e.state} not in region ${e.region}`);
    if (e.amount_kind === "price_point" || e.amount_kind === "discount_usd" || e.amount_kind === "monthly_payment" || e.amount_kind === "percent_off") {
      assert.equal(e.low, e.high, `${e.id} single-value kinds have low == high`);
    }
    if (e.company_type === "cost_guide") assert.ok(e.publisher, `${e.id} publisher`);
    // Company-page entries must point at the company's own domain; guides must not claim a company.
    if (e.company === "Peterman Brothers") assert.match(e.url, /^https:\/\/petermanhvac\.com\//);
    if (e.company === "Williams Comfort Air") assert.match(e.url, /^https:\/\/williamscomfortair\.com\//);
    if (e.company.startsWith("One Hour")) assert.match(e.url, /^https:\/\/www\.onehourheatandair\.com\//);
  }
});

test("regional dataset: the three named companies are present and gaps and the disclaimer are stated", () => {
  for (const company of ["Peterman Brothers", "Williams Comfort Air", "One Hour Heating & Air Conditioning"]) {
    assert.ok(entries.some((e) => e.company === company), company);
  }
  assert.ok(entries.some((e) => e.region === "Midwest") && entries.some((e) => e.region === "East Coast"));
  assert.match(dataset.meta.disclaimer, /not a quote/i);
  assert.ok(dataset.meta.gaps.length >= 3);
  assert.ok(dataset.meta.gaps.some((g) => /Peterman/.test(g) && /no fixed/i.test(g)));
  // Coupons must be typed as discounts, never as prices.
  for (const e of entries.filter((x) => x.source_type === "coupon" && /off/i.test(x.job_label))) {
    assert.ok(["discount_usd", "percent_off"].includes(e.amount_kind), `${e.id} coupon kind`);
  }
});

test("regional filters: region, state, company, job, month, source and cost range", () => {
  const fullMax = Math.ceil(Math.max(...entries.filter(hasUsd).map((e) => e.high)) / 1000) * 1000;
  const base = emptyFilters(fullMax);
  assert.equal(filterEntries(entries, base, fullMax).length, entries.length);
  const east = filterEntries(entries, { ...base, region: "East Coast" }, fullMax);
  assert.ok(east.length > 0 && east.every((e) => e.region === "East Coast"));
  const indiana = filterEntries(entries, { ...base, state: "IN" }, fullMax);
  assert.ok(indiana.every((e) => e.state === "IN"));
  const peterman = filterEntries(entries, { ...base, company: "Peterman Brothers" }, fullMax);
  assert.ok(peterman.length > 0 && peterman.every((e) => e.company === "Peterman Brothers"));
  const tune = filterEntries(entries, { ...base, job: "tune_up" }, fullMax);
  assert.ok(tune.length > 0 && tune.every((e) => e.job_type === "tune_up"));
  const july = filterEntries(entries, { ...base, month: "7" }, fullMax);
  assert.ok(july.length > 0 && july.every((e) => monthOf(e.date).month === 7));
  const guides = filterEntries(entries, { ...base, source: "cost_guide" }, fullMax);
  assert.ok(guides.every((e) => e.source_type === "cost_guide"));
  const mid = filterEntries(entries, { ...base, minCost: 4000, maxCost: 5000 }, fullMax);
  assert.ok(mid.length > 0);
  assert.ok(mid.every((e) => hasUsd(e) && e.high >= 4000 && e.low <= 5000), "overlap rule");
  assert.equal(mid.some((e) => e.amount_kind === "percent_off"), false, "percent entries drop out when the slider is narrowed");
  assert.equal(filterEntries(entries, { ...base, region: "Midwest", company: "Peterman Brothers", job: "furnace_replacement" }, fullMax).length, 0);
});

test("regional chart helpers: plottable kinds, scales, ticks, sorting and summary", () => {
  const range = entries.find((e) => e.amount_kind === "price_range");
  const coupon = entries.find((e) => e.amount_kind === "discount_usd");
  const pct = entries.find((e) => e.amount_kind === "percent_off");
  assert.equal(plottable(range), true);
  assert.equal(plottable(coupon), false);
  assert.equal(plottable(coupon, ["discount_usd"]), true);
  assert.equal(plottable(pct, ["percent_off", "discount_usd", "price_range"]), false);
  const lin = makeScale("linear", 0, 10000);
  assert.equal(lin(0), 0);
  assert.equal(lin(5000), 0.5);
  assert.equal(lin(20000), 1);
  const log = makeScale("log", 10, 10000);
  assert.ok(Math.abs(log(100) - 1 / 3) < 1e-9);
  assert.equal(log(5), 0);
  assert.deepEqual(niceTicks("linear", 0, 10000).slice(0, 3), [0, 2000, 4000]);
  assert.ok(niceTicks("log", 10, 10000).includes(1000));
  const sorted = sortEntries(entries.filter(hasUsd), "cost");
  for (let i = 1; i < sorted.length; i += 1) assert.ok((sorted[i - 1].low + sorted[i - 1].high) / 2 <= (sorted[i].low + sorted[i].high) / 2);
  assert.equal(median([1, 9, 5]), 5);
  assert.equal(median([1, 3]), 2);
  const s = summarize(entries);
  assert.equal(s.count, entries.length);
  assert.ok(s.lowest <= s.medianMidpoint && s.medianMidpoint <= s.highest);
  assert.equal(amountText({ amount_kind: "discount_usd", low: 1400, high: 1400 }), "$1,400 off");
  assert.equal(amountText({ amount_kind: "monthly_payment", low: 19.99, high: 19.99 }), "$19.99/month");
  assert.equal(amountText({ amount_kind: "price_range", low: 2818, high: 6462, typical: 4626 }), "$2,818 to $6,462 (avg $4,626)");
});

test("regional CSV export quotes commas and keeps the source url", () => {
  const csv = toCsv([{ id: "x", company: "A, B", region: "Midwest", state: "IN", city: 'C "q"', job_type: "repair", job_label: "j", source_type: "coupon", amount_kind: "discount_usd", low: 1, high: 1, date: "2026-01-02", retrieved_at: "2026-01-03", url: "https://example.com/" }]);
  const lines = csv.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('"A, B"') && lines[1].includes('"C ""q"""') && lines[1].endsWith("https://example.com/"));
});

test("compare-quotes page ships the regional chart with disclaimer, filters and a data link, with no external script", async () => {
  const html = await readFile(path.join(publicDir, "compare-quotes", "index.html"), "utf8");
  assert.match(html, /id="regional-quotes"/);
  assert.match(html, /public reference data, not a quote/i);
  for (const name of ["region", "state", "company", "job", "month", "source", "scale", "minCost", "maxCost"]) {
    assert.ok(html.includes(`data-rq="${name}"`), name);
  }
  assert.ok(html.includes('href="/data/regional-quotes-2026.json"'));
  assert.ok(html.includes("Part of the Aziel Eliab ecosystem"));
  assert.ok(html.includes("data-meter"), "view counters stay on the page");
  assert.equal(/<script[^>]+src="https?:/i.test(html), false, "no external scripts");
  for (const file of ["regional-core.js", "regional-quotes.js"]) {
    const js = await readFile(path.join(publicDir, "js", file), "utf8");
    assert.equal(/https?:\/\/(cdn|unpkg|cdnjs|ajax)/i.test(js), false, `${file} must not use a CDN`);
  }
  const ui = await readFile(path.join(publicDir, "js", "ui.js"), "utf8");
  assert.ok(ui.includes("/js/regional-quotes.js"));
});
