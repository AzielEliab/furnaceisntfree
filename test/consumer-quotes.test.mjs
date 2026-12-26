import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { POST_TYPES, chartDate, consumerToChartEntries, dateText, filterConsumer, hasAmount, looksLikePii, sortConsumer } from "../public/js/consumer-core.js";
import { JOB_LABELS, SOURCE_LABELS, filterEntries, emptyFilters } from "../public/js/regional-core.js";

const publicDir = path.resolve("public");
const data = JSON.parse(await readFile(path.join(publicDir, "data", "consumer-quotes.json"), "utf8"));
const entries = data.entries;
const COMPANIES = ["Peterman Brothers", "Williams Comfort Air", "One Hour Heating & Air Conditioning"];
const PLATFORMS = ["Reddit", "BBB complaint", "Angi review", "Nextdoor post"];

test("consumer quotes: schema, ids, dates and https sources", () => {
  assert.ok(entries.length > 0 && entries.length === 70, "between 1 and 70 entries");
  const ids = new Set();
  for (const e of entries) {
    for (const key of ["id", "company", "region", "state", "city", "job_type", "job_label", "type", "excerpt", "post_date", "date_precision", "date_basis", "platform", "author", "url", "retrieved_at", "amount_text"]) {
      assert.ok(typeof e[key] === "string" && e[key].length > 0, `${e.id} missing ${key}`);
    }
    assert.match(e.id, /^cq-\d{3}$/);
    assert.equal(ids.has(e.id), false, `duplicate id ${e.id}`);
    ids.add(e.id);
    assert.ok(COMPANIES.includes(e.company), `${e.id} company`);
    assert.ok(PLATFORMS.includes(e.platform), `${e.id} platform`);
    assert.ok(POST_TYPES[e.type], `${e.id} type`);
    assert.ok(JOB_LABELS[e.job_type], `${e.id} job_type ${e.job_type}`);
    assert.ok(data.meta.regions[e.region]?.includes(e.state), `${e.id} state ${e.state} not in ${e.region}`);
    assert.ok(["day", "month", "estimated"].includes(e.date_precision), `${e.id} precision`);
    assert.match(e.post_date, e.date_precision === "month" ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/, `${e.id} post_date`);
    assert.ok(chartDate(e.post_date) <= e.retrieved_at, `${e.id} posted before retrieval`);
    assert.match(e.retrieved_at, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(e.url, /^https:\/\/[^\s]+$/, `${e.id} url`);
    if (e.archive_url) assert.match(e.archive_url, /^https:\/\/[^\s]+$/, `${e.id} archive_url`);
    if (e.platform === "Reddit") assert.match(e.url, /^https:\/\/www\.reddit\.com\/r\/[^/]+\/comments\//, `${e.id} reddit permalink`);
    if (e.platform === "BBB complaint") assert.match(e.url, /^https:\/\/www\.bbb\.org\/us\/.+\/complaints(\?page=\d+)?#\d+_\d+_\d+$/, `${e.id} bbb permalink`);
    if (e.platform === "Angi review") assert.match(e.url, /^https:\/\/www\.angi\.com\/companylist\//, `${e.id} angi url`);
    if (e.low === null || e.high === null) {
      assert.equal(e.low, null); assert.equal(e.high, null);
    } else {
      assert.ok(hasAmount(e) && e.low > 0, `${e.id} amounts`);
    }
    const words = e.excerpt.replace(/[“”"…]/g, " ").trim().split(/\s+/).length;
    assert.ok(words <= 45, `${e.id} excerpt is ${words} words`);
  }
});

test("consumer quotes: no personal data in any field", () => {
  for (const e of entries) {
    for (const [key, value] of Object.entries(e)) {
      if (typeof value !== "string" || key === "url" || key === "archive_url" || key === "screenshot") continue;
      assert.equal(looksLikePii(value), false, `${e.id}.${key} looks like it holds a phone number or email`);
    }
    // Only pseudonymous handles: Reddit u/ names, or a generic label.
    assert.ok(/^u\/[A-Za-z0-9_-]+$/.test(e.author) || /^(Original poster \(Reddit\)|BBB complainant|Angi reviewer|Nextdoor neighbor)/.test(e.author), `${e.id} author label`);
    for (const banned of ["email", "phone", "address", "full_name", "name"]) assert.equal(banned in e, false, `${e.id} must not carry ${banned}`);
  }
  assert.equal(looksLikePii("call 317-555-0100"), true);
  assert.equal(looksLikePii("mail me at someone@example.com"), true);
  assert.equal(looksLikePii("quoted $13,000-$15,000 for 1400 sq ft"), false);
});

test("consumer quotes: screenshots exist, are small images, and are listed with size", () => {
  const withShots = entries.filter((e) => e.screenshot);
  assert.ok(withShots.length > 0);
  for (const e of withShots) {
    assert.match(e.screenshot, /^\/img\/consumer-quotes\/cq-\d{3}\.(png|webp)$/);
    assert.ok(e.screenshot.includes(e.id), `${e.id} screenshot name`);
    const file = path.join(publicDir, e.screenshot);
    assert.ok(existsSync(file), `${file} exists`);
    assert.ok(statSync(file).size < 220 * 1024, `${file} under about 200 KB`);
    assert.ok(Number.isInteger(e.screenshot_width) && Number.isInteger(e.screenshot_height), `${e.id} image size`);
  }
  for (const e of entries.filter((x) => !x.screenshot)) assert.ok(e.screenshot_note, `${e.id} says why there is no screenshot`);
});

test("consumer quotes: all three companies, a disclaimer, and the blocked sources are stated", () => {
  for (const c of COMPANIES) assert.ok(entries.some((e) => e.company === c), c);
  assert.match(data.meta.disclaimer, /not verified/i);
  assert.match(data.meta.disclaimer, /dispute/i);
  assert.ok(Array.isArray(data.meta.sources_not_read) && data.meta.sources_not_read.length > 0);
  assert.equal(data.meta.count, entries.length);
});

test("consumer quotes feed the regional chart as customer_reported rows", () => {
  const rows = consumerToChartEntries(data);
  assert.equal(rows.length, entries.filter(hasAmount).length);
  for (const r of rows) {
    assert.equal(r.source_type, "customer_reported");
    assert.ok(SOURCE_LABELS[r.source_type]);
    assert.ok(["price_point", "price_range"].includes(r.amount_kind));
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
  }
  const fullMax = Math.ceil(Math.max(...rows.map((r) => r.high)) / 1000) * 1000;
  const base = emptyFilters(fullMax);
  const onlyCustomer = filterEntries(rows, { ...base, source: "customer_reported" }, fullMax);
  assert.equal(onlyCustomer.length, rows.length);
  const y2026 = filterEntries(rows, { ...base, year: "2026" }, fullMax);
  assert.ok(y2026.every((r) => r.date.startsWith("2026")));
  const peterman = filterEntries(rows, { ...base, company: "Peterman Brothers" }, fullMax);
  assert.ok(peterman.length > 0 && peterman.every((r) => r.company === "Peterman Brothers"));
  const midwest = filterEntries(rows, { ...base, region: "Midwest", minCost: 10000, maxCost: fullMax }, fullMax);
  assert.ok(midwest.every((r) => r.region === "Midwest" && r.high >= 10000));
});

test("consumer helpers: filters, sorting and date labels", () => {
  assert.equal(chartDate("2026-02"), "2026-02-01");
  assert.equal(chartDate("2024-12-24"), "2024-12-24");
  assert.equal(chartDate("bad"), "");
  assert.equal(dateText({ post_date: "2023-02", date_precision: "month" }), "February 2023");
  assert.equal(dateText({ post_date: "2026-02-19", date_precision: "estimated" }), "about 2026-02-19");
  const complaints = filterConsumer(entries, { type: "complaint" });
  assert.ok(complaints.length > 0 && complaints.every((e) => e.type === "complaint"));
  const withAmount = filterConsumer(entries, { withAmount: true });
  assert.ok(withAmount.every(hasAmount));
  const sorted = sortConsumer(entries, "date");
  for (let i = 1; i < sorted.length; i += 1) assert.ok(chartDate(sorted[i - 1].post_date) >= chartDate(sorted[i].post_date));
});

test("compare-quotes page renders the customer section with disclaimer, cards, sources and counters", async () => {
  const html = await readFile(path.join(publicDir, "compare-quotes", "index.html"), "utf8");
  assert.match(html, /id="consumer-quotes"/);
  assert.match(html, /not verified by furnaceisntfree\.com/i);
  assert.match(html, /may dispute/i);
  assert.ok(html.includes('href="/data/consumer-quotes.json"'));
  for (const e of entries) {
    assert.ok(html.includes(`id="${e.id}"`), `${e.id} card`);
    assert.ok(html.includes(e.url.replace(/&/g, "&amp;")), `${e.id} source link`);
  }
  assert.ok(html.includes("data-meter"), "view counters stay");
  assert.ok(html.includes("Part of the Aziel Eliab ecosystem"), "shared footer stays");
  assert.ok(html.includes('data-rq="year"'));
  const ui = await readFile(path.join(publicDir, "js", "ui.js"), "utf8");
  assert.ok(ui.includes("/js/consumer-quotes.js"));
});

test("consumer quotes: 70 posts, cq-001 to cq-070, and no repeated excerpt", () => {
  assert.equal(entries.length, 70);
  const ids = entries.map((e) => e.id).sort();
  assert.deepEqual(ids, Array.from({ length: 70 }, (_, i) => `cq-${String(i + 1).padStart(3, "0")}`));
  const excerpts = new Set(entries.map((e) => e.excerpt.trim().toLowerCase()));
  assert.equal(excerpts.size, entries.length, "excerpts are distinct posts");
  const added = entries.filter((e) => e.id >= "cq-051");
  assert.equal(added.length, 20);
  for (const e of added) assert.equal(e.retrieved_at, "2026-12-25", `${e.id} retrieved_at`);
});
