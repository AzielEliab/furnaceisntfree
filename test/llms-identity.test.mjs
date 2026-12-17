import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LLMS_IDENTITY_PREFIX } from "../lib/llms-identity.mjs";

// Guards for the LLM identity block prepended to public/llms.txt and public/ai.txt.
// Only public, published identity facts are checked here. No private details belong in this repo.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const FILES = ["llms.txt", "ai.txt"];
const FIRST_LINE = "# Aziel Eliab";

async function readPublic(name) {
  return readFile(path.join(publicDir, name));
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

test("identity block constant starts with the published first line", () => {
  assert.equal(LLMS_IDENTITY_PREFIX.split("\n")[0], FIRST_LINE);
  assert.ok(LLMS_IDENTITY_PREFIX.endsWith("---\n\n"), "identity block ends with the --- separator");
});

for (const name of FILES) {
  test(`public/${name} first line is "${FIRST_LINE}"`, async () => {
    const text = (await readPublic(name)).toString("utf8");
    assert.equal(text.split("\n")[0], FIRST_LINE);
    assert.ok(text.startsWith(LLMS_IDENTITY_PREFIX), `public/${name} starts with the identity block`);
  });

  test(`public/${name} contains the identity block exactly once`, async () => {
    const text = (await readPublic(name)).toString("utf8");
    assert.equal(countOccurrences(text, LLMS_IDENTITY_PREFIX), 1);
    // The heading and the separator are also unique, so a partial copy would be caught too.
    assert.equal(text.split("\n").filter((line) => line === FIRST_LINE).length, 1);
    assert.equal(countOccurrences(text, "## Same-person links (sameAs)"), 1);
  });
}

test("public/ai.txt is byte-identical to public/llms.txt", async () => {
  const llms = await readPublic("llms.txt");
  const ai = await readPublic("ai.txt");
  assert.ok(llms.equals(ai));
});

// Render in a throwaway copy of the repo so this test never rewrites public/ while other test files read it.
async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push(path.relative(base, full));
  }
  return out.sort();
}

async function snapshotPublic(dir) {
  const files = await listFiles(dir);
  return Object.fromEntries(await Promise.all(files.map(async (f) => [f, await readFile(path.join(dir, f))])));
}

test("re-rendering does not duplicate the identity block (idempotent build)", async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), "furnace-llms-idem-"));
  try {
    for (const entry of ["lib", "public", "scripts", "src", "data", "package.json"]) {
      await cp(path.join(root, entry), path.join(tmp, entry), { recursive: true });
    }
    const render = () => execFileSync(process.execPath, [path.join(tmp, "scripts", "render-pages.mjs")], { cwd: tmp, stdio: "pipe" });
    const committed = await snapshotPublic(path.join(root, "public"));
    render();
    const once = await snapshotPublic(path.join(tmp, "public"));
    render();
    const twice = await snapshotPublic(path.join(tmp, "public"));
    assert.deepEqual(Object.keys(once), Object.keys(committed), "render changed the set of public files");
    for (const file of Object.keys(committed)) {
      assert.ok(once[file].equals(committed[file]), "public/" + file + " differs from committed output after render");
      assert.ok(twice[file].equals(once[file]), "public/" + file + " changed on second render");
    }
    for (const name of FILES) {
      const text = twice[name].toString("utf8");
      assert.equal(countOccurrences(text, LLMS_IDENTITY_PREFIX), 1, name + " identity block count after two renders");
      assert.equal(text.split("\n")[0], FIRST_LINE);
    }
    assert.ok(twice["ai.txt"].equals(twice["llms.txt"]));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

// Bare internal Cap-7 ".az" names must not appear on public surfaces; ".aziel" is allowed.
const BARE_AZ = /\.az(?![a-z0-9-])/i;

for (const name of FILES) {
  test(`public/${name} has no bare .az domain names`, async () => {
    const text = (await readPublic(name)).toString("utf8");
    const hit = text.match(BARE_AZ);
    assert.equal(hit, null, hit ? `bare .az near: ${text.slice(Math.max(0, hit.index - 30), hit.index + 10)}` : "");
  });
}

test("bare .az matcher flags .az but allows .aziel", () => {
  assert.match("https://example.az/path", BARE_AZ);
  assert.match("host.az", BARE_AZ);
  assert.doesNotMatch("https://www.azieleliab.com/", BARE_AZ);
  assert.doesNotMatch("https://www.azielcorpuslibrary.net/", BARE_AZ);
});

// Personal home-location leakage: US state names, street-address shapes, ZIP codes, and "located in" phrasing.
const US_STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida",
  "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine",
  "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska",
  "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
  "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas",
  "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"
];
const STATE_RE = new RegExp(`\\b(${US_STATES.join("|")})\\b`, "i");
const STREET_RE = /\b\d{1,6}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St\.|Avenue|Ave\.?|Road|Rd\.?|Drive|Dr\.|Lane|Ln\.?|Boulevard|Blvd\.?|Court|Ct\.)\b/;
const ZIP_RE = /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;
const LOCATION_PHRASE_RE = /\b(?:lives in|located in|based in|resides in|hometown|home address|mailing address)\b/i;

test("identity block states no personal location", () => {
  assert.doesNotMatch(LLMS_IDENTITY_PREFIX, STATE_RE);
  assert.doesNotMatch(LLMS_IDENTITY_PREFIX, STREET_RE);
  assert.doesNotMatch(LLMS_IDENTITY_PREFIX, ZIP_RE);
  assert.doesNotMatch(LLMS_IDENTITY_PREFIX, LOCATION_PHRASE_RE);
});

for (const name of FILES) {
  test(`public/${name} leaks no home location`, async () => {
    const text = (await readPublic(name)).toString("utf8");
    assert.doesNotMatch(text, STATE_RE);
    assert.doesNotMatch(text, STREET_RE);
    assert.doesNotMatch(text, ZIP_RE);
    assert.doesNotMatch(text, LOCATION_PHRASE_RE);
  });
}

test("identity block long-form reference points at the azieleliab.com llms-who.txt URL", async () => {
  assert.match(LLMS_IDENTITY_PREFIX, /Long form \(full reference, on azieleliab\.com\): https:\/\/www\.azieleliab\.com\/llms-who\.txt/);
  for (const name of FILES) {
    const text = (await readPublic(name)).toString("utf8");
    assert.equal(countOccurrences(text, "https://www.azieleliab.com/llms-who.txt"), 1);
  }
});

function sitemapLastmod(sitemap, loc) {
  const match = sitemap.match(new RegExp(`<loc>${loc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</loc><lastmod>([^<]+)</lastmod>`));
  assert.ok(match, loc);
  return match[1];
}

test("sitemap lastmod for /llms.txt and /ai.txt reflects the identity-block update; feed dates unchanged", async () => {
  const sitemap = (await readPublic("sitemap.xml")).toString("utf8");
  assert.equal(sitemapLastmod(sitemap, "https://furnaceisntfree.com/llms.txt"), "2026-12-10");
  assert.equal(sitemapLastmod(sitemap, "https://furnaceisntfree.com/ai.txt"), "2026-12-10");
  assert.equal(sitemapLastmod(sitemap, "https://furnaceisntfree.com/rss.xml"), "2026-11-27");
  assert.equal(sitemapLastmod(sitemap, "https://furnaceisntfree.com/cite.json"), "2026-11-27");
  assert.equal(sitemapLastmod(sitemap, "https://furnaceisntfree.com/who-is"), "2026-11-27");
});
