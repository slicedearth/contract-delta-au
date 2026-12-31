import { readOrder, sortRows, sortLabels, type Order, type SortKey } from "./order";
import type { ChangeEvent } from "../types";
import {
  countText,
  groupContracts,
  resultText,
  rowText,
  viewPath,
  type RegisterRow,
  type View
} from "./register";
import {
  CHANGE_PAGE_SIZE,
  getChangePage,
  getChangePageCount,
  getChangePaginationItems
} from "./pagination";

interface Filters {
  query: string;
  agency: string;
  field: string;
  direction: string;
}

type HistoryMode = "none" | "push" | "replace";

const FILTER_NAMES = ["query", "agency", "field", "direction"] as const;
const FILTER_PAGE_PARAMETER = "filtered-page";
let cachedEventsUrl: string | undefined;
let cachedEventsPromise: Promise<ChangeEvent[]> | undefined;

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

const isChangeEvent = (value: unknown): value is ChangeEvent => {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Partial<ChangeEvent>;
  return (
    typeof event.event_id === "string" &&
    typeof event.contract_id === "string" &&
    /^CN\d+$/.test(event.contract_id) &&
    typeof event.notice_id === "string" &&
    typeof event.detected_at === "string" &&
    typeof event.field_name === "string" &&
    typeof event.field_label === "string" &&
    typeof event.direction === "string" &&
    typeof event.summary === "string" &&
    typeof event.source_url === "string" &&
    isHttpUrl(event.source_url) &&
    typeof event.official_record_url === "string" &&
    isHttpUrl(event.official_record_url)
  );
};

const loadAllEvents = (url: string): Promise<ChangeEvent[]> => {
  if (cachedEventsUrl === url && cachedEventsPromise) return cachedEventsPromise;

  cachedEventsUrl = url;
  cachedEventsPromise = fetch(url, {
    headers: { Accept: "application/json" }
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Dataset request returned ${response.status}`);
      const payload: unknown = await response.json();
      if (!Array.isArray(payload) || !payload.every(isChangeEvent)) {
        throw new Error("Dataset response did not match the published event schema");
      }
      return payload;
    })
    .catch((error: unknown) => {
      cachedEventsPromise = undefined;
      throw error;
    });

  return cachedEventsPromise;
};

const readFilters = (form: HTMLFormElement): Filters => {
  const values = new FormData(form);
  return {
    query: String(values.get("query") ?? "").trim(),
    agency: String(values.get("agency") ?? ""),
    field: String(values.get("field") ?? ""),
    direction: String(values.get("direction") ?? "")
  };
};

const hasActiveFilters = (filters: Filters) =>
  FILTER_NAMES.some((name) => filters[name].length > 0);

const searchableText = (event: ChangeEvent) => {
  const agency = event.agency_name?.trim() || "Agency not reported";
  const supplier = event.supplier_name?.trim() || "Supplier not reported";
  const description = event.description?.trim() || "Contract record";
  return [
    event.contract_id,
    event.notice_id,
    agency,
    supplier,
    description,
    event.field_label,
    event.summary
  ]
    .join(" ")
    .toLocaleLowerCase("en-AU");
};

const matchesFilters = (event: ChangeEvent, filters: Filters) => {
  const agency = event.agency_name?.trim() || "Agency not reported";
  const query = filters.query.toLocaleLowerCase("en-AU");
  return (
    (!query || searchableText(event).includes(query)) &&
    (!filters.agency || agency === filters.agency) &&
    (!filters.field || event.field_name === filters.field) &&
    (!filters.direction || event.direction === filters.direction)
  );
};

const renderRow = (template: HTMLElement, row: RegisterRow, view: View, base: string) => {
  const item = template.cloneNode(true) as HTMLElement;
  const { event } = row;
  const text = rowText(row, view);
  item.dataset.eventId = event.event_id;
  item.dataset.direction = event.direction;
  item.dataset.field = event.field_name;
  item.querySelectorAll<HTMLElement>("[data-text]").forEach((node) => {
    node.textContent = text[node.dataset.text as keyof typeof text];
  });
  item.querySelector("time")!.dateTime = event.detected_at;
  item.querySelectorAll<HTMLAnchorElement>("[data-timeline]").forEach((link) => {
    link.href = base + "contracts/" + encodeURIComponent(event.contract_id) + "/";
  });
  const historyLink = item.querySelector<HTMLAnchorElement>("[data-history]")!;
  historyLink.href = base + "contracts/" + encodeURIComponent(event.contract_id) + "/#history";
  historyLink.hidden = view !== "contracts";
  item.querySelector<HTMLElement>("[data-field-label]")!.hidden = view === "contracts";
  item.querySelector<HTMLAnchorElement>("[data-official]")!.href = event.official_record_url;
  item.querySelector<HTMLAnchorElement>("[data-json]")!.href = event.source_url;
  item.querySelector("details")!.open = false;
  return item;
};

const pageHref = (base: string, view: View, filters: Filters, page: number, order: Order) => {
  const filtered = hasActiveFilters(filters);
  const url = new URL(viewPath(base, view, filtered ? 1 : page), window.location.origin);
  for (const name of FILTER_NAMES) {
    if (filters[name]) url.searchParams.set(name, filters[name]);
  }
  if (order.key !== "date" || !order.descending)
    url.searchParams.set("sort", (order.descending ? "-" : "") + order.key);
  if (filtered && page > 1) url.searchParams.set(FILTER_PAGE_PARAMETER, String(page));
  return url.pathname + url.search;
};

type PageHref = (page: number) => string;

const createStep = (href: PageHref, page: number | null, label: "Previous" | "Next") => {
  const step = document.createElement(page === null ? "span" : "a");
  step.className = "change-pagination__step";
  if (page === null) step.setAttribute("aria-disabled", "true");
  else {
    const link = step as HTMLAnchorElement;
    link.href = href(page);
    link.dataset.page = String(page);
    link.rel = label === "Previous" ? "prev" : "next";
  }

  const arrow = document.createElement("span");
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = label === "Previous" ? "←" : "→";
  const text = document.createElement("span");
  text.className = "change-pagination__step-label";
  text.textContent = label;
  if (label === "Previous") step.append(arrow, text);
  else step.append(text, arrow);
  return step;
};

const renderPagination = (
  navigation: HTMLElement,
  href: PageHref,
  currentPage: number,
  totalPages: number
) => {
  const previous = createStep(href, currentPage > 1 ? currentPage - 1 : null, "Previous");
  const pages = document.createElement("ol");
  pages.className = "change-pagination__pages";

  getChangePaginationItems(currentPage, totalPages).forEach((page) => {
    const item = document.createElement("li");
    if (page === null) {
      item.className = "change-pagination__ellipsis";
      item.setAttribute("aria-hidden", "true");
      item.textContent = "…";
    } else if (page === currentPage) {
      item.className = "is-current";
      const current = document.createElement("span");
      current.setAttribute("aria-current", "page");
      const hidden = document.createElement("span");
      hidden.className = "visually-hidden";
      hidden.textContent = "Page ";
      current.append(hidden, document.createTextNode(String(page)));
      item.append(current);
    } else {
      const link = document.createElement("a");
      link.href = href(page);
      link.dataset.page = String(page);
      link.setAttribute("aria-label", `Go to page ${page}`);
      link.textContent = String(page);
      item.append(link);
    }
    pages.append(item);
  });

  const next = createStep(href, currentPage < totalPages ? currentPage + 1 : null, "Next");
  navigation.hidden = false;
  navigation.replaceChildren(previous, pages, next);
};

const setFormFromUrl = (form: HTMLFormElement) => {
  const parameters = new URL(window.location.href).searchParams;
  FILTER_NAMES.forEach((name) => {
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.value = parameters.get(name) ?? "";
    }
  });
};

const filteredPageFromUrl = () => {
  const value = Number.parseInt(
    new URL(window.location.href).searchParams.get(FILTER_PAGE_PARAMETER) ?? "1",
    10
  );
  return Number.isFinite(value) && value > 0 ? value : 1;
};

const downloadEvents = (events: ChangeEvent[]) => {
  const neutralise = (value: string) => (/^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value);
  const escape = (value: string) => `"${neutralise(value).replaceAll('"', '""')}"`;
  const rows = [
    "contract_id,agency,field,direction,summary",
    ...events.map((event) =>
      [
        event.contract_id,
        event.agency_name ?? "Agency not reported",
        event.field_name,
        event.direction,
        event.summary
      ]
        .map(escape)
        .join(",")
    )
  ];
  const blob = new Blob([`${rows.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "contractdelta-filtered-changes.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url));
};

export const setupChangeFeed = () => {
  const feed = document.querySelector<HTMLElement>("[data-current-page]");
  const template = feed?.querySelector<HTMLElement>("[data-event]")?.cloneNode(true) as HTMLElement;
  if (!feed || !template || feed.dataset.filterEnhanced) return;
  const base = feed.dataset.base!;
  const eventsUrl = feed.dataset.eventsUrl!;
  const form = feed.querySelector<HTMLFormElement>("[data-filters]")!;
  const grid = feed.querySelector<HTMLElement>("[data-change-grid]")!;
  const table = feed.querySelector<HTMLElement>(".register-table")!;
  const results = feed.querySelector<HTMLElement>(".sticky-head")!;
  const note = feed.querySelector<HTMLElement>("[data-filter-note]")!;
  const summary = feed.querySelector<HTMLElement>("[data-result-summary]")!;
  const clear = feed.querySelector<HTMLButtonElement>("[data-clear]")!;
  const download = feed.querySelector<HTMLButtonElement>("[data-download-filtered]")!;
  const toggle = feed.querySelector<HTMLButtonElement>(".filter-toggle")!;
  const tabs = feed.querySelectorAll<HTMLAnchorElement>("[data-switch]");
  const navigations = feed.querySelectorAll<HTMLElement>(".change-pagination");
  let view = feed.dataset.view as View;
  let request = 0;
  let timer: number | undefined;
  let matches: ChangeEvent[] = [];
  feed.dataset.filterEnhanced = "true";
  form.hidden = false;
  const narrow = window.matchMedia("(max-width: 600px)");
  const setPrompt = () => {
    form.querySelector("input")!.placeholder = narrow.matches
      ? "Search contracts"
      : "Search by contract, agency or supplier";
  };
  narrow.addEventListener("change", setPrompt);
  setPrompt();

  const options = feed.querySelector<HTMLElement>(".register-options")!;
  const select = options.querySelector("select")!;
  const reverse = options.querySelector<HTMLButtonElement>("[data-reverse]")!;
  const density = options.querySelector<HTMLButtonElement>("[data-density]")!;
  const chips = feed.querySelector<HTMLElement>("[data-chips]")!;
  const headings = feed.querySelectorAll<HTMLButtonElement>("[data-sort]");
  const urlOrder = () => readOrder(new URL(location.href).searchParams.get("sort"));
  let order = urlOrder();
  options.hidden = false;
  feed.querySelector<HTMLElement>(".sort-note")!.hidden = true;

  const setDensity = (compact: boolean) => {
    feed.classList.toggle("compact", compact);
    density.setAttribute("aria-pressed", String(compact));
  };
  try {
    setDensity(localStorage.getItem("contractdelta:density") === "compact");
  } catch {
    setDensity(false);
  }
  density.addEventListener("click", () => {
    const compact = !feed.classList.contains("compact");
    setDensity(compact);
    try {
      localStorage.setItem("contractdelta:density", compact ? "compact" : "comfortable");
    } catch {
      // The control also works when storage is disabled.
    }
  });

  const displaySort = (current: View, filtered: boolean) => {
    select.value = order.key;
    reverse.textContent = order.descending ? "↓" : "↑";
    reverse.setAttribute(
      "aria-label",
      order.descending ? "Sorted descending. Sort ascending" : "Sorted ascending. Sort descending"
    );
    headings.forEach((button) => {
      const key = button.dataset.sort as SortKey;
      const active = key === order.key;
      const label =
        key === "change" && current === "contracts"
          ? filtered
            ? "Latest match"
            : "Latest change"
          : sortLabels[key];
      button.previousElementSibling!.setAttribute("hidden", "");
      button.hidden = false;
      button.textContent = label;
      button.dataset.arrow = active ? (order.descending ? "↓" : "↑") : "↕";
      button.setAttribute(
        "aria-label",
        "Sort by " +
          label +
          (active ? (order.descending ? ", currently descending" : ", currently ascending") : "")
      );
    });
  };
  displaySort(view, false);
  const displayChips = (filters: Filters) => {
    chips.hidden = !hasActiveFilters(filters);
    chips.replaceChildren();
    for (const name of FILTER_NAMES) {
      if (!filters[name]) continue;
      const control = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
      const label =
        control instanceof HTMLSelectElement ? control.selectedOptions[0]!.text : filters[name];
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label + " ×";
      button.setAttribute("aria-label", "Remove " + name + " filter: " + label);
      button.addEventListener("click", () => {
        control.value = "";
        form.querySelector("input")!.focus({ preventScroll: true });
        void update(view, 1, "replace");
      });
      chips.append(button);
    }
  };

  const update = async (next: View, page: number, mode: HistoryMode, align = false) => {
    window.clearTimeout(timer);
    const key = ++request;
    const filters = readFilters(form);
    clear.hidden = !hasActiveFilters(filters);
    displayChips(filters);
    const count = [filters.agency, filters.field, filters.direction].filter(Boolean).length;
    toggle.querySelector("[data-active-count]")!.textContent = count ? String(count) : "";
    feed.setAttribute("aria-busy", "true");
    download.disabled = true;
    note.hidden = true;
    try {
      const all = await loadAllEvents(eventsUrl);
      if (key !== request || !feed.isConnected) return;
      matches = hasActiveFilters(filters)
        ? all.filter((item) => matchesFilters(item, filters))
        : all;
      const groups = groupContracts(matches);
      const total = next === "contracts" ? groups.length : matches.length;
      const pages = getChangePageCount(total);
      const current = Math.min(Math.max(1, page), pages);
      const allRows = next === "contracts" ? groups : matches.map((event) => ({ event, count: 1 }));
      const rows = getChangePage(sortRows(allRows, order), current);
      const first = (current - 1) * CHANGE_PAGE_SIZE + 1;
      const nodes = rows.map((row) => renderRow(template, row, next, base));
      const returnToResults = align && table.getBoundingClientRect().top < results.offsetHeight;
      grid.replaceChildren(...nodes);
      feed.querySelector<HTMLElement>("[data-empty]")!.hidden = total > 0;
      feed.querySelector("[data-contract-count]")!.textContent = countText(groups.length);
      feed.querySelector("[data-change-count]")!.textContent = countText(matches.length);
      displaySort(next, hasActiveFilters(filters));
      summary.textContent = resultText(first, first + rows.length - 1, total, next);
      view = next;
      feed.dataset.view = view;
      feed.dataset.currentPage = String(current);
      download.disabled = !hasActiveFilters(filters) || matches.length === 0;
      const href = (p: number) => pageHref(base, view, filters, p, order);
      tabs.forEach((tab) => {
        const tabView = tab.dataset.switch as View;
        tab.href = pageHref(base, tabView, filters, 1, order);
        if (view === tabView) tab.setAttribute("aria-current", "page");
        else tab.removeAttribute("aria-current");
      });
      navigations.forEach((nav) => {
        if (pages > 1) renderPagination(nav, href, current, pages);
        nav.hidden = pages < 2;
      });
      const url = href(current);
      if (mode === "push" && url !== location.pathname + location.search) {
        history.pushState(null, "", url);
      } else if (mode === "replace") {
        history.replaceState(null, "", url);
      }
      document.title =
        (view === "contracts" ? "Contract changes" : "All changes") +
        (current > 1 ? ", page " + current : "") +
        " | ContractDelta AU";
      if (returnToResults) {
        window.scrollBy({
          top: table.getBoundingClientRect().top - results.offsetHeight,
          behavior: "instant"
        });
      }
    } catch {
      if (key !== request) return;
      note.hidden = false;
      note.textContent =
        "Could not load all changes. Showing the previous results. Clear filters or use a page link to retry.";
    } finally {
      if (key === request) feed.removeAttribute("aria-busy");
    }
  };

  const sort = (key: SortKey) => {
    order = {
      key,
      descending: key === order.key ? !order.descending : key !== "contract" && key !== "agency"
    };
    void update(view, 1, "push", true);
  };
  headings.forEach((button) =>
    button.addEventListener("click", () => sort(button.dataset.sort as SortKey))
  );
  select.addEventListener("change", () => sort(select.value as SortKey));
  reverse.addEventListener("click", () => sort(order.key));
  toggle.addEventListener("click", () => {
    toggle.setAttribute("aria-expanded", String(toggle.getAttribute("aria-expanded") !== "true"));
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void update(view, 1, "replace");
  });
  form.addEventListener("input", () => {
    window.clearTimeout(timer);
    request++;
    download.disabled = true;
    timer = window.setTimeout(() => void update(view, 1, "replace"), 120);
  });
  clear.addEventListener("click", () => {
    form.reset();
    form.querySelector("input")!.focus({ preventScroll: true });
    void update(view, 1, "replace", true);
  });

  feed.addEventListener("click", (event) => {
    if (
      !(event.target instanceof Element) ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.target.closest<HTMLAnchorElement>("a[data-switch], a[data-page]");
    if (!link || !note.hidden) return;
    event.preventDefault();
    const page = Number(link.dataset.page ?? 1);
    const topStep = results.contains(link) && link.rel;
    void update((link.dataset.switch as View) || view, page, "push", true).then(() => {
      if (!link.isConnected && event.detail === 0) {
        const step = topStep && results.querySelector<HTMLAnchorElement>(`a[rel="${topStep}"]`);
        (step || summary).focus({ preventScroll: true });
      }
    });
  });

  download.addEventListener("click", () => {
    if (matches.length) downloadEvents(matches);
    feed.querySelector<HTMLDetailsElement>(".export-menu")!.open = false;
  });

  const restore = () => {
    order = urlOrder();
    setFormFromUrl(form);
    const path = location.pathname.slice(base.length);
    const current = path.startsWith("changes/") ? "changes" : "contracts";
    const staticPage = Number(/^(?:changes|register)\/(\d+)/.exec(path)?.[1] || 1);
    const page = hasActiveFilters(readFilters(form)) ? filteredPageFromUrl() : staticPage;
    void update(current, page, "none");
  };
  window.addEventListener("popstate", restore);
  setFormFromUrl(form);
  if (hasActiveFilters(readFilters(form)) || order.key !== "date" || !order.descending) restore();
};
