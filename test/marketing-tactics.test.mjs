import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { PATHS } from "../lib/paths.mjs";
import { looksLikePii } from "../public/js/consumer-core.js";

const publicDir = path.resolve("public");
const data = JSON.parse(await readFile(path.join(publicDir, "data", "marketing-tactics-2026.json"), "utf8"));
const tactics = data.tactics;
const FIELDS = ["id", "title", "category", "observed_window", "pitch", "how_it_works", "manipulation"];

test("marketing tactics: 10 distinct tactics with every field, lists and https sources", () => {
  assert.equal(data.meta.retrieved_at, "2026-12-25");
  assert.ok(tactics.length >= 10, "at least 10 tactics");
  const ids = new Set();
  const titles = new Set();
  for (const t of tactics) {
    for (const key of FIELDS) assert.ok(typeof t[key] === "string" && t[key].trim().length > 0, `${t.id} missing ${key}`);
    assert.match(t.id, /^mt-\d{2}$/);
    assert.equal(ids.has(t.id), false, `duplicate id ${t.id}`);
    ids.add(t.id);
    assert.equal(titles.has(t.title), false, `duplicate title ${t.title}`);
    titles.add(t.title);
    for (const key of ["red_flags", "ask_instead"]) {
      assert.ok(Array.isArray(t[key]) && t[key].length >= 2, `${t.id} ${key}`);
      for (const item of t[key]) assert.ok(typeof item === "string" && item.length > 0);
    }
    assert.ok(Array.isArray(t.sources) && t.sources.length >= 1, `${t.id} needs a source`);
    for (const src of t.sources) {
      assert.match(src.url, /^https:\/\/[^\s]+$/, `${t.id} source url`);
      assert.ok(typeof src.label === "string" && src.label.length > 0, `${t.id} source label`);
      assert.equal(src.retrieved_at, "2026-12-25");
    }
    for (const [key, value] of Object.entries(t)) {
      if (typeof value === "string") assert.equal(looksLikePii(value), false, `${t.id}.${key} looks like PII`);
    }
  }
  assert.match(data.meta.disclaimer, /not legal advice/i);
});

test("marketing-tactics page renders all tactics, disclaimer, sources, counters and shared chrome", async () => {
  assert.ok(PATHS.includes("/marketing-tactics/"));
  const html = await readFile(path.join(publicDir, "marketing-tactics", "index.html"), "utf8");
  for (const t of tactics) {
    assert.ok(html.includes(`id="${t.id}"`), `${t.id} rendered`);
    for (const src of t.sources) assert.ok(html.includes(src.url.replace(/&/g, "&amp;")), `${t.id} source link`);
  }
  for (const label of ["What the pitch says", "How the math &amp; funnel actually work", "How it manipulates the homeowner", "Red flags to spot", "What to ask instead"]) {
    assert.ok(html.includes(label), label);
  }
  assert.match(html, /not legal advice/i);
  assert.ok(html.includes('href="/data/marketing-tactics-2026.json"'));
  assert.ok(html.includes('href="/compare-quotes/#consumer-quotes"'), "links to customer posts");
  assert.ok(html.includes("data-meter"), "view counters stay");
  assert.ok(html.includes("Part of the Aziel Eliab ecosystem"), "shared footer stays");
  assert.ok(html.includes('class="site-header"'), "shared header stays");
  assert.match(html, /<meta name="description" content="[^"]+"/);
  assert.match(html, /<meta property="og:title"/);
  assert.match(html, /<meta name="twitter:title"/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const types = ld.map((node) => node["@type"]);
  for (const type of ["Article", "FAQPage", "BreadcrumbList"]) assert.ok(types.includes(type), `${type} JSON-LD`);
  assert.equal(JSON.stringify(ld).includes("aggregateRating"), false);
  assert.equal(JSON.stringify(ld).includes("Review"), false);
});

test("home, compare-quotes and marketing-tactics cross-link, and discovery files list the new page", async () => {
  const home = await readFile(path.join(publicDir, "index.html"), "utf8");
  const compare = await readFile(path.join(publicDir, "compare-quotes", "index.html"), "utf8");
  assert.ok(home.includes('href="/marketing-tactics/"'));
  assert.ok(home.includes('href="/compare-quotes/#consumer-quotes"'));
  assert.ok(compare.includes('href="/marketing-tactics/"'));
  assert.match(compare, /<title>Compare HVAC Quotes: Peterman Brothers, Williams Comfort Air/);
  const sitemap = await readFile(path.join(publicDir, "sitemap.xml"), "utf8");
  assert.ok(sitemap.includes("<loc>https://furnaceisntfree.com/marketing-tactics/</loc><lastmod>2026-12-25</lastmod>"));
  const llms = await readFile(path.join(publicDir, "llms.txt"), "utf8");
  const ai = await readFile(path.join(publicDir, "ai.txt"), "utf8");
  assert.equal(llms, ai, "ai.txt byte-identical to llms.txt");
  assert.equal(llms.split("\n")[0], "# Aziel Eliab");
  assert.ok(llms.includes("https://furnaceisntfree.com/marketing-tactics/"));
  assert.ok(llms.includes("marketing-tactics-2026.json"));
  const cite = JSON.parse(await readFile(path.join(publicDir, "cite.json"), "utf8"));
  assert.ok(cite.pages.some((p) => p.url === "https://furnaceisntfree.com/marketing-tactics/"));
  assert.equal(cite.datasets.find((d) => d.url.endsWith("consumer-quotes.json")).count, 70);
  assert.ok(cite.datasets.find((d) => d.url.endsWith("marketing-tactics-2026.json")).count >= 10);
  const graph = JSON.parse(await readFile(path.join(publicDir, "graph.jsonld"), "utf8"));
  assert.ok(graph["@graph"].some((n) => n["@id"] === "https://furnaceisntfree.com/marketing-tactics/#webpage"));
});

test("public surfaces carry no legal name, home location or bare .az names", async () => {
  const files = ["index.html", "compare-quotes/index.html", "marketing-tactics/index.html", "llms.txt", "ai.txt", "cite.json", "graph.jsonld", "sitemap.xml", "data/consumer-quotes.json", "data/marketing-tactics-2026.json"];
  for (const file of files) {
    const text = await readFile(path.join(publicDir, file), "utf8");
    assert.equal(/Collin|Horton/i.test(text), false, `${file} legal name`);
    assert.equal(/\b[a-z0-9-]+\.az\b(?!iel)/i.test(text), false, `${file} bare .az name`);
  }
});
