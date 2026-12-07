/**
 * stochastic reader - client-side app.
 * Saves links (organized into lists), and picks a random link matching filters/presets.
 */

// Label stored on log / reading / link-post entries for articles picked from Links.
// (Older entries may carry Wikipedia category labels; those are displayed as-is.)
const CATEGORY_LABELS = {
  my_links: "Links"
};

const READ_LOG_KEY = "random_wiki_read_log";
const USER_LINKS_KEY = "random_wiki_user_links";
const LINK_LISTS_KEY = "random_wiki_link_lists";
const PRESETS_KEY = "random_wiki_presets";
const CURRENTLY_READING_KEY = "random_wiki_currently_reading";
const LINK_POSTS_KEY = "random_wiki_link_posts";
const SELECTOR_STATE_KEY = "random_wiki_selector_state";

// Which link list sections are expanded (persists across re-renders)
let openLinkListIds = new Set();

// Auth state (set when backend is available and user is logged in)
let loggedInUser = null;
let readLogCache = null;
let userLinksCache = null;
let linkListsCache = null;
let presetsCache = null;
let currentlyReadingCache = null;
let linkPostsCache = null;

const fetchOpts = { credentials: "include" };

async function apiFetch(path, options = {}) {
  const res = await fetch(path, { ...fetchOpts, ...options });
  return res;
}

function getReadLog() {
  if (loggedInUser !== null && readLogCache !== null) {
    return readLogCache;
  }
  try {
    const raw = localStorage.getItem(READ_LOG_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveReadLog(log) {
  if (loggedInUser !== null) {
    readLogCache = [...log];
    apiFetch("/api/read-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ log })
    }).catch((e) => console.error("Failed to sync read log:", e));
    return;
  }
  try {
    localStorage.setItem(READ_LOG_KEY, JSON.stringify(log));
  } catch (e) {
    console.error("Failed to save read log:", e);
  }
}

function logArticle(url, title, category) {
  if (!url) return;
  stripArticleFromLinksListsReadingAndLinkPosts(url);
  const log = getReadLog();
  const categoryLabel = CATEGORY_LABELS[category] || category;
  const existing = log.findIndex((e) => e.url === url);
  const entry = { title, url, category: categoryLabel, date: new Date().toISOString(), notes: "" };
  if (existing >= 0) {
    entry.notes = log[existing].notes || "";
    log[existing] = entry;
  } else {
    log.unshift(entry);
  }
  saveReadLog(log);
  renderReadLog();
  renderUserLinks();
  renderCurrentlyReading();
  renderLinkPosts();
  refreshSelector();
}

function updateLogEntryNote(index, notes) {
  const log = getReadLog();
  if (index < 0 || index >= log.length) return;
  log[index] = { ...log[index], notes: (notes || "").trim() };
  saveReadLog(log);
}

function updateLogEntryTitle(index, title) {
  const log = getReadLog();
  if (index < 0 || index >= log.length) return;
  log[index] = { ...log[index], title: (title || "").trim() };
  saveReadLog(log);
}

function removeFromLog(index) {
  const log = getReadLog();
  log.splice(index, 1);
  saveReadLog(log);
  renderReadLog();
}

// --- Currently reading ---

function getCurrentlyReading() {
  if (loggedInUser !== null && currentlyReadingCache !== null) {
    return currentlyReadingCache;
  }
  try {
    const raw = localStorage.getItem(CURRENTLY_READING_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCurrentlyReading(items) {
  if (loggedInUser !== null) {
    currentlyReadingCache = [...items];
    apiFetch("/api/currently-reading", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items })
    }).catch((e) => console.error("Failed to sync currently reading:", e));
    return;
  }
  try {
    localStorage.setItem(CURRENTLY_READING_KEY, JSON.stringify(items));
  } catch (e) {
    console.error("Failed to save currently reading:", e);
  }
}

function addToCurrentlyReading(url, title, category) {
  removeFromLinkPostsByUrl(url);
  const items = getCurrentlyReading();
  if (items.some((e) => e.url === url)) return;
  const categoryLabel = category ? (CATEGORY_LABELS[category] || category) : "";
  items.unshift({
    url,
    title: title || deriveTitleFromUrl(url),
    category: categoryLabel,
    categoryKey: category || "my_links",
    date: new Date().toISOString(),
    notes: ""
  });
  saveCurrentlyReading(items);
  renderCurrentlyReading();
  renderLinkPosts();
}

function removeFromCurrentlyReading(index) {
  const items = getCurrentlyReading();
  items.splice(index, 1);
  saveCurrentlyReading(items);
  renderCurrentlyReading();
}

function renderCurrentlyReading() {
  const container = document.getElementById("currentlyReadingList");
  if (!container) return;
  const items = getCurrentlyReading();
  if (!items.length) {
    container.innerHTML =
      '<p class="currently-reading-empty">Nothing in your reading list. Add articles from Links, the article selector, or the log.</p>';
    return;
  }
  container.innerHTML = items
    .map(
      (e, i) => `
    <div class="currently-reading-entry" data-index="${i}">
      <div class="entry-main">
        <span class="entry-title-wrap"><a href="${escapeHtml(e.url)}" target="_blank">${escapeHtml(e.title)}</a></span>
        <span class="currently-reading-meta">${escapeHtml(e.category || "—")}</span>
      </div>
      <span class="currently-reading-actions">
        <span class="currently-reading-links" data-index="${i}" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-notes="${escapeHtml(e.notes || "")}">Links</span>
        <span class="currently-reading-link-posts" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-category-key="${escapeHtml(e.categoryKey || "my_links")}">Link posts</span>
        <span class="currently-reading-log" data-index="${i}" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-category-key="${escapeHtml(e.categoryKey || "my_links")}">Log</span>
        <span class="currently-reading-remove" data-index="${i}">Remove</span>
      </span>
    </div>`
    )
    .join("");
  container.querySelectorAll(".currently-reading-links").forEach((el) => {
    el.addEventListener("click", () => {
      removeFromCurrentlyReading(Number(el.dataset.index));
      addUserLink(el.dataset.url, el.dataset.title, el.dataset.notes);
    });
  });
  container.querySelectorAll(".currently-reading-link-posts").forEach((el) => {
    el.addEventListener("click", () => {
      addToLinkPosts(el.dataset.url, el.dataset.title, el.dataset.categoryKey || "my_links");
    });
  });
  container.querySelectorAll(".currently-reading-log").forEach((el) => {
    el.addEventListener("click", () => {
      logArticle(el.dataset.url, el.dataset.title, el.dataset.categoryKey || "my_links");
    });
  });
  container.querySelectorAll(".currently-reading-remove").forEach((el) => {
    el.addEventListener("click", () => {
      const entry = getCurrentlyReading()[Number(el.dataset.index)];
      const url = entry?.url;
      if (url) removeLinkCompletely(url);
      else removeFromCurrentlyReading(Number(el.dataset.index));
    });
  });
}

// --- Link posts (parallel queue to currently reading) ---

function getLinkPosts() {
  if (loggedInUser !== null && linkPostsCache !== null) {
    return linkPostsCache;
  }
  try {
    const raw = localStorage.getItem(LINK_POSTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLinkPosts(items) {
  if (loggedInUser !== null) {
    linkPostsCache = [...items];
    apiFetch("/api/link-posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items })
    }).catch((e) => console.error("Failed to sync link posts:", e));
    return;
  }
  try {
    localStorage.setItem(LINK_POSTS_KEY, JSON.stringify(items));
  } catch (e) {
    console.error("Failed to save link posts:", e);
  }
}

function removeFromLinkPostsByUrl(url) {
  if (!url) return;
  const items = getLinkPosts();
  const idx = items.findIndex((e) => e.url === url);
  if (idx < 0) return;
  items.splice(idx, 1);
  saveLinkPosts(items);
}

function addToLinkPosts(url, title, category) {
  if (!url) return;
  if (getLinkPosts().some((e) => e.url === url)) return;
  stripArticleFromLinksListsReadingAndLinkPosts(url);
  const categoryLabel = category ? (CATEGORY_LABELS[category] || category) : "";
  const items = getLinkPosts();
  items.unshift({
    url,
    title: title || deriveTitleFromUrl(url),
    category: categoryLabel,
    categoryKey: category || "my_links",
    date: new Date().toISOString(),
    notes: ""
  });
  saveLinkPosts(items);
  renderLinkPosts();
  renderUserLinks();
  renderCurrentlyReading();
  refreshSelector();
}

function renderLinkPosts() {
  const container = document.getElementById("linkPostsList");
  if (!container) return;
  const items = getLinkPosts();
  if (!items.length) {
    container.innerHTML =
      '<p class="link-posts-empty">Nothing in link posts. Add articles from Links, the article selector, the log, or currently reading.</p>';
    return;
  }
  container.innerHTML = items
    .map(
      (e, i) => `
    <div class="link-posts-entry" data-index="${i}">
      <div class="entry-main">
        <span class="entry-title-wrap"><a href="${escapeHtml(e.url)}" target="_blank">${escapeHtml(e.title)}</a></span>
        <span class="link-posts-meta">${escapeHtml(e.category || "—")}</span>
      </div>
      <span class="link-posts-actions">
        <span class="link-posts-reading" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-category-key="${escapeHtml(e.categoryKey || "my_links")}">Reading</span>
        <span class="link-posts-links" data-index="${i}" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-notes="${escapeHtml(e.notes || "")}">Links</span>
        <span class="link-posts-log" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-category-key="${escapeHtml(e.categoryKey || "my_links")}">Log</span>
        <span class="link-posts-remove" data-index="${i}">Remove</span>
      </span>
    </div>`
    )
    .join("");
  container.querySelectorAll(".link-posts-reading").forEach((el) => {
    el.addEventListener("click", () => {
      addToCurrentlyReading(el.dataset.url, el.dataset.title, el.dataset.categoryKey || "my_links");
    });
  });
  container.querySelectorAll(".link-posts-links").forEach((el) => {
    el.addEventListener("click", () => {
      removeFromLinkPostsByUrl(el.dataset.url);
      addUserLink(el.dataset.url, el.dataset.title, el.dataset.notes);
      renderLinkPosts();
      renderUserLinks();
    });
  });
  container.querySelectorAll(".link-posts-log").forEach((el) => {
    el.addEventListener("click", () => {
      logArticle(el.dataset.url, el.dataset.title, el.dataset.categoryKey || "my_links");
    });
  });
  container.querySelectorAll(".link-posts-remove").forEach((el) => {
    el.addEventListener("click", () => {
      const entry = getLinkPosts()[Number(el.dataset.index)];
      const url = entry?.url;
      if (url) removeLinkCompletely(url);
    });
  });
}

// --- User links ---

/** Removes BOM / zero-width chars typical of rich-text or PDF paste. */
function stripUrlPasteJunk(input) {
  return String(input || "")
    .replace(/^\uFEFF/, "")
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, "")
    .trim();
}

/** First http(s) URL in a string (e.g. pasted from HTML, email, or prose before the link). */
function extractFirstHttpUrl(input) {
  const s = stripUrlPasteJunk(input);
  if (!s) return null;
  const m = s.match(/https?:\/\/[^\s<>"'`>]+/i);
  return m ? m[0] : null;
}

function parseHttpUrlCandidate(s) {
  let t = stripUrlPasteJunk(s);
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) {
    const inner = extractFirstHttpUrl(t);
    if (inner) t = inner;
    else t = "https://" + t;
  }
  try {
    new URL(t);
    return t;
  } catch {
    return null;
  }
}

function normalizeUrl(input) {
  const raw = stripUrlPasteJunk(input);
  if (!raw) return null;

  const candidates = [];
  let primary = raw;
  if (primary.startsWith("<") && primary.endsWith(">")) {
    primary = stripUrlPasteJunk(primary.slice(1, -1));
  }
  candidates.push(primary);
  const extracted = extractFirstHttpUrl(raw);
  if (extracted && extracted !== primary) {
    candidates.push(extracted);
  }

  for (let i = 0; i < candidates.length; i++) {
    const u = parseHttpUrlCandidate(candidates[i]);
    if (u) return u;
  }
  return null;
}

function deriveTitleFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes("wikipedia.org") && u.pathname.startsWith("/wiki/")) {
      return decodeURIComponent(u.pathname.split("/wiki/")[1] || "").replace(/_/g, " ") || "Untitled";
    }
    const path = u.pathname.replace(/\/+$/, "").split("/").pop() || "";
    const pathDecoded = decodeURIComponent(path);
    return pathDecoded || u.hostname || "Untitled";
  } catch {
    return "Untitled";
  }
}

function getUserLinks() {
  if (loggedInUser !== null && userLinksCache !== null) {
    return userLinksCache;
  }
  try {
    const raw = localStorage.getItem(USER_LINKS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveUserLinks(links) {
  if (loggedInUser !== null) {
    userLinksCache = [...links];
    apiFetch("/api/user-links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ links })
    }).catch((e) => console.error("Failed to sync user links:", e));
    return;
  }
  try {
    localStorage.setItem(USER_LINKS_KEY, JSON.stringify(links));
  } catch (e) {
    console.error("Failed to save user links:", e);
  }
}

function addUserLinks(urlInput, listIds = []) {
  const urlStrings = (urlInput || "")
    .split(/[,\n;\r\u2028\u2029]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const links = getUserLinks();
  const added = [];
  for (let i = 0; i < urlStrings.length; i++) {
    const url = normalizeUrl(urlStrings[i]);
    if (!url || links.some((l) => l.url === url) || added.some((a) => a.url === url)) continue;
    const title = deriveTitleFromUrl(url);
    added.push({ url, title, date: new Date().toISOString(), notes: "" });
  }
  if (!added.length) return 0;
  links.push(...added);
  saveUserLinks(links);
  for (const a of added) {
    for (const listId of listIds) {
      addUrlToList(listId, a.url);
    }
  }
  renderUserLinks();
  renderAddLinkLists();
  return added.length;
}

function updateUserLinkNote(index, notes) {
  const links = getUserLinks();
  if (index < 0 || index >= links.length) return;
  links[index] = { ...links[index], notes: (notes || "").trim() };
  saveUserLinks(links);
}

function updateUserLinkTitle(index, title) {
  const links = getUserLinks();
  if (index < 0 || index >= links.length) return;
  const trimmed = (title || "").trim();
  links[index] = { ...links[index], title: trimmed || deriveTitleFromUrl(links[index].url) };
  saveUserLinks(links);
}

function removeUserLink(index) {
  const links = getUserLinks();
  links.splice(index, 1);
  saveUserLinks(links);
  renderUserLinks();
}

function removeUserLinkByUrl(url) {
  const links = getUserLinks();
  const idx = links.findIndex((l) => l.url === url);
  if (idx >= 0) {
    links.splice(idx, 1);
    saveUserLinks(links);
    renderUserLinks();
  }
}

/**
 * Remove a link entirely from the database and from all lists it appears in
 * (user links, link lists, currently reading, read log).
 */
function removeLinkCompletely(url) {
  if (!url) return;
  const links = getUserLinks();
  const hasInLinks = links.some((l) => l.url === url);
  if (hasInLinks) {
    removeUserLinkByUrl(url);
  }
  const linkLists = getLinkLists();
  for (const list of linkLists) {
    if (list.urls.includes(url)) {
      removeUrlFromList(list.id, url);
    }
  }
  const cr = getCurrentlyReading();
  const crIdx = cr.findIndex((e) => e.url === url);
  if (crIdx >= 0) {
    removeFromCurrentlyReading(crIdx);
  }
  const lp = getLinkPosts();
  const lpIdx = lp.findIndex((e) => e.url === url);
  if (lpIdx >= 0) {
    lp.splice(lpIdx, 1);
    saveLinkPosts(lp);
  }
  const log = getReadLog();
  const logIdx = log.findIndex((e) => e.url === url);
  if (logIdx >= 0) {
    removeFromLog(logIdx);
  }
  if (hasInLinks) {
    renderUserLinks();
  }
  renderCurrentlyReading();
  renderLinkPosts();
  renderReadLog();
  refreshSelector();
}

/**
 * Remove `url` from user links, every link list, currently reading, and link posts.
 * Does not modify the read log. Used when moving an article to the log.
 */
function stripArticleFromLinksListsReadingAndLinkPosts(url) {
  if (!url) return;
  const links = getUserLinks();
  const idx = links.findIndex((l) => l.url === url);
  if (idx >= 0) {
    links.splice(idx, 1);
    saveUserLinks(links);
  }
  const linkLists = getLinkLists();
  for (const list of linkLists) {
    if (list.urls.includes(url)) {
      removeUrlFromList(list.id, url);
    }
  }
  const cr = getCurrentlyReading();
  const crIdx = cr.findIndex((e) => e.url === url);
  if (crIdx >= 0) {
    cr.splice(crIdx, 1);
    saveCurrentlyReading(cr);
  }
  const lp = getLinkPosts();
  const lpIdx = lp.findIndex((e) => e.url === url);
  if (lpIdx >= 0) {
    lp.splice(lpIdx, 1);
    saveLinkPosts(lp);
  }
}

function addUserLink(url, title, notes = "") {
  const links = getUserLinks();
  if (links.some((l) => l.url === url)) return;
  links.unshift({
    url,
    title: title || deriveTitleFromUrl(url),
    date: new Date().toISOString(),
    notes: notes || ""
  });
  saveUserLinks(links);
  renderUserLinks();
}

// --- Link lists ---

function getLinkLists() {
  if (loggedInUser !== null && linkListsCache !== null) {
    return linkListsCache;
  }
  try {
    const raw = localStorage.getItem(LINK_LISTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLinkLists(linkLists) {
  if (loggedInUser !== null) {
    linkListsCache = [...linkLists];
    apiFetch("/api/link-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ linkLists })
    }).catch((e) => console.error("Failed to sync link lists:", e));
    return;
  }
  try {
    localStorage.setItem(LINK_LISTS_KEY, JSON.stringify(linkLists));
  } catch (e) {
    console.error("Failed to save link lists:", e);
  }
}

function createLinkListId() {
  return "list_" + Math.random().toString(36).slice(2, 11);
}

function addLinkList(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return null;
  const lists = getLinkLists();
  const list = { id: createLinkListId(), name: trimmed, urls: [] };
  lists.push(list);
  saveLinkLists(lists);
  return list.id;
}

function updateLinkList(listId, name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return;
  const lists = getLinkLists();
  const idx = lists.findIndex((l) => l.id === listId);
  if (idx < 0) return;
  lists[idx] = { ...lists[idx], name: trimmed };
  saveLinkLists(lists);
}

function deleteLinkList(listId) {
  const lists = getLinkLists().filter((l) => l.id !== listId);
  saveLinkLists(lists);
}

function addUrlToList(listId, url) {
  const lists = getLinkLists();
  const list = lists.find((l) => l.id === listId);
  if (!list || list.urls.includes(url)) return;
  list.urls = [...list.urls, url];
  saveLinkLists(lists);
}

function removeUrlFromList(listId, url) {
  const lists = getLinkLists();
  const list = lists.find((l) => l.id === listId);
  if (!list) return;
  list.urls = list.urls.filter((u) => u !== url);
  saveLinkLists(lists);
}

function toggleUrlInList(listId, url) {
  const lists = getLinkLists();
  const list = lists.find((l) => l.id === listId);
  if (!list) return;
  if (list.urls.includes(url)) {
    list.urls = list.urls.filter((u) => u !== url);
  } else {
    list.urls = [...list.urls, url];
  }
  saveLinkLists(lists);
}

function linkListCountHtml(n) {
  const count = Number(n) || 0;
  const label = `${count} link${count === 1 ? "" : "s"}`;
  return `<span class="link-list-count" aria-label="${escapeHtml(label)}">${count}</span>`;
}

// --- Selector filters & presets ---
//
// A filter (also the shape of a saved preset, plus `name`):
//   include: [listId]          lists to draw from; empty = all links
//   match:   "any" | "all"     with 2+ include lists: in any of them, or in all of them
//   exclude: [listId]          skip links in any of these lists
//   age:     { mode: "any" | "older" | "newer", amount: number, unit: "days" | "weeks" | "months" }
//            older = added more than N units ago; newer = added within the last N units

const AGE_UNITS = ["days", "weeks", "months"];

function defaultFilter() {
  return { include: [], match: "any", exclude: [], age: { mode: "any", amount: 1, unit: "months" } };
}

function normalizeFilter(f) {
  const d = defaultFilter();
  if (!f || typeof f !== "object") return d;
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && x))] : []);
  const age = f.age && typeof f.age === "object" ? f.age : {};
  const amount = Math.floor(Number(age.amount));
  return {
    include: ids(f.include),
    match: f.match === "all" ? "all" : "any",
    exclude: ids(f.exclude),
    age: {
      mode: ["older", "newer"].includes(age.mode) ? age.mode : "any",
      amount: amount > 0 ? amount : 1,
      unit: AGE_UNITS.includes(age.unit) ? age.unit : "months"
    }
  };
}

/**
 * Convert a stored preset to the current shape. Presets saved before Wikipedia was removed
 * used { wikipediaCategories, includeMyLinks, linkListIds }; those with link sources are
 * migrated, Wikipedia-only ones are dropped (returns null).
 */
function normalizePreset(p) {
  if (!p || typeof p !== "object") return null;
  const name = String(p.name || "").trim() || "Preset";
  if ("include" in p || "exclude" in p || "age" in p) {
    return { name, ...normalizeFilter(p) };
  }
  if (p.includeMyLinks) return { name, ...defaultFilter() };
  const listIds = Array.isArray(p.linkListIds) ? p.linkListIds : [];
  if (listIds.length) return { name, ...normalizeFilter({ include: listIds }) };
  return null;
}

let currentFilter = loadSelectorState();

function loadSelectorState() {
  try {
    return normalizeFilter(JSON.parse(localStorage.getItem(SELECTOR_STATE_KEY) || "null"));
  } catch {
    return defaultFilter();
  }
}

function setCurrentFilter(f) {
  currentFilter = normalizeFilter(f);
  try {
    localStorage.setItem(SELECTOR_STATE_KEY, JSON.stringify(currentFilter));
  } catch {
    // ignore
  }
  refreshSelector();
}

function getAgeCutoff(age, now = new Date()) {
  const d = new Date(now);
  if (age.unit === "days") d.setDate(d.getDate() - age.amount);
  else if (age.unit === "weeks") d.setDate(d.getDate() - 7 * age.amount);
  else d.setMonth(d.getMonth() - age.amount);
  return d.getTime();
}

/** Links (from the Links section) that satisfy the filter. */
function getMatchingLinks(filter) {
  const f = normalizeFilter(filter);
  const listUrls = new Map(getLinkLists().map((l) => [l.id, new Set(l.urls)]));
  // Ignore lists that have since been deleted; if every included list is gone, nothing matches.
  const include = f.include.filter((id) => listUrls.has(id));
  const exclude = f.exclude.filter((id) => listUrls.has(id));
  if (f.include.length && !include.length) return [];
  const cutoff = f.age.mode === "any" ? null : getAgeCutoff(f.age);

  return getUserLinks().filter((link) => {
    const inList = (id) => listUrls.get(id).has(link.url);
    if (include.length) {
      const ok = f.match === "all" ? include.every(inList) : include.some(inList);
      if (!ok) return false;
    }
    if (exclude.some(inList)) return false;
    if (cutoff !== null) {
      const t = Date.parse(link.date);
      // Links without a date predate date tracking, so count them as old.
      if (Number.isNaN(t)) return f.age.mode === "older";
      if (f.age.mode === "older" ? t > cutoff : t < cutoff) return false;
    }
    return true;
  });
}

function getListName(id) {
  return getLinkLists().find((l) => l.id === id)?.name || null;
}

function describeAge(age) {
  if (age.mode === "any") return "";
  const unit = age.amount === 1 ? age.unit.slice(0, -1) : age.unit;
  return age.mode === "older"
    ? `added over ${age.amount} ${unit} ago`
    : `added in last ${age.amount} ${unit}`;
}

/** Short human-readable summary, e.g. "Physics or Math · not Fiction · added over 1 month ago". */
function describeFilter(filter) {
  const f = normalizeFilter(filter);
  const parts = [];
  const incNames = f.include.map(getListName).filter(Boolean);
  if (!f.include.length) parts.push("All links");
  else if (!incNames.length) parts.push("(deleted lists)");
  else parts.push(incNames.join(f.match === "all" ? " and " : " or "));
  const excNames = f.exclude.map(getListName).filter(Boolean);
  if (excNames.length) parts.push("not " + excNames.join(", "));
  const age = describeAge(f.age);
  if (age) parts.push(age);
  return parts.join(" · ");
}

function getPresets() {
  let raw;
  if (loggedInUser !== null && presetsCache !== null) {
    raw = presetsCache;
  } else {
    try {
      raw = JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]");
    } catch {
      raw = [];
    }
  }
  return (Array.isArray(raw) ? raw : []).map(normalizePreset).filter(Boolean);
}

function savePresets(presets) {
  if (loggedInUser !== null) {
    presetsCache = [...presets];
    apiFetch("/api/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ presets })
    }).catch((e) => console.error("Failed to sync presets:", e));
    return;
  }
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  } catch (e) {
    console.error("Failed to save presets:", e);
  }
}

function renderPresets() {
  const container = document.getElementById("presetsList");
  if (!container) return;
  const presets = getPresets();
  if (!presets.length) {
    container.innerHTML =
      '<span class="read-log-empty">No presets yet. Set up the filters above and save them as a preset for one-click picks.</span>';
    return;
  }
  container.innerHTML = presets
    .map((p, i) => {
      const desc = describeFilter(p);
      const count = getMatchingLinks(p).length;
      return `<span class="preset-chip" data-index="${i}" title="${escapeHtml(desc)}">
        <span class="preset-text">
          <span class="preset-name">${escapeHtml(p.name)} <span class="preset-count">${count}</span></span>
          <span class="preset-desc">${escapeHtml(desc)}</span>
        </span>
        <span class="preset-go">Go</span>
        <span class="preset-delete" data-index="${i}" title="Delete preset">×</span>
      </span>`;
    })
    .join("");
  container.querySelectorAll(".preset-chip").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.classList.contains("preset-delete")) {
        e.stopPropagation();
        const idx = Number(e.target.dataset.index);
        const preset = getPresets()[idx];
        if (!preset || !confirm(`Delete preset "${preset.name}"?`)) return;
        savePresets(getPresets().filter((_, i) => i !== idx));
        renderPresets();
        return;
      }
      const preset = getPresets()[Number(el.dataset.index)];
      if (!preset) return;
      setCurrentFilter(preset);
      fetchArticle();
    });
  });
}

function openPresetModal() {
  const modal = document.getElementById("presetModal");
  const nameInput = document.getElementById("presetNameInput");
  const summary = document.getElementById("presetModalSummary");
  if (!modal || !nameInput) return;
  nameInput.value = "";
  if (summary) summary.textContent = describeFilter(currentFilter);
  modal.classList.add("visible");
  nameInput.focus();
}

function closePresetModal() {
  const modal = document.getElementById("presetModal");
  if (modal) modal.classList.remove("visible");
}

function savePresetFromModal() {
  const nameInput = document.getElementById("presetNameInput");
  const name = (nameInput?.value || "").trim();
  if (!name) {
    alert("Please enter a preset name.");
    return;
  }
  const presets = getPresets();
  presets.push({ name, ...normalizeFilter(currentFilter) });
  savePresets(presets);
  renderPresets();
  closePresetModal();
}

function renderAddLinkLists() {
  const container = document.getElementById("addLinkListsContainer");
  if (!container) return;
  const lists = getLinkLists();
  if (!lists.length) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML =
    '<span class="add-link-lists-label">Add to lists:</span> ' +
    lists
      .map(
        (l) =>
          `<label><input type="checkbox" class="add-link-list-check" data-list-id="${escapeHtml(l.id)}"> ${escapeHtml(l.name)} ${linkListCountHtml(l.urls.length)}</label>`
      )
      .join("");
}

function getSelectedAddLinkListIds() {
  return Array.from(document.querySelectorAll(".add-link-list-check:checked")).map(
    (el) => el.dataset.listId
  );
}

/** Renders a URL that appears in a list but has no matching user link (stale reference). */
function renderOrphanListEntry(url, listId) {
  return `
    <div class="user-link-entry user-link-entry-orphan" data-url="${escapeHtml(url)}" data-list-id="${escapeHtml(listId)}">
      <div class="entry-main">
        <span class="entry-title-wrap"><a href="${escapeHtml(url)}" target="_blank">${escapeHtml(deriveTitleFromUrl(url))}</a></span>
        <span class="user-link-meta">Not in your links</span>
      </div>
      <span class="user-link-actions">
        <span class="user-link-remove-from-list" data-list-id="${escapeHtml(listId)}" data-url="${escapeHtml(url)}">Remove from list</span>
      </span>
    </div>`;
}

function renderLinkEntry(link, index) {
  return `
    <div class="user-link-entry" data-index="${index}" data-url="${escapeHtml(link.url)}">
      <div class="entry-main">
        <span class="entry-title-wrap"><a href="${escapeHtml(link.url)}" target="_blank">${escapeHtml(link.title || link.url)}</a></span>
        <span class="user-link-meta">${escapeHtml(link.date ? formatLogDate(link.date) : "—")}</span>
        <input type="text" class="entry-note" data-index="${index}" placeholder="Add note..." value="${escapeHtml(link.notes || "")}" />
      </div>
      <span class="user-link-actions">
        <span class="user-link-edit" data-index="${index}">Edit</span>
        <span class="user-link-add-to-list" data-url="${escapeHtml(link.url)}">
          <span class="user-link-add-to-list-trigger">Lists</span>
          <div class="user-link-add-to-list-panel"></div>
        </span>
        <span class="user-link-reading" data-index="${index}" data-url="${escapeHtml(link.url)}" data-title="${escapeHtml(link.title || deriveTitleFromUrl(link.url))}">Reading</span>
        <span class="user-link-link-posts" data-url="${escapeHtml(link.url)}" data-title="${escapeHtml(link.title || deriveTitleFromUrl(link.url))}">Link posts</span>
        <span class="user-link-log" data-index="${index}" data-url="${escapeHtml(link.url)}" data-title="${escapeHtml(link.title || deriveTitleFromUrl(link.url))}">Log</span>
        <span class="user-link-remove" data-index="${index}">Remove</span>
      </span>
    </div>`;
}

function renderUserLinks() {
  const container = document.getElementById("userLinksList");
  if (!container) return;
  const links = getUserLinks();
  const linkLists = getLinkLists();

  if (!links.length && linkLists.length === 0) {
    container.innerHTML = '<p class="my-links-empty">No links yet. Add a URL above.</p>';
    renderAddLinkLists();
    refreshSelector();
    return;
  }

  const urlToIndex = new Map();
  links.forEach((l, i) => urlToIndex.set(l.url, i));

  const urlsInAnyList = new Set();
  linkLists.forEach((list) => list.urls.forEach((u) => urlsInAnyList.add(u)));

  // Capture current open state from DOM before replacing (so re-renders preserve it)
  container.querySelectorAll(".link-list-section.open").forEach((s) => {
    const id = s.getAttribute("data-list-id");
    if (id) openLinkListIds.add(id);
  });

  let html = "";
  const openClass = (id) => (openLinkListIds.has(id) ? " link-list-section open" : " link-list-section");

  if (!links.length && linkLists.length > 0) {
    html += '<p class="my-links-empty">No links yet. Add a URL above.</p>';
  }

  if (linkLists.length === 0) {
    html = `<div class="${openClass("all").trim()}" data-list-id="all">
      <div class="link-list-header">
        <span class="link-list-name">All links ${linkListCountHtml(links.length)}</span>
        <span class="link-list-chevron">&#9662;</span>
      </div>
      <div class="link-list-content">${links.map((e, i) => renderLinkEntry(e, i)).join("")}</div>
    </div>`;
  } else {
    for (const list of linkLists) {
      const listContentHtml =
        list.urls.length === 0
          ? '<p class="link-list-empty-msg">No links in this list.</p>'
          : list.urls
              .map((listUrl) => {
                if (urlToIndex.has(listUrl)) {
                  const idx = urlToIndex.get(listUrl);
                  return renderLinkEntry(links[idx], idx);
                }
                return renderOrphanListEntry(listUrl, list.id);
              })
              .join("");
      html += `<div class="${openClass(list.id).trim()}" data-list-id="${escapeHtml(list.id)}">
        <div class="link-list-header">
          <span class="link-list-name">${escapeHtml(list.name)} ${linkListCountHtml(list.urls.length)}</span>
          <span class="link-list-actions">
            <span class="link-list-rename" data-list-id="${escapeHtml(list.id)}" data-name="${escapeHtml(list.name)}">Rename</span>
            <span class="link-list-delete" data-list-id="${escapeHtml(list.id)}">Delete</span>
          </span>
          <span class="link-list-chevron">&#9662;</span>
        </div>
        <div class="link-list-content">${listContentHtml}</div>
      </div>`;
    }
    const unlistedLinks = links.filter((l) => !urlsInAnyList.has(l.url));
    if (unlistedLinks.length > 0) {
      html += `<div class="${openClass("unlisted").trim()}" data-list-id="unlisted">
        <div class="link-list-header">
          <span class="link-list-name">Unlisted ${linkListCountHtml(unlistedLinks.length)}</span>
          <span class="link-list-chevron">&#9662;</span>
        </div>
        <div class="link-list-content">${unlistedLinks.map((e) => renderLinkEntry(e, urlToIndex.get(e.url))).join("")}</div>
      </div>`;
    }
  }

  container.innerHTML = html;

  container.querySelectorAll(".link-list-header").forEach((h) => {
    h.addEventListener("click", (e) => {
      if (e.target.closest(".link-list-rename") || e.target.closest(".link-list-delete")) return;
      const section = h.closest(".link-list-section");
      if (!section) return;
      const id = section.getAttribute("data-list-id");
      section.classList.toggle("open");
      if (section.classList.contains("open")) openLinkListIds.add(id);
      else openLinkListIds.delete(id);
    });
  });
  container.querySelectorAll(".link-list-rename").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const listId = el.dataset.listId;
      const current = el.dataset.name || "";
      const name = prompt("List name:", current);
      if (name != null && name.trim()) {
        updateLinkList(listId, name.trim());
        renderUserLinks();
        refreshSelector();
      }
    });
  });
  container.querySelectorAll(".link-list-delete").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (confirm("Delete this list? Links will remain in your collection.")) {
        deleteLinkList(el.dataset.listId);
        renderUserLinks();
        refreshSelector();
      }
    });
  });

  container.querySelectorAll(".user-link-edit").forEach((el) => {
    el.addEventListener("click", () => {
      const entry = el.closest(".user-link-entry");
      const index = Number(el.dataset.index);
      const wrap = entry?.querySelector(".entry-title-wrap");
      const link = wrap?.querySelector("a");
      if (!wrap || !link || index < 0) return;
      const linksArr = getUserLinks();
      const currentTitle = (linksArr[index]?.title || linksArr[index]?.url || "").trim();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "entry-title-edit";
      input.value = currentTitle;
      wrap.replaceChild(input, link);
      input.focus();
      input.select();
      const save = () => {
        const val = input.value.trim();
        updateUserLinkTitle(index, val || undefined);
        renderUserLinks();
      };
      input.addEventListener("blur", save);
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          renderUserLinks();
        }
      });
    });
  });

  container.querySelectorAll(".user-link-add-to-list").forEach((addEl) => {
    const url = addEl.dataset.url;
    const trigger = addEl.querySelector(".user-link-add-to-list-trigger");
    const panel = addEl.querySelector(".user-link-add-to-list-panel");
    const lists = getLinkLists();
    panel.innerHTML = lists
      .map((l) => {
        const inList = l.urls.includes(url);
        return `<label><input type="checkbox" ${inList ? "checked" : ""} data-list-id="${escapeHtml(l.id)}"> ${escapeHtml(l.name)} ${linkListCountHtml(l.urls.length)}</label>`;
      })
      .join("");
    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      addEl.classList.toggle("open");
    });
    panel.addEventListener("click", (e) => e.stopPropagation());
    panel.querySelectorAll("input[type=checkbox]").forEach((cb) => {
      cb.addEventListener("change", () => {
        toggleUrlInList(cb.dataset.listId, url);
        renderUserLinks();
        refreshSelector();
      });
    });
  });
  container.querySelectorAll(".user-link-add-to-list").forEach((el) => el.addEventListener("click", (e) => e.stopPropagation()));

  container.querySelectorAll(".user-link-reading").forEach((el) => {
    el.addEventListener("click", () => {
      const index = Number(el.dataset.index);
      removeUserLink(index);
      addToCurrentlyReading(el.dataset.url, el.dataset.title, "my_links");
    });
  });
  container.querySelectorAll(".user-link-link-posts").forEach((el) => {
    el.addEventListener("click", () => {
      addToLinkPosts(el.dataset.url, el.dataset.title, "my_links");
    });
  });
  container.querySelectorAll(".user-link-log").forEach((el) => {
    el.addEventListener("click", () => {
      logArticle(el.dataset.url, el.dataset.title, "my_links");
    });
  });
  container.querySelectorAll(".user-link-remove").forEach((el) => {
    el.addEventListener("click", () => {
      const url = el.closest(".user-link-entry")?.dataset?.url;
      if (url) removeLinkCompletely(url);
    });
  });
  container.querySelectorAll(".user-link-remove-from-list").forEach((el) => {
    el.addEventListener("click", () => {
      const listId = el.dataset.listId;
      const url = el.dataset.url;
      if (listId && url) {
        removeUrlFromList(listId, url);
        renderUserLinks();
        refreshSelector();
      }
    });
  });
  container.querySelectorAll(".user-link-entry .entry-note").forEach((el) => {
    el.addEventListener("blur", () => updateUserLinkNote(Number(el.dataset.index), el.value));
  });

  renderAddLinkLists();
  refreshSelector();
}

function groupLogByMonth(log) {
  const byMonth = new Map();
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    let monthKey = "Unknown";
    try {
      const d = new Date(e.date);
      const year = d.getFullYear();
      const month = d.getMonth();
      monthKey = `${year}-${String(month).padStart(2, "0")}`;
    } catch (_) {}
    if (!byMonth.has(monthKey)) byMonth.set(monthKey, []);
    byMonth.get(monthKey).push({ ...e, _index: i });
  }
  const sortedKeys = [...byMonth.keys()].sort((a, b) => {
    if (a === "Unknown") return 1;
    if (b === "Unknown") return -1;
    return b.localeCompare(a);
  });
  return sortedKeys.map((key) => ({ key, entries: byMonth.get(key) }));
}

function formatMonthHeader(key) {
  if (key === "Unknown") return "Unknown";
  try {
    const [year, month] = key.split("-").map(Number);
    const d = new Date(year, month, 1);
    return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  } catch {
    return key;
  }
}

function renderReadLog() {
  const container = document.getElementById("readLogList");
  if (!container) return;
  const log = getReadLog();
  if (!log.length) {
    container.innerHTML = '<p class="read-log-empty">No articles logged yet.</p>';
    return;
  }
  const collapsedMonths = JSON.parse(localStorage.getItem("readLogCollapsedMonths") || "[]");
  const byMonth = groupLogByMonth(log);
  container.innerHTML = byMonth
    .map(
      ({ key, entries }) => {
        const isOpen = !collapsedMonths.includes(key);
        return `
    <div class="read-log-month ${isOpen ? "open" : ""}" data-month-key="${escapeHtml(key)}">
      <div class="read-log-month-header">
        <span class="read-log-month-chevron">&#9662;</span>
        ${escapeHtml(formatMonthHeader(key))} <span class="read-log-month-count">(${entries.length})</span>
      </div>
      <div class="read-log-month-content">
      ${entries
        .map(
          (e) => `
    <div class="read-log-entry" data-index="${e._index}">
      <div class="entry-main">
        <span class="entry-title-wrap"><a href="${escapeHtml(e.url)}" target="_blank">${escapeHtml(e.title)}</a></span>
        <span class="read-log-meta">${escapeHtml(e.category)} &middot; ${formatLogDate(e.date)}</span>
        <input type="text" class="entry-note" data-index="${e._index}" placeholder="Add note..." value="${escapeHtml(e.notes || "")}" />
      </div>
      <span class="read-log-actions">
        <span class="read-log-edit" data-index="${e._index}">Edit</span>
        <span class="read-log-reading" data-index="${e._index}" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-category-key="${escapeHtml(getCategoryKeyFromLabel(e.category))}">Reading</span>
        <span class="read-log-link-posts" data-index="${e._index}" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-category-key="${escapeHtml(getCategoryKeyFromLabel(e.category))}">Link posts</span>
        <span class="read-log-links" data-index="${e._index}" data-url="${escapeHtml(e.url)}" data-title="${escapeHtml(e.title)}" data-notes="${escapeHtml(e.notes || "")}">Links</span>
        <span class="read-log-remove" data-index="${e._index}">Remove</span>
      </span>
    </div>`
        )
        .join("")}
      </div>
    </div>`;
      }
    )
    .join("");
  container.querySelectorAll(".read-log-month-header").forEach((el) => {
    el.addEventListener("click", () => {
      const section = el.closest(".read-log-month");
      const key = section?.getAttribute("data-month-key");
      if (!key) return;
      const collapsed = JSON.parse(localStorage.getItem("readLogCollapsedMonths") || "[]");
      const idx = collapsed.indexOf(key);
      if (idx >= 0) {
        collapsed.splice(idx, 1);
      } else {
        collapsed.push(key);
      }
      localStorage.setItem("readLogCollapsedMonths", JSON.stringify(collapsed));
      section?.classList.toggle("open");
    });
  });
  container.querySelectorAll(".read-log-edit").forEach((el) => {
    el.addEventListener("click", () => {
      const entry = el.closest(".read-log-entry");
      const index = Number(el.dataset.index);
      const wrap = entry?.querySelector(".entry-title-wrap");
      const link = wrap?.querySelector("a");
      if (!wrap || !link || index < 0) return;
      const currentTitle = (getReadLog()[index]?.title || "").trim();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "entry-title-edit";
      input.value = currentTitle;
      wrap.replaceChild(input, link);
      input.focus();
      input.select();
      const save = () => {
        const val = input.value.trim();
        updateLogEntryTitle(index, val || currentTitle);
        renderReadLog();
      };
      input.addEventListener("blur", save);
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          renderReadLog();
        }
      });
    });
  });
  container.querySelectorAll(".read-log-reading").forEach((el) => {
    el.addEventListener("click", () => {
      removeFromLog(Number(el.dataset.index));
      addToCurrentlyReading(el.dataset.url, el.dataset.title, el.dataset.categoryKey);
    });
  });
  container.querySelectorAll(".read-log-link-posts").forEach((el) => {
    el.addEventListener("click", () => {
      removeFromLog(Number(el.dataset.index));
      addToLinkPosts(el.dataset.url, el.dataset.title, el.dataset.categoryKey);
    });
  });
  container.querySelectorAll(".read-log-links").forEach((el) => {
    el.addEventListener("click", () => {
      removeFromLog(Number(el.dataset.index));
      addUserLink(el.dataset.url, el.dataset.title, el.dataset.notes);
    });
  });
  container.querySelectorAll(".read-log-remove").forEach((el) => {
    el.addEventListener("click", () => {
      const entry = getReadLog()[Number(el.dataset.index)];
      const url = entry?.url;
      if (url) removeLinkCompletely(url);
      else removeFromLog(Number(el.dataset.index));
    });
  });
  container.querySelectorAll(".read-log-entry .entry-note").forEach((el) => {
    el.addEventListener("blur", () => updateLogEntryNote(Number(el.dataset.index), el.value));
  });
}

function formatLogDate(iso) {
  try {
    const d = new Date(iso);
    const dateStr = d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
    const hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    const hour12 = hours % 12 || 12;
    const minStr = String(minutes).padStart(2, "0");
    return `${dateStr}, ${hour12}:${minStr} ${ampm}`;
  } catch {
    return iso;
  }
}

function getCategoryKeyFromLabel(label) {
  return Object.keys(CATEGORY_LABELS).find((k) => CATEGORY_LABELS[k] === label) || "my_links";
}

let lastPickedUrl = null;

/**
 * Main: pick a random link matching the current filters and display it.
 */
function fetchArticle() {
  const resultDiv = document.getElementById("result");
  if (!resultDiv) return;

  if (!getUserLinks().length) {
    resultDiv.innerHTML = "Add some links to your Links section first.";
    return;
  }
  let pool = getMatchingLinks(currentFilter);
  if (!pool.length) {
    resultDiv.innerHTML = `No links match: ${escapeHtml(describeFilter(currentFilter))}.`;
    return;
  }
  // Avoid showing the same link twice in a row when there's a choice.
  if (pool.length > 1) pool = pool.filter((l) => l.url !== lastPickedUrl);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  lastPickedUrl = pick.url;

  const url = pick.url;
  const title = pick.title || deriveTitleFromUrl(url);
  const listNames = getLinkLists()
    .filter((l) => l.urls.includes(url))
    .map((l) => l.name);
  const metaParts = [listNames.length ? `Lists: ${listNames.join(", ")}` : "Unlisted"];
  if (pick.date) metaParts.push(`Added ${formatLogDate(pick.date)}`);
  const attrs = `data-url="${escapeHtml(url)}" data-title="${escapeHtml(title)}" data-category="my_links"`;

  resultDiv.innerHTML = `
    <div>Read: <a href="${escapeHtml(url)}" target="_blank">${escapeHtml(title)}</a></div>
    <div class="meta">${escapeHtml(metaParts.join(" · "))}</div>
    ${pick.notes ? `<div class="meta">Note: ${escapeHtml(pick.notes)}</div>` : ""}
    <div class="meta" style="margin-top: 12px;"><span class="download-link log-article-link" ${attrs}>Log</span> &middot; <span class="add-to-currently-reading-link" ${attrs}>Reading</span> &middot; <span class="add-to-link-posts-link" ${attrs}>Link posts</span> &middot; <span class="remove-link" ${attrs}>Remove</span></div>
  `;

  resultDiv.querySelector(".log-article-link")?.addEventListener("click", (e) => {
    const d = e.currentTarget.dataset;
    logArticle(d.url, d.title, d.category);
  });
  resultDiv.querySelector(".add-to-currently-reading-link")?.addEventListener("click", (e) => {
    const d = e.currentTarget.dataset;
    removeUserLinkByUrl(d.url);
    addToCurrentlyReading(d.url, d.title, d.category);
  });
  resultDiv.querySelector(".add-to-link-posts-link")?.addEventListener("click", (e) => {
    const d = e.currentTarget.dataset;
    removeUserLinkByUrl(d.url);
    addToLinkPosts(d.url, d.title, d.category);
  });
  resultDiv.querySelector(".remove-link")?.addEventListener("click", (e) => {
    removeLinkCompletely(e.currentTarget.dataset.url);
    resultDiv.innerHTML = "Link removed.";
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// --- Auth ---

function updateAuthUI() {
  const loggedOut = document.getElementById("authLoggedOut");
  const loggedIn = document.getElementById("authLoggedIn");
  const usernameEl = document.getElementById("authUsername");
  if (loggedOut && loggedIn && usernameEl) {
    if (loggedInUser) {
      loggedOut.style.display = "none";
      loggedIn.style.display = "";
      usernameEl.textContent = loggedInUser;
    } else {
      loggedOut.style.display = "";
      loggedIn.style.display = "none";
    }
  }
}

async function initAuth() {
  try {
    const res = await apiFetch("/api/me");
    if (!res.ok) return;
    const data = await res.json();
    if (data.username) {
      loggedInUser = data.username;
      const logRes = await apiFetch("/api/read-log");
      if (logRes.ok) {
        const logData = await logRes.json();
        const serverLog = logData.log || [];
        const localLog = (() => {
          try {
            const raw = localStorage.getItem(READ_LOG_KEY);
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        })();
        if (localLog.length && !serverLog.length) {
          readLogCache = localLog;
          saveReadLog(localLog);
        } else {
          readLogCache = serverLog;
        }
      } else {
        readLogCache = [];
      }
      const linksRes = await apiFetch("/api/user-links");
      if (linksRes.ok) {
        const linksData = await linksRes.json();
        const serverLinks = linksData.links || [];
        const localLinks = (() => {
          try {
            const raw = localStorage.getItem(USER_LINKS_KEY);
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        })();
        if (localLinks.length && !serverLinks.length) {
          userLinksCache = localLinks;
          saveUserLinks(localLinks);
        } else {
          userLinksCache = serverLinks;
        }
      } else {
        userLinksCache = [];
      }
      const linkListsRes = await apiFetch("/api/link-lists");
      if (linkListsRes.ok) {
        const linkListsData = await linkListsRes.json();
        const serverLists = linkListsData.linkLists || [];
        const localLists = (() => {
          try {
            const raw = localStorage.getItem(LINK_LISTS_KEY);
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        })();
        if (localLists.length && !serverLists.length) {
          linkListsCache = localLists;
          saveLinkLists(localLists);
        } else {
          linkListsCache = serverLists;
        }
      } else {
        linkListsCache = [];
      }
      const presetsRes = await apiFetch("/api/presets");
      if (presetsRes.ok) {
        const presetsData = await presetsRes.json();
        const serverPresets = presetsData.presets || [];
        const localPresets = (() => {
          try {
            const raw = localStorage.getItem(PRESETS_KEY);
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        })();
        if (localPresets.length && !serverPresets.length) {
          presetsCache = localPresets;
          savePresets(localPresets);
        } else {
          presetsCache = serverPresets;
        }
      } else {
        presetsCache = [];
      }
      const currentlyReadingRes = await apiFetch("/api/currently-reading");
      if (currentlyReadingRes.ok) {
        const crData = await currentlyReadingRes.json();
        const serverCR = crData.items || [];
        const localCR = (() => {
          try {
            const raw = localStorage.getItem(CURRENTLY_READING_KEY);
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        })();
        if (localCR.length && !serverCR.length) {
          currentlyReadingCache = localCR;
          saveCurrentlyReading(localCR);
        } else {
          currentlyReadingCache = serverCR;
        }
      } else {
        currentlyReadingCache = [];
      }
      const linkPostsRes = await apiFetch("/api/link-posts");
      if (linkPostsRes.ok) {
        const lpData = await linkPostsRes.json();
        const serverLP = lpData.items || [];
        const localLP = (() => {
          try {
            const raw = localStorage.getItem(LINK_POSTS_KEY);
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        })();
        if (localLP.length && !serverLP.length) {
          linkPostsCache = localLP;
          saveLinkPosts(localLP);
        } else {
          linkPostsCache = serverLP;
        }
      } else {
        linkPostsCache = [];
      }
    }
  } catch {
    // No backend (e.g. static serve)
  }
  updateAuthUI();
  renderReadLog();
  renderUserLinks();
  renderPresets();
  renderCurrentlyReading();
  renderLinkPosts();
}

function openAuthModal(mode) {
  const modal = document.getElementById("authModal");
  const title = document.getElementById("authModalTitle");
  const submitBtn = document.getElementById("authSubmit");
  const form = document.getElementById("authForm");
  const errorEl = document.getElementById("authError");
  if (!modal || !title || !submitBtn) return;
  errorEl.style.display = "none";
  errorEl.textContent = "";
  form.dataset.mode = mode;
  if (mode === "login") {
    title.textContent = "Log in";
    submitBtn.textContent = "Log in";
  } else {
    title.textContent = "Create account";
    submitBtn.textContent = "Create account";
  }
  modal.classList.add("visible");
}

function closeAuthModal() {
  const modal = document.getElementById("authModal");
  if (modal) modal.classList.remove("visible");
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const form = document.getElementById("authForm");
  const usernameInput = document.getElementById("authUsernameInput");
  const passwordInput = document.getElementById("authPasswordInput");
  const errorEl = document.getElementById("authError");
  const submitBtn = document.getElementById("authSubmit");
  const title = document.getElementById("authModalTitle");
  if (!form || !usernameInput || !passwordInput || !errorEl) return;
  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  const mode = form.dataset.mode || "login";
  errorEl.style.display = "none";
  submitBtn.disabled = true;
  try {
    const path = mode === "login" ? "/api/login" : "/api/register";
    const res = await apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json().catch(() => ({}));
    if (mode === "register") {
      if (!res.ok) {
        const noBackend = res.status === 404 || res.status === 0;
        errorEl.textContent = noBackend
          ? "Login requires the backend. Run `vercel dev` or deploy to Vercel."
          : (data.error || "Registration failed");
        errorEl.style.display = "block";
        return;
      }
      const loginRes = await apiFetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      if (!loginRes.ok) {
        errorEl.textContent = "Account created. Please log in.";
        errorEl.style.display = "block";
        form.dataset.mode = "login";
        title.textContent = "Log in";
        submitBtn.textContent = "Log in";
        return;
      }
      const loginData = await loginRes.json();
      loggedInUser = loginData.username || username;
      const logRes = await apiFetch("/api/read-log");
      if (logRes.ok) {
        const logData = await logRes.json();
        readLogCache = logData.log || [];
      } else {
        readLogCache = [];
      }
      const linksRes = await apiFetch("/api/user-links");
      if (linksRes.ok) {
        const linksData = await linksRes.json();
        userLinksCache = linksData.links || [];
      } else {
        userLinksCache = [];
      }
      const linkListsRes = await apiFetch("/api/link-lists");
      if (linkListsRes.ok) {
        const linkListsData = await linkListsRes.json();
        linkListsCache = linkListsData.linkLists || [];
      } else {
        linkListsCache = [];
      }
      const presetsRes = await apiFetch("/api/presets");
      if (presetsRes.ok) {
        const presetsData = await presetsRes.json();
        presetsCache = presetsData.presets || [];
      } else {
        presetsCache = [];
      }
      const currentlyReadingRes = await apiFetch("/api/currently-reading");
      if (currentlyReadingRes.ok) {
        const crData = await currentlyReadingRes.json();
        currentlyReadingCache = crData.items || [];
      } else {
        currentlyReadingCache = [];
      }
      const linkPostsRes = await apiFetch("/api/link-posts");
      if (linkPostsRes.ok) {
        const lpData = await linkPostsRes.json();
        linkPostsCache = lpData.items || [];
      } else {
        linkPostsCache = [];
      }
      closeAuthModal();
      updateAuthUI();
      renderReadLog();
      renderUserLinks();
      renderPresets();
      renderCurrentlyReading();
      renderLinkPosts();
      return;
    }
    if (!res.ok) {
      const noBackend = res.status === 404 || res.status === 0;
      errorEl.textContent = noBackend
        ? "Login requires the backend. Run `vercel dev` or deploy to Vercel."
        : (data.error || "Login failed");
      errorEl.style.display = "block";
      return;
    }
    loggedInUser = data.username || username;
    const logRes = await apiFetch("/api/read-log");
    if (logRes.ok) {
      const logData = await logRes.json();
      readLogCache = logData.log || [];
    } else {
      readLogCache = [];
    }
    const linksRes = await apiFetch("/api/user-links");
    if (linksRes.ok) {
      const linksData = await linksRes.json();
      userLinksCache = linksData.links || [];
    } else {
      userLinksCache = [];
    }
    const linkListsRes = await apiFetch("/api/link-lists");
    if (linkListsRes.ok) {
      const linkListsData = await linkListsRes.json();
      linkListsCache = linkListsData.linkLists || [];
    } else {
      linkListsCache = [];
    }
    const presetsRes = await apiFetch("/api/presets");
    if (presetsRes.ok) {
      const presetsData = await presetsRes.json();
      presetsCache = presetsData.presets || [];
    } else {
      presetsCache = [];
    }
    const currentlyReadingRes = await apiFetch("/api/currently-reading");
    if (currentlyReadingRes.ok) {
      const crData = await currentlyReadingRes.json();
      currentlyReadingCache = crData.items || [];
    } else {
      currentlyReadingCache = [];
    }
    const linkPostsRes = await apiFetch("/api/link-posts");
    if (linkPostsRes.ok) {
      const lpData = await linkPostsRes.json();
      linkPostsCache = lpData.items || [];
    } else {
      linkPostsCache = [];
    }
    closeAuthModal();
    updateAuthUI();
    renderReadLog();
    renderUserLinks();
    renderPresets();
    renderCurrentlyReading();
    renderLinkPosts();
  } catch (err) {
    errorEl.textContent = "Could not connect. Run `vercel dev` or deploy to Vercel.";
    errorEl.style.display = "block";
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleLogout() {
  try {
    await apiFetch("/api/logout", { method: "POST" });
  } catch {
    // ignore
  }
  loggedInUser = null;
  readLogCache = null;
  userLinksCache = null;
  linkListsCache = null;
  presetsCache = null;
  currentlyReadingCache = null;
  linkPostsCache = null;
  updateAuthUI();
  renderReadLog();
  renderUserLinks();
  renderPresets();
  renderCurrentlyReading();
  renderLinkPosts();
}

// --- Article selector UI ---

/** Wire up a multi-select list dropdown bound to currentFilter[key] ("include" or "exclude"). */
function initListDropdown(rootId, key) {
  const root = document.getElementById(rootId);
  const trigger = root?.querySelector(".category-trigger");
  const panel = root?.querySelector(".category-panel");
  if (!root || !trigger || !panel) return;

  const close = () => {
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  };
  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const wasHidden = panel.hidden;
    document.querySelectorAll(".category-panel").forEach((p) => (p.hidden = true));
    if (wasHidden) {
      refreshSelector();
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
    } else {
      close();
    }
  });
  panel.addEventListener("click", (e) => {
    e.stopPropagation();
    if (e.target.closest(".category-panel-done")) {
      close();
      return;
    }
    const opt = e.target.closest(".category-option");
    if (!opt) return;
    e.preventDefault(); // handle the checkbox toggle ourselves
    const id = opt.dataset.value;
    const ids = new Set(currentFilter[key]);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    // A list can't be both included and excluded.
    const other = key === "include" ? "exclude" : "include";
    setCurrentFilter({
      ...currentFilter,
      [key]: [...ids],
      [other]: currentFilter[other].filter((x) => !ids.has(x))
    });
  });
  document.addEventListener("click", close);
}

function renderListDropdown(rootId, key, emptyLabel) {
  const root = document.getElementById(rootId);
  if (!root) return;
  const lists = getLinkLists();
  const selected = new Set(currentFilter[key]);
  const optionsEl = root.querySelector(".category-options");
  if (optionsEl) {
    optionsEl.innerHTML = lists.length
      ? lists
          .map(
            (l) =>
              `<label class="category-option${selected.has(l.id) ? " selected" : ""}" data-value="${escapeHtml(l.id)}" role="option"><input type="checkbox"${selected.has(l.id) ? " checked" : ""}> ${escapeHtml(l.name)} ${linkListCountHtml(l.urls.length)}</label>`
          )
          .join("")
      : '<div class="category-group-label">No lists yet. Create one in Links.</div>';
  }
  const names = currentFilter[key].map(getListName).filter(Boolean);
  const label = root.querySelector(".category-trigger-label");
  if (label) label.textContent = names.length ? names.join(", ") : emptyLabel;
}

/** Re-render the selector controls and match counts from currentFilter. */
function refreshSelector() {
  renderListDropdown("includeDropdown", "include", "All links");
  renderListDropdown("excludeDropdown", "exclude", "Nothing");

  const f = currentFilter;
  const matchSelect = document.getElementById("includeMatchSelect");
  if (matchSelect) {
    matchSelect.value = f.match;
    matchSelect.hidden = f.include.filter(getListName).length < 2;
  }
  const ageMode = document.getElementById("ageModeSelect");
  const ageAmount = document.getElementById("ageAmountInput");
  const ageUnit = document.getElementById("ageUnitSelect");
  const ageSuffix = document.getElementById("ageSuffix");
  if (ageMode) ageMode.value = f.age.mode;
  if (ageAmount && document.activeElement !== ageAmount) ageAmount.value = f.age.amount;
  if (ageUnit) ageUnit.value = f.age.unit;
  const showAge = f.age.mode !== "any";
  [ageAmount, ageUnit].forEach((el) => el && (el.hidden = !showAge));
  if (ageSuffix) ageSuffix.hidden = f.age.mode !== "older";

  const countEl = document.getElementById("matchCount");
  if (countEl) {
    const n = getMatchingLinks(f).length;
    countEl.textContent = `${n} link${n === 1 ? "" : "s"} match`;
  }
  renderPresets();
}

function initSelector() {
  initListDropdown("includeDropdown", "include");
  initListDropdown("excludeDropdown", "exclude");
  document.getElementById("includeMatchSelect")?.addEventListener("change", (e) => {
    setCurrentFilter({ ...currentFilter, match: e.target.value });
  });
  document.getElementById("ageModeSelect")?.addEventListener("change", (e) => {
    setCurrentFilter({ ...currentFilter, age: { ...currentFilter.age, mode: e.target.value } });
  });
  document.getElementById("ageAmountInput")?.addEventListener("input", (e) => {
    const amount = Math.floor(Number(e.target.value));
    if (amount > 0) setCurrentFilter({ ...currentFilter, age: { ...currentFilter.age, amount } });
  });
  document.getElementById("ageAmountInput")?.addEventListener("blur", () => refreshSelector());
  document.getElementById("ageUnitSelect")?.addEventListener("change", (e) => {
    setCurrentFilter({ ...currentFilter, age: { ...currentFilter.age, unit: e.target.value } });
  });
  document.getElementById("goBtn")?.addEventListener("click", () => fetchArticle());
  document.getElementById("resetFiltersBtn")?.addEventListener("click", () => setCurrentFilter(defaultFilter()));
  refreshSelector();
}

// Close "Add to list" dropdown when clicking outside
document.addEventListener("click", () => {
  document.querySelectorAll(".user-link-add-to-list.open").forEach((el) => el.classList.remove("open"));
});

// Wire up when DOM ready
document.addEventListener("DOMContentLoaded", () => {
  initSelector();
  initAuth();
  function tryAddLink() {
    const urlInput = document.getElementById("newLinkInput");
    const listIds = getSelectedAddLinkListIds();
    const count = addUserLinks(urlInput?.value, listIds);
    if (count > 0) {
      if (urlInput) urlInput.value = "";
      document.querySelectorAll(".add-link-list-check:checked").forEach((cb) => { cb.checked = false; });
      return true;
    }
    return false;
  }
  document.getElementById("addListBtn")?.addEventListener("click", () => {
    const input = document.getElementById("newListInput");
    const name = input?.value?.trim();
    if (!name) {
      alert("Please enter a list name.");
      return;
    }
    addLinkList(name);
    if (input) input.value = "";
    renderUserLinks();
    refreshSelector();
  });
  document.getElementById("addLinkBtn")?.addEventListener("click", () => {
    if (!tryAddLink()) alert("Please enter at least one valid URL.");
  });
  document.getElementById("collapseAllListsBtn")?.addEventListener("click", () => {
    openLinkListIds.clear();
    const listEl = document.getElementById("userLinksList");
    listEl?.querySelectorAll(".link-list-section.open").forEach((s) => s.classList.remove("open"));
  });
  document.getElementById("newLinkInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!tryAddLink()) alert("Please enter at least one valid URL.");
    }
  });
  document.getElementById("authLoginLink")?.addEventListener("click", (e) => {
    e.preventDefault();
    openAuthModal("login");
  });
  document.getElementById("authRegisterLink")?.addEventListener("click", (e) => {
    e.preventDefault();
    openAuthModal("register");
  });
  document.getElementById("authLogout")?.addEventListener("click", (e) => {
    e.preventDefault();
    handleLogout();
  });
  document.getElementById("authModalClose")?.addEventListener("click", (e) => {
    e.preventDefault();
    closeAuthModal();
  });
  document.getElementById("authForm")?.addEventListener("submit", handleAuthSubmit);
  document.getElementById("authModal")?.addEventListener("click", (e) => {
    if (e.target.id === "authModal") closeAuthModal();
  });
  document.getElementById("savePresetBtn")?.addEventListener("click", () => openPresetModal());
  document.getElementById("presetModalSave")?.addEventListener("click", () => savePresetFromModal());
  document.getElementById("presetModalCancel")?.addEventListener("click", () => closePresetModal());
  document.getElementById("presetNameInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      savePresetFromModal();
    }
  });
  document.getElementById("presetModal")?.addEventListener("click", (e) => {
    if (e.target.id === "presetModal") closePresetModal();
  });
});
