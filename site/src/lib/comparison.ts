import { compareReleases, type Comparison } from "./versions";

export function setupComparison() {
  const reveal = () => {
    const target = document.getElementById(location.hash.slice(1));
    if (target instanceof HTMLDetailsElement && target.classList.contains("version")) {
      target.open = true;
      target.scrollIntoView();
    }
  };
  reveal();
  window.addEventListener("hashchange", reveal);
  const toggle = document.querySelector<HTMLButtonElement>("[data-compare]");
  const panel = document.querySelector<HTMLElement>("#comparison");
  if (!toggle || !panel) return;
  const versions: Comparison[] = JSON.parse(panel.dataset.versions!);
  const [from, to] = Array.from(panel.querySelectorAll("select"));
  if (!from || !to) return;
  const update = () => {
    const before = versions[Number(from.value)]!;
    const after = versions[Number(to.value)]!;
    const changes = compareReleases(before, after);
    panel.querySelector("p")!.textContent =
      from.value === to.value
        ? "Choose two different versions."
        : changes.length === 0
          ? "No differences in the tracked fields."
          : changes.length === 1
            ? "1 field differs."
            : changes.length + " fields differ.";
    panel.querySelector("dl")!.replaceChildren(
      ...changes.map((change) => {
        const row = document.createElement("div");
        for (const [index, value] of [change.label, change.before, change.after].entries()) {
          const node = document.createElement(index === 0 ? "dt" : "dd");
          node.textContent = (index === 1 ? "From: " : index === 2 ? "To: " : "") + value;
          row.append(node);
        }
        return row;
      })
    );
  };
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    update();
  });
  panel.addEventListener("change", update);
}
