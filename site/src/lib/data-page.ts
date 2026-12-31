import { directoryRows, PAGE_SIZE, type Column } from "./directory";
import { countText } from "./register";

function setupDirectory(section: HTMLElement) {
  const tools = section.querySelector<HTMLElement>(".directory-tools")!;
  const query = tools.querySelector("input")!;
  const order = tools.querySelector("select")!;
  const reverse = tools.querySelector<HTMLButtonElement>("[data-order]")!;
  const prev = tools.querySelector<HTMLButtonElement>("[data-prev]")!;
  const next = tools.querySelector<HTMLButtonElement>("[data-next]")!;
  const headers = section.querySelectorAll<HTMLButtonElement>("[data-sort]");
  const body = section.querySelector("tbody")!;
  const entries = Array.from(body.rows, (row) => ({
    name: row.cells[0]!.textContent!.trim(),
    contracts: Number(row.dataset.contracts),
    events: Number(row.dataset.events),
    reported_value: row.dataset.value!,
    row
  }));
  let column: Column = "events";
  let descending = true;
  let page = 0;
  const render = () => {
    const matches = directoryRows(entries, query.value, column, descending);
    const first = page * PAGE_SIZE;
    const visible = matches.slice(first, first + PAGE_SIZE);
    body.replaceChildren(...visible.map((entry) => entry.row));
    tools.querySelector("p")!.textContent = matches.length
      ? countText(first + 1) +
        " to " +
        countText(first + visible.length) +
        " of " +
        countText(matches.length)
      : "No matching " + section.dataset.directory + ".";
    prev.disabled = page === 0;
    next.disabled = first + visible.length >= matches.length;
    tools.querySelector<HTMLElement>(".directory-pager")!.hidden = matches.length <= PAGE_SIZE;
    reverse.textContent = descending ? "↓" : "↑";
    reverse.setAttribute(
      "aria-label",
      descending ? "Sorted descending. Sort ascending" : "Sorted ascending. Sort descending"
    );
    order.value = column;
    headers.forEach((button) => {
      const cell = button.closest("th")!;
      if (button.dataset.sort === column)
        cell.setAttribute("aria-sort", descending ? "descending" : "ascending");
      else cell.removeAttribute("aria-sort");
    });
  };
  const sort = (key: Column) => {
    descending = column === key ? !descending : key !== "name";
    column = key;
    page = 0;
    render();
  };
  headers.forEach((button) => {
    button.parentElement!.querySelector("span")!.hidden = true;
    button.hidden = false;
    button.addEventListener("click", () => sort(button.dataset.sort as Column));
  });
  query.addEventListener("input", () => {
    page = 0;
    render();
  });
  order.addEventListener("change", () => sort(order.value as Column));
  reverse.addEventListener("click", () => sort(column));
  prev.addEventListener("click", () => {
    page--;
    render();
    if (prev.disabled) next.focus({ preventScroll: true });
  });
  next.addEventListener("click", () => {
    page++;
    render();
    if (next.disabled) prev.focus({ preventScroll: true });
  });
  tools.hidden = false;
  render();
}

export function setupDataPage() {
  document.querySelectorAll<HTMLElement>("[data-directory]").forEach(setupDirectory);
  const sections = Array.from(document.querySelectorAll<HTMLElement>(".data-panel"));
  const nav = document.querySelector<HTMLElement>(".data-nav")!;
  const show = (navigate = false) => {
    const key = location.hash.slice(1);
    const active = sections.find((section) => section.id === key) ?? sections[0]!;
    sections.forEach((section) => {
      section.hidden = section !== active;
    });
    for (const link of nav.querySelectorAll("a")) {
      if (link.hash === "#" + active.id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
    if (key === "coverage") document.getElementById("coverage")?.scrollIntoView();
    else if (navigate && nav.getBoundingClientRect().top < 0) nav.scrollIntoView();
  };
  show();
  window.addEventListener("hashchange", () => show(true));
}
