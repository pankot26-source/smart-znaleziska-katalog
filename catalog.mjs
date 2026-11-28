const trackingHosts = new Set(["webep1.com", "click.webeh1.com"]);
const categoriesByMid = {12258:"Herbata i kawa", 13784:"Sport", 13031:"Pielęgnacja", 12101:"Biżuteria"};
const photoPath = /^photos\/[a-f0-9]{64}\.(?:jpe?g|png)$/;

function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
  } catch {
    return null;
  }
  return null;
}

export function catalogRows(feed) {
  if (feed?.version !== 1 || !feed.products || Array.isArray(feed.products) || typeof feed.products !== "object") {
    throw new Error("Nieprawidłowy format katalogu.");
  }
  const rows = [];
  for (const product of Object.values(feed.products)) {
    const link = httpsUrl(product?.affiliate_deep_link);
    const reviewed = product?.reviewed;
    if (!link || !trackingHosts.has(link.hostname) || !link.pathname.replaceAll("/", "") ||
        !link.searchParams.get("pid") ||
        typeof product.store !== "string" || !product.store.trim() ||
        typeof product.product !== "string" || !product.product.trim() ||
        reviewed?.premium !== true || !photoPath.test(reviewed.photo) ||
        typeof reviewed.description !== "string" || !reviewed.description.trim()) continue;
    rows.push({
      id: slug(product.product),
      store: product.store, title: product.product, href: link.href,
      category: categoriesByMid[product.mid] || "Inne",
      description: reviewed.description, photo: reviewed.photo,
      alt: reviewed.photo_alt || product.product,
    });
  }
  rows.sort((a, b) => a.category.localeCompare(b.category, "pl") || a.title.localeCompare(b.title, "pl"));
  const seen = new Map();
  for (const row of rows) {
    const count = (seen.get(row.id) || 0) + 1;
    seen.set(row.id, count);
    if (count > 1) row.id += `-${count}`;
  }
  return rows;
}

export function slug(value) {
  return fold(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

export function fold(value) {
  return String(value).toLocaleLowerCase("pl").replaceAll("ł", "l")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function card(row, index) {
  const item = element("article");
  item.id = row.id;
  const photo = element("div", "", "photo");
  const image = element("img");
  image.alt = row.alt;
  image.width = 800;
  image.height = 800;
  image.decoding = "async";
  image.loading = index < 2 ? "eager" : "lazy";
  image.addEventListener("error", () => photo.replaceChildren(
    element("span", "Zdjęcie niedostępne", "photo-unavailable")), { once: true });
  image.src = row.photo;
  photo.append(image);
  const content = element("div", "", "content");
  content.append(element("p", row.store, "store"), element("h3", row.title),
    element("p", row.description, "description"));
  const link = element("a", "Zobacz produkt", "cta");
  const arrow = element("span", "↗");
  arrow.setAttribute("aria-hidden", "true");
  link.append(arrow);
  link.href = row.href;
  link.rel = "sponsored noopener";
  link.setAttribute("aria-label", `Zobacz produkt: ${row.title} (link afiliacyjny)`);
  content.append(element("p", "Reklama | link afiliacyjny", "card-disclosure"), link);
  item.append(photo, content);
  return item;
}


const PAGE = 24;

function start() {
  const search = document.querySelector("#search");
  const status = document.querySelector("#status");
  const products = document.querySelector("#products");
  const categories = document.querySelector("#categories");
  const more = document.querySelector("#more");
  search.disabled = true;

  async function load() {
    try {
      const response = await fetch(`products.json?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok && response.status !== 404) throw new Error("Nie udało się wczytać katalogu.");
      const rows = response.ok ? catalogRows(await response.json()) : [];
      for (const row of rows) row.haystack = fold(`${row.title} ${row.store} ${row.category} ${row.description}`);
      const params = new URLSearchParams(location.search);
      let category = params.get("k") || "";
      let limit = PAGE;
      let pendingHash = location.hash ? decodeURIComponent(location.hash.slice(1)) : "";
      if (params.get("q")) search.value = params.get("q").slice(0, 60);
      const counts = new Map();
      for (const row of rows) counts.set(row.category, (counts.get(row.category) || 0) + 1);
      if (!counts.has(category)) category = "";
      const buttons = new Map();
      for (const name of ["", ...[...counts.keys()].sort((a, b) => a.localeCompare(b, "pl"))]) {
        const button = element("button", name || "Wszystkie");
        button.type = "button";
        button.disabled = rows.length === 0;
        button.append(element("span", String(name ? counts.get(name) : rows.length), "count"));
        button.addEventListener("click", () => { category = name; limit = PAGE; render(); });
        buttons.set(name, button);
        categories.append(button);
      }
      function syncUrl() {
        const next = new URLSearchParams();
        if (category) next.set("k", category);
        if (search.value.trim()) next.set("q", search.value.trim());
        const query = next.toString();
        history.replaceState(null, "", (query ? `?${query}` : location.pathname) + location.hash);
      }
      function render() {
        for (const [name, button] of buttons) button.setAttribute("aria-pressed", String(category === name));
        const words = fold(search.value).split(" ").filter(Boolean);
        const visible = rows.filter(row => (!category || row.category === category) &&
          words.every(word => row.haystack.includes(word)));
        if (pendingHash) {
          const index = visible.findIndex(row => row.id === pendingHash);
          if (index >= limit) limit = Math.ceil((index + 1) / PAGE) * PAGE;
        }
        products.replaceChildren(...visible.slice(0, limit).map(card));
        const rest = visible.length - limit;
        more.hidden = rest <= 0;
        more.textContent = `Pokaż więcej (${rest})`;
        status.textContent = visible.length ? `Produkty: ${Math.min(limit, visible.length)} z ${visible.length}` :
          (rows.length ? "Nie znaleziono produktów. Zmień wyszukiwanie lub kategorię." : "Brak produktów w katalogu.");
        if (pendingHash) {
          document.getElementById(pendingHash)?.scrollIntoView({ behavior: "instant", block: "start" });
          pendingHash = "";
        }
        syncUrl();
      }
      let timer;
      search.disabled = rows.length === 0;
      search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { limit = PAGE; render(); }, 120); });
      search.form?.addEventListener("submit", event => { event.preventDefault(); search.blur(); });
      more.addEventListener("click", () => {
        const first = products.children.length;
        limit += PAGE;
        render();
        products.children[first]?.querySelector("a")?.focus({ preventScroll: true });
      });
      render();
    } catch {
      status.textContent = "Nie udało się wczytać katalogu. Spróbuj ponownie później.";
    }
  }

  load();
}

if (typeof document !== "undefined") start();
