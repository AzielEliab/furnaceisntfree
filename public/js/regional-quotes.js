import {
  JOB_LABELS, SOURCE_LABELS, KIND_LABELS, MONTHS, amountText, csvEscape, emptyFilters, filterEntries, hasUsd,
  makeScale, monthOf, money, niceTicks, plottable, sortEntries, summarize, toCsv, uniqueSorted
} from "/js/regional-core.js";
import { consumerToChartEntries, CUSTOMER_SOURCE } from "/js/consumer-core.js";

const root = document.querySelector("#regional-quotes");
const SVG_NS = "http://www.w3.org/2000/svg";
const NAVY = "#123B57";
const RED = "#F32636";
const BLUE = "#8ED8F5";

const SHORT = {
  "Peterman Brothers": "Peterman",
  "Williams Comfort Air": "Williams",
  "One Hour Heating & Air Conditioning": "One Hour",
  "Regional cost guide": "Cost guide"
};

function svg(name, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

function el(name, attrs = {}, text) {
  const node = document.createElement(name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

function colorFor(entry) {
  if (entry.source_type === CUSTOMER_SOURCE) return "#FFFFFF";
  if (entry.amount_kind === "discount_usd") return RED;
  if (entry.source_type === "cost_guide" || entry.source_type === "news_guide") return BLUE;
  return NAVY;
}

function option(select, value, label) {
  select.append(el("option", { value }, label));
}

function fill(select, firstLabel, values, labeler = (v) => v) {
  select.replaceChildren();
  option(select, "", firstLabel);
  for (const v of values) option(select, String(v), labeler(v));
}

async function init() {
  const status = root.querySelector("[data-rq-status]");
  let data;
  try {
    const res = await fetch("/data/regional-quotes-2026.json");
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch {
    status.textContent = "The reference data could not be loaded. Open /data/regional-quotes-2026.json to read it directly.";
    return;
  }
  let customer = [];
  try {
    const res = await fetch("/data/consumer-quotes.json");
    if (res.ok) customer = consumerToChartEntries(await res.json());
  } catch {
    customer = [];
  }
  const entries = [...data.entries, ...customer];
  const usdMax = Math.max(...entries.filter(hasUsd).map((e) => e.high));
  const fullMax = Math.ceil(usdMax / 1000) * 1000;
  const state = { ...emptyFilters(fullMax), scale: "linear", sort: "cost", group: "none", selected: null };

  const q = (name) => root.querySelector(`[data-rq="${name}"]`);
  const controls = {
    region: q("region"), state: q("state"), company: q("company"), job: q("job"), month: q("month"), source: q("source"),
    year: q("year"), sort: q("sort"), group: q("group"), scale: q("scale"), minCost: q("minCost"), maxCost: q("maxCost")
  };
  fill(controls.region, "All regions", uniqueSorted(entries, "region"));
  fill(controls.company, "All companies", uniqueSorted(entries, "company"));
  fill(controls.job, "All job types", uniqueSorted(entries, "job_type"), (v) => JOB_LABELS[v] || v);
  fill(controls.source, "All source types", uniqueSorted(entries, "source_type"), (v) => SOURCE_LABELS[v] || v);
  const months = [...new Set(entries.map((e) => monthOf(e.date)?.month).filter(Boolean))].sort((a, b) => a - b);
  fill(controls.month, "All months", months, (m) => MONTHS[m - 1]);
  const years = [...new Set(entries.map((e) => monthOf(e.date)?.year).filter(Boolean))].sort((a, b) => b - a);
  fill(controls.year, "All years", years);
  const refreshStates = () => {
    const pool = state.region ? entries.filter((e) => e.region === state.region) : entries;
    fill(controls.state, "All states", uniqueSorted(pool, "state"));
    if (!uniqueSorted(pool, "state").includes(state.state)) state.state = "";
    controls.state.value = state.state;
  };
  refreshStates();
  for (const c of [controls.minCost, controls.maxCost]) {
    c.min = "0"; c.max = String(fullMax); c.step = "50";
  }
  controls.minCost.value = "0";
  controls.maxCost.value = String(fullMax);

  const kindBoxes = [...root.querySelectorAll("[data-rq-kind]")];
  const chart = q("chart");
  const tbody = q("rows");
  const summary = q("summary");
  const live = q("live");

  function draw(filtered) {
    chart.replaceChildren();
    const kinds = state.kinds;
    const plotted = sortEntries(filtered.filter((e) => plottable(e, kinds)), state.sort);
    const notPlotted = filtered.length - plotted.length;
    const min = Math.min(state.minCost, state.maxCost - 50);
    const max = Math.max(state.maxCost, min + 50);
    const left = 340, right = 24, top = 34, rowH = 26, groupH = 22, bottom = 44, width = 980;
    const groupKey = (e) => (state.group === "none" ? "" : state.group === "company" ? e.company : state.group === "region" ? e.region : (JOB_LABELS[e.job_type] || e.job_type));
    if (state.group !== "none") plotted.sort((a, b) => groupKey(a).localeCompare(groupKey(b)));
    const groups = [];
    for (const e of plotted) {
      const key = groupKey(e);
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.items.push(e); else groups.push({ key, items: [e] });
    }
    let y = top;
    const rows = [];
    for (const g of groups) {
      if (g.key) { rows.push({ header: g.key, y }); y += groupH; }
      for (const e of g.items) { rows.push({ e, y }); y += rowH; }
    }
    const height = Math.max(120, y + bottom);
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
    chart.setAttribute("aria-label", `Chart of ${plotted.length} reference entries on a ${state.scale} dollar scale from ${money(min)} to ${money(max)}. The table below lists every entry with its source.`);
    const scale = makeScale(state.scale, min, max);
    const x = (v) => left + scale(v) * (width - left - right);
    const ticks = niceTicks(state.scale, min, max);
    const plotBottom = y + 4;
    for (const t of ticks) {
      chart.append(svg("line", { x1: x(t), x2: x(t), y1: top - 6, y2: plotBottom, stroke: "rgba(18,59,87,.14)", "stroke-width": 1 }));
      chart.append(svg("text", { x: x(t), y: plotBottom + 18, "text-anchor": "middle", "font-size": 12, fill: NAVY }, money(t)));
    }
    chart.append(svg("line", { x1: left, x2: width - right, y1: plotBottom, y2: plotBottom, stroke: NAVY, "stroke-width": 1.5 }));
    chart.append(svg("text", { x: left + (width - left - right) / 2, y: plotBottom + 38, "text-anchor": "middle", "font-size": 12, fill: NAVY, "font-weight": 600 },
      `US dollars (${state.scale} scale)`));
    if (!plotted.length) {
      chart.append(svg("text", { x: width / 2, y: 70, "text-anchor": "middle", "font-size": 14, fill: NAVY }, "Nothing to plot for these filters. Try widening the cost range or turning on another amount type."));
    }
    for (const r of rows) {
      if (r.header) {
        chart.append(svg("rect", { x: 0, y: r.y, width, height: groupH - 2, fill: "#e7f7fd" }));
        chart.append(svg("text", { x: 8, y: r.y + 15, "font-size": 12, "font-weight": 700, fill: NAVY }, r.header));
        continue;
      }
      const e = r.e;
      const cy = r.y + rowH / 2;
      const who = e.company_type === "cost_guide" ? (e.publisher === "City Desk Indianapolis" ? "City Desk" : e.publisher) : (SHORT[e.company] || e.company);
      const where = /branches$/.test(e.city) ? `${e.state} branches` : e.city;
      const label = `${who} · ${where} · ${JOB_LABELS[e.job_type] || e.job_type}`;
      const g = svg("g", { class: "rq-row" + (state.selected === e.id ? " is-selected" : ""), "data-id": e.id, tabindex: 0, role: "button", "aria-label": `${e.company}, ${e.city}, ${e.job_label}, ${amountText(e)}. Show in table.` });
      g.append(svg("title", {}, `${e.company} · ${e.city}, ${e.state}\n${e.job_label}\n${amountText(e)}\n${KIND_LABELS[e.amount_kind]} · ${SOURCE_LABELS[e.source_type]} · ${e.date}`));
      g.append(svg("rect", { x: 0, y: r.y, width, height: rowH, fill: "transparent" }));
      g.append(svg("text", { x: left - 8, y: cy + 4, "text-anchor": "end", "font-size": 12, fill: "#14232d" }, label.length > 52 ? label.slice(0, 51) + "…" : label));
      const x1 = x(e.low), x2 = x(e.high), color = colorFor(e);
      if (e.low === e.high) {
        const own = e.source_type === CUSTOMER_SOURCE;
        g.append(svg("circle", { cx: x1, cy, r: own ? 6.5 : 6, fill: color, stroke: own ? RED : NAVY, "stroke-width": own ? 2.5 : 1.5 }));
      } else {
        const own = e.source_type === CUSTOMER_SOURCE;
        g.append(svg("rect", { x: x1, y: cy - 6, width: Math.max(3, x2 - x1), height: 12, rx: 2, fill: color, stroke: own ? RED : NAVY, "stroke-width": own ? 2.25 : 1.25 }));
        if (Number.isFinite(e.typical)) g.append(svg("line", { x1: x(e.typical), x2: x(e.typical), y1: cy - 9, y2: cy + 9, stroke: RED, "stroke-width": 2.5 }));
      }
      chart.append(g);
    }
    q("chart-note").textContent = notPlotted > 0
      ? `${plotted.length} of ${filtered.length} filtered entries are drawn. The other ${notPlotted} ${notPlotted === 1 ? "uses" : "use"} an amount type that is switched off above (or a percent discount) and ${notPlotted === 1 ? "appears" : "appear"} only in the table.`
      : `All ${filtered.length} filtered entries are drawn.`;
  }

  function renderTable(filtered) {
    tbody.replaceChildren();
    for (const e of sortEntries(filtered, state.sort)) {
      const tr = el("tr", { "data-id": e.id });
      if (state.selected === e.id) tr.classList.add("is-selected");
      const cell = (text) => { const td = el("td"); td.textContent = text; return td; };
      tr.append(cell(e.company === "Regional cost guide" ? `${e.publisher} (cost guide)` : e.company));
      tr.append(cell(`${e.city}, ${e.state}`));
      tr.append(cell(e.region));
      const job = el("td"); job.append(el("strong", {}, JOB_LABELS[e.job_type] || e.job_type)); job.append(el("br")); job.append(document.createTextNode(e.job_label));
      tr.append(job);
      const amt = el("td"); amt.append(el("strong", {}, amountText(e))); amt.append(el("br")); amt.append(el("span", { class: "fine" }, KIND_LABELS[e.amount_kind]));
      tr.append(amt);
      tr.append(cell(SOURCE_LABELS[e.source_type] || e.source_type));
      const d = el("td"); d.append(document.createTextNode(e.date)); d.append(el("br")); d.append(el("span", { class: "fine" }, e.date_basis)); tr.append(d);
      const detail = el("td");
      const parts = [e.included && `Included: ${e.included}`, e.conditions && `Conditions: ${e.conditions}`, e.notes && `Note: ${e.notes}`].filter(Boolean);
      detail.textContent = parts.join(" ");
      tr.append(detail);
      const src = el("td"); const a = el("a", { href: e.url, rel: "noopener noreferrer", target: "_blank" }, "Source");
      src.append(a); src.append(el("br")); src.append(el("span", { class: "fine" }, `retrieved ${e.retrieved_at}`));
      tr.append(src);
      tbody.append(tr);
    }
  }

  function render() {
    const filtered = filterEntries(entries, state, fullMax);
    const s = summarize(filtered);
    summary.textContent = s.count
      ? `${s.count} entries match. ${s.withDollarAmounts ? `Dollar amounts span ${money(s.lowest)} to ${money(s.highest)}; median midpoint ${money(Math.round(s.medianMidpoint))}.` : "None has a dollar amount."} Amount types differ (prices, $ off, monthly payments), so read the type before comparing.`
      : "No entries match these filters.";
    q("minOut").textContent = money(Number(controls.minCost.value));
    q("maxOut").textContent = money(Number(controls.maxCost.value));
    draw(filtered);
    renderTable(filtered);
    live.textContent = `${filtered.length} entries shown.`;
    return filtered;
  }

  function select(id) {
    state.selected = state.selected === id ? null : id;
    render();
    const row = tbody.querySelector(`tr[data-id="${id}"]`);
    if (row && state.selected) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  const bind = (key, ctl) => ctl.addEventListener("change", () => {
    state[key] = ctl.value;
    if (key === "region") refreshStates();
    render();
  });
  for (const key of ["region", "state", "company", "job", "month", "year", "source", "sort", "group", "scale"]) bind(key, controls[key]);
  controls.state.addEventListener("change", () => { state.state = controls.state.value; });
  for (const key of ["minCost", "maxCost"]) {
    controls[key].addEventListener("input", () => {
      let lo = Number(controls.minCost.value), hi = Number(controls.maxCost.value);
      if (key === "minCost" && lo > hi - 50) { lo = hi - 50; controls.minCost.value = String(Math.max(0, lo)); }
      if (key === "maxCost" && hi < lo + 50) { hi = lo + 50; controls.maxCost.value = String(hi); }
      state.minCost = Number(controls.minCost.value);
      state.maxCost = Number(controls.maxCost.value);
      render();
    });
  }
  for (const box of kindBoxes) {
    box.addEventListener("change", () => {
      state.kinds = kindBoxes.filter((b) => b.checked).flatMap((b) => b.dataset.rqKind.split(","));
      render();
    });
  }
  chart.addEventListener("click", (ev) => { const g = ev.target.closest(".rq-row"); if (g) select(g.dataset.id); });
  chart.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    const g = ev.target.closest(".rq-row");
    if (g) { ev.preventDefault(); select(g.dataset.id); }
  });
  tbody.addEventListener("click", (ev) => { const tr = ev.target.closest("tr"); if (tr && !ev.target.closest("a")) select(tr.dataset.id); });
  q("reset").addEventListener("click", () => {
    Object.assign(state, emptyFilters(fullMax), { scale: "linear", sort: "cost", group: "none", selected: null });
    for (const key of ["region", "company", "job", "month", "year", "source"]) controls[key].value = "";
    refreshStates();
    controls.sort.value = "cost"; controls.group.value = "none"; controls.scale.value = "linear";
    controls.minCost.value = "0"; controls.maxCost.value = String(fullMax);
    for (const b of kindBoxes) b.checked = b.dataset.rqKind === "price_range,price_point";
    render();
  });
  q("download").addEventListener("click", () => {
    const filtered = sortEntries(filterEntries(entries, state, fullMax), state.sort);
    const blob = new Blob([toCsv(filtered)], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "regional-hvac-reference-prices.csv" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  status.remove();
  root.querySelector("[data-rq-app]").hidden = false;
  render();
}

if (root) init();
