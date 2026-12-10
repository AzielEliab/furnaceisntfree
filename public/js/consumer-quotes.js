// Filters and sorts the server-rendered customer-post cards on /compare-quotes/. Cards work without this script.
const root = document.querySelector("#consumer-quotes");

function init() {
  const panel = root.querySelector("[data-cq-filters]");
  const grid = root.querySelector('[data-cq="grid"]');
  const count = root.querySelector('[data-cq="count"]');
  const cards = [...grid.querySelectorAll(".cq-card")];
  const q = (name) => panel.querySelector(`[data-cq="${name}"]`);
  const keys = ["company", "type", "platform", "region", "year"];
  const sorters = {
    date: (a, b) => b.dataset.date.localeCompare(a.dataset.date),
    amount: (a, b) => (Number(b.dataset.amount) || -1) - (Number(a.dataset.amount) || -1),
    company: (a, b) => a.dataset.company.localeCompare(b.dataset.company) || b.dataset.date.localeCompare(a.dataset.date)
  };
  function render() {
    const f = Object.fromEntries(keys.map((k) => [k, q(k).value]));
    const withAmount = q("withAmount").checked;
    let shown = 0;
    const sorted = [...cards].sort(sorters[q("sort").value] || sorters.date);
    for (const card of sorted) {
      const ok = keys.every((k) => !f[k] || card.dataset[k] === f[k]) && (!withAmount || card.dataset.amount !== "");
      card.hidden = !ok;
      if (ok) shown += 1;
      grid.append(card);
    }
    count.textContent = `${shown} of ${cards.length} posts shown.`;
  }
  for (const k of [...keys, "sort", "withAmount"]) q(k).addEventListener("change", render);
  panel.hidden = false;
  render();
}

if (root) init();
