"use strict";

const tabsElement = document.querySelector("#tabs");
const viewsElement = document.querySelector("#tab-views");
const bookmarksElement = document.querySelector("#bookmarks-bar");
const addressBar = document.querySelector("#address-bar");
const settingsDialog = document.querySelector("#settings-dialog");
const cloakToggle = document.querySelector("#cloak-toggle");
const cloakPreset = document.querySelector("#cloak-preset");
const themeSelect = document.querySelector("#theme-select");
const engineSelect = document.querySelector("#engine-select");
const favicon = document.querySelector('link[rel="icon"]');
const defaultFavicon = favicon.href;
const tabs = [];
const chat = {
  socket: null,
  room: "general",
  selfId: "",
  selfRole: "",
  selfIdentity: "",
  users: [],
  serverRooms: [],
  messages: [],
  replyTo: null,
  typingUsers: new Map(),
  typingExpiry: new Map(),
  typingTimer: null,
  unread: 0,
  open: false,
  reconnectDelay: 500,
  lastTypingSent: 0,
  soundContext: null,
};
const DEFAULT_ROOMS = [
  { id: "general", topic: "A place for everyone to hang out.", category: "social" },
  { id: "introductions", topic: "Meet the community and say hello.", category: "social" },
  { id: "art", topic: "Share what you make.", category: "social" },
  { id: "music", topic: "Sounds, playlists, and new discoveries.", category: "social" },
  { id: "rules", topic: "The community guidelines.", category: "info" },
  { id: "announcements", topic: "Official community announcements.", category: "info" },
  { id: "updates", topic: "The latest Nightmare updates.", category: "info" },
  { id: "help", topic: "Get help from the community.", category: "support" },
  { id: "games", topic: "High scores, game nights, and friendly competition.", category: "messages" },
  { id: "links", topic: "Drop something worth a click.", category: "messages" },
  { id: "off-topic", topic: "The conversation goes wherever it goes.", category: "messages" },
];
const CHAT_REACTIONS = ["🔥", "😂", "👍", "💀"];
const CHAT_COLORS = ["#f0445e", "#a176ff", "#42d9b5", "#ffbd59", "#6aa8ff", "#ff7edb"];
let typingStopTimer = null;
let typingIndicatorTimer = null;
let timeoutTicker = null;
let activeAnnouncement = "";
const gifPresets = [
  { label: "Hype", emoji: "🚀", url: "https://media.giphy.com/media/5GoVLqeAOo6PK/giphy.gif" },
  { label: "Laugh", emoji: "😂", url: "https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif" },
  { label: "Clap", emoji: "👏", url: "https://media.giphy.com/media/l0HlQ7LRalQqdWfao/giphy.gif" },
  { label: "Wow", emoji: "😮", url: "https://media.giphy.com/media/udmx3pgdiD7tm/giphy.gif" },
  { label: "Dance", emoji: "🕺", url: "https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif" },
  { label: "Love", emoji: "💜", url: "https://media.giphy.com/media/MDJ9IbxxvDUQM/giphy.gif" },
];
const engines = {
  google: (query) => `https://google.com/search?q=${encodeURIComponent(query)}`,
  duckduckgo: (query) => `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
  brave: (query) => `https://search.brave.com/search?q=${encodeURIComponent(query)}`,
};
const games = [
  { id: "2048", title: "2048", category: "Puzzle", description: "Merge matching tiles to reach 2048.", icon: "2048" },
  { id: "snake", title: "Snake", category: "Arcade", description: "Grow longer, turn carefully, beat your best.", icon: "S" },
  { id: "tetris", title: "Tetris", category: "Puzzle", description: "Fit falling shapes and clear full lines.", icon: "T" },
  { id: "hextris", title: "Hextris", category: "Action", description: "Rotate the hex and match three colors.", icon: "⬡" },
  { id: "minesweeper", title: "Minesweeper", category: "Retro", description: "Mark the mines and reveal every safe tile.", icon: "✳" },
];
const apps = [
  { title: "Google", url: "https://google.com", symbol: "G", className: "google" },
  { title: "YouTube", url: "https://youtube.com", symbol: "▶", className: "youtube" },
  { title: "Discord Web", url: "https://discord.com/app", symbol: "◉", className: "discord" },
  { title: "Spotify Web", url: "https://open.spotify.com", symbol: "≋", className: "spotify" },
  { title: "GitHub", url: "https://github.com", symbol: "⌘", className: "github" },
  { title: "Wikipedia", url: "https://wikipedia.org", symbol: "W", className: "wiki" },
];
let activeTabId = null;
let nextTabId = 1;
let lastEscapeAt = 0;
let activeGameFilter = "All";

function readSetting(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored;
  } catch (error) {
    console.warn(`Could not read ${key} from local storage:`, error);
    return fallback;
  }
}

function writeSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Could not save ${key} to local storage:`, error);
  }
}

function chatIdentity() {
  let identity = readSetting("nightmare-chat-identity", "");
  if (!/^[a-f0-9-]{32,36}$/i.test(identity)) {
    identity = globalThis.crypto?.randomUUID?.() ||
      "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
        const random = Math.random() * 16 | 0;
        return (character === "x" ? random : (random & 3) | 8).toString(16);
      });
    writeSetting("nightmare-chat-identity", identity);
  }
  return identity;
}

function currentTab() {
  return tabs.find((tab) => tab.id === activeTabId);
}

function makeTabButton(tab) {
  const item = document.createElement("div");
  item.className = "tab-shell";
  const button = document.createElement("button");
  button.className = "tab";
  button.type = "button";
  button.setAttribute("aria-label", "Switch to tab");
  button.innerHTML = '<img class="tab-icon" src="/favicon.svg" alt=""><span class="tab-label"></span>';
  button.addEventListener("click", () => activateTab(tab.id));
  const close = document.createElement("button");
  close.className = "tab-close";
  close.type = "button";
  close.setAttribute("aria-label", "Close tab");
  close.title = "Close tab";
  close.textContent = "×";
  close.addEventListener("click", () => closeTab(tab.id));
  item.append(button, close);
  tab.tabShell = item;
  tab.button = button;
  tab.closeButton = close;
  tabsElement.append(item);
  updateTabLabel(tab);
}

function createTab() {
  const tab = {
    id: nextTabId++,
    type: "home",
    title: "New Tab",
    url: "",
    frame: null,
    view: document.createElement("section"),
  };
  tab.view.className = "tab-view";
  tabs.push(tab);
  makeTabButton(tab);
  viewsElement.append(tab.view);
  renderHome(tab);
  activateTab(tab.id);
  return tab;
}

function activateTab(id) {
  activeTabId = id;
  for (const tab of tabs) {
    const active = tab.id === id;
    tab.tabShell.classList.toggle("active", active);
    tab.view.classList.toggle("active", active);
    tab.button.setAttribute("aria-current", active ? "page" : "false");
  }
  updateAddress();
}

function closeTab(id) {
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  const [tab] = tabs.splice(index, 1);
  const wasActive = activeTabId === id;
  tab.tabShell.remove();
  tab.view.remove();
  if (!tabs.length) createTab();
  else if (wasActive) activateTab(tabs[Math.max(0, index - 1)].id);
}

function navigate(input, options = {}) {
  const destination = normalizeAddress(input);
  if (!destination) {
    addressBar.setCustomValidity("Enter a web address or search term.");
    addressBar.reportValidity();
    addressBar.setCustomValidity("");
    return;
  }
  const tab = options.tab || currentTab();
  if (!tab || !window.__uv$config) return;
  tab.type = "web";
  tab.url = destination;
  tab.title = new URL(destination).hostname.replace(/^www\./, "");
  const image = tab.button.querySelector(".tab-icon");
  image.src = `${window.__uv$config.prefix}${window.__uv$config.encodeUrl(`${new URL(destination).origin}/favicon.ico`)}`;
  image.onerror = () => { image.src = "/favicon.svg"; };
  const frame = document.createElement("iframe");
  frame.className = "page-frame";
  frame.title = "Proxied website";
  frame.referrerPolicy = "no-referrer";
  frame.addEventListener("load", () => {
    try {
      const page = frame.contentDocument;
      if (page.title) tab.title = page.title.slice(0, 80);
      installPageInterceptors(frame, tab);
    } catch (error) {
      console.debug("Proxy page does not expose its document:", error);
    }
    updateTabLabel(tab);
    if (tab.id === activeTabId) updateAddress();
  });
  tab.frame = frame;
  tab.view.replaceChildren(frame);
  frame.src = `${window.__uv$config.prefix}${window.__uv$config.encodeUrl(destination)}`;
  updateTabLabel(tab);
  updateAddress();
}

function normalizeAddress(input) {
  const value = String(input || "").trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }
  if (/^[\w-]+(?:\.[\w-]+)+(?:\:\d+)?(?:\/[^\s]*)?$/i.test(value)) return `https://${value}`;
  const search = engines[engineSelect.value] || engines.google;
  return search(value);
}

function unwrapProxyUrl(value) {
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin === window.location.origin && url.pathname.startsWith(window.__uv$config.prefix)) {
      return window.__uv$config.decodeUrl(url.pathname.slice(window.__uv$config.prefix.length));
    }
    return url.href;
  } catch {
    return value;
  }
}

function installPageInterceptors(frame, sourceTab) {
  const page = frame.contentDocument;
  const childWindow = frame.contentWindow;
  if (!page || !childWindow) return;
  try {
    childWindow.open = (url) => {
      if (url) openInternalUrl(unwrapProxyUrl(String(url)));
      return null;
    };
  } catch (error) {
    console.debug("Could not replace proxied window.open:", error);
  }
  if (page.documentElement.dataset.nightmareLinks === "true") return;
  page.documentElement.dataset.nightmareLinks = "true";
  page.addEventListener("click", (event) => {
    const link = event.target.closest?.('a[target="_blank"], a[target="_new"]');
    if (!link || !link.href) return;
    event.preventDefault();
    event.stopPropagation();
    openInternalUrl(unwrapProxyUrl(link.href));
  }, true);
  page.addEventListener("submit", (event) => {
    if (event.target.target === "_blank") {
      event.preventDefault();
      event.stopPropagation();
      const action = event.target.action || sourceTab.url;
      openInternalUrl(unwrapProxyUrl(action));
    }
  }, true);
}

function openInternalUrl(url) {
  const tab = createTab();
  navigate(url, { tab });
}

function updateTabLabel(tab) {
  if (!tab.button) return;
  const label = tab.button.querySelector(".tab-label");
  if (label) label.textContent = tab.title;
  tab.button.title = tab.title;
  if (tab.id === activeTabId && !cloakToggle.checked) {
    document.title = tab.title === "New Tab" ? "Nightmare" : `${tab.title} — Nightmare`;
  }
}

function updateAddress() {
  const tab = currentTab();
  addressBar.value = tab?.url || "";
  if (tab) updateTabLabel(tab);
  const bookmarked = tab?.type === "web" && getBookmarks().some((item) => item.url === tab.url);
  const bookmarkButton = document.querySelector("#bookmark-button");
  bookmarkButton.classList.toggle("is-bookmarked", Boolean(bookmarked));
  bookmarkButton.textContent = bookmarked ? "★" : "☆";
  bookmarkButton.setAttribute("aria-label", bookmarked ? "Remove bookmark" : "Bookmark this page");
}

function renderHome(tab) {
  tab.type = "home";
  tab.url = "";
  tab.title = "New Tab";
  tab.frame = null;
  tab.button.querySelector(".tab-icon").src = "/favicon.svg";
  tab.view.innerHTML = `
    <main class="home-screen">
      <div class="home-copy">
        <div class="nightmare-mark"><span class="mark-sigil">N</span><span>NIGHTMARE</span></div>
        <p class="home-kicker">YOUR WORLD. YOUR RULES.</p>
        <h1>Go beyond the <span>ordinary.</span></h1>
        <p class="home-description">A private window into the wider web.</p>
        <form class="home-search" autocomplete="off">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>
          <input type="text" aria-label="Search or enter an address" placeholder="Search Google or enter a URL" spellcheck="false">
          <button type="submit" aria-label="Search"><svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>
        </form>
        <div class="home-launchers">
          <button class="launcher-card" data-hub="games" type="button"><span class="launcher-glyph">✦</span><span><b>Games</b><small>Arcade, puzzle & more</small></span><span class="launcher-arrow">↗</span></button>
          <button class="launcher-card" data-hub="apps" type="button"><span class="launcher-glyph">◈</span><span><b>Apps</b><small>Your daily destinations</small></span><span class="launcher-arrow">↗</span></button>
        </div>
        <p class="home-footnote">A little less noise. A lot more possibility.</p>
      </div>
      <div class="home-orbit orbit-one"></div><div class="home-orbit orbit-two"></div>
    </main>`;
  tab.view.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    navigate(tab.view.querySelector("input").value);
  });
  tab.view.querySelectorAll("[data-hub]").forEach((button) => {
    button.addEventListener("click", () => showHub(button.dataset.hub));
  });
  updateTabLabel(tab);
  updateAddress();
}

function showHub(kind) {
  const tab = currentTab();
  if (!tab) return;
  tab.type = kind;
  tab.url = "";
  tab.title = kind === "games" ? "Games" : "Apps";
  tab.frame = null;
  tab.button.querySelector(".tab-icon").src = "/favicon.svg";
  tab.view.innerHTML = kind === "games" ? gamesHubMarkup() : appsHubMarkup();
  updateTabLabel(tab);
  updateAddress();
  if (kind === "games") bindGamesHub(tab);
  else bindAppsHub(tab);
}

function gamesHubMarkup() {
  return `
    <main class="hub-page">
      <div class="hub-heading">
        <div><p class="home-kicker">THE ARCADE</p><h1>Games <span>after dark.</span></h1><p>Pick a game. Lose track of time.</p></div>
        <span class="hub-stamp">NIGHTMARE / 01</span>
      </div>
      <form id="game-search-form" class="hub-search"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg><input id="game-search" placeholder="Find a game..." aria-label="Search games"></form>
      <div class="game-filters" role="group" aria-label="Filter games">
        ${["All", "Arcade", "Puzzle", "Action", "Retro"].map((category) => `<button type="button" class="filter-chip${category === "All" ? " active" : ""}" data-category="${category}">${category}</button>`).join("")}
      </div>
      <div id="game-grid" class="game-grid"></div>
      <form id="custom-game-form" class="custom-game">
        <span class="custom-game-icon">↗</span><div class="custom-game-copy"><b>Bring your own game</b><small>Launch any game or website inside a Nightmare tab.</small></div>
        <input id="custom-game-url" placeholder="Paste a game or site URL" aria-label="Custom game or site URL" required>
        <button class="primary-button" type="submit">Launch</button>
      </form>
    </main>`;
}

function bindGamesHub(tab) {
  const search = tab.view.querySelector("#game-search");
  const grid = tab.view.querySelector("#game-grid");
  const filters = [...tab.view.querySelectorAll(".filter-chip")];
  const draw = () => {
    const query = search.value.trim().toLowerCase();
    const list = games.filter((game) =>
      (activeGameFilter === "All" || game.category === activeGameFilter) &&
      `${game.title} ${game.description} ${game.category}`.toLowerCase().includes(query));
    grid.innerHTML = list.length ? list.map((game, index) => `
      <article class="game-card" style="--card-index:${index}">
        <div class="game-card-art art-${game.id}"><span>${game.icon}</span><i></i></div>
        <div class="game-card-meta"><span class="category-tag">${game.category}</span><span class="game-number">0${games.indexOf(game) + 1}</span></div>
        <h2>${game.title}</h2><p>${game.description}</p>
        <button class="play-game" data-game="${game.id}" type="button">Play now <span>→</span></button>
      </article>`).join("") : '<p class="empty-games">No games found. Try another search.</p>';
    grid.querySelectorAll("[data-game]").forEach((button) => {
      button.addEventListener("click", () => launchGame(games.find((game) => game.id === button.dataset.game)));
    });
  };
  filters.forEach((button) => button.addEventListener("click", () => {
    activeGameFilter = button.dataset.category;
    filters.forEach((item) => item.classList.toggle("active", item === button));
    draw();
  }));
  search.addEventListener("input", draw);
  tab.view.querySelector("#game-search-form").addEventListener("submit", (event) => event.preventDefault());
  tab.view.querySelector("#custom-game-form").addEventListener("submit", (event) => {
    event.preventDefault();
    openInternalUrl(tab.view.querySelector("#custom-game-url").value);
  });
  draw();
}

function launchGame(game) {
  if (!game) return;
  const tab = createTab();
  tab.type = "game";
  tab.title = game.title;
  tab.url = "";
  tab.view.innerHTML = `<main class="game-room"><div class="game-room-bar"><div><span class="room-indicator"></span><span class="room-title">${game.title}</span><span class="room-tag">NIGHTMARE ARCADE</span></div><button class="game-fullscreen secondary-button" type="button">⛶ Fullscreen</button></div><iframe class="game-frame" title="${game.title} game"></iframe></main>`;
  tab.frame = tab.view.querySelector("iframe");
  tab.frame.srcdoc = gameDocument(game.id);
  tab.view.querySelector(".game-fullscreen").addEventListener("click", () => toggleFullscreen(tab.frame));
  updateTabLabel(tab);
  updateAddress();
}

function appsHubMarkup() {
  return `
    <main class="hub-page apps-page">
      <div class="hub-heading">
        <div><p class="home-kicker">YOUR WORKSPACE</p><h1>Apps <span>on demand.</span></h1><p>The things you use, one click away.</p></div>
        <span class="hub-stamp">NIGHTMARE / 02</span>
      </div>
      <div class="app-grid">${apps.map((app, index) => `
        <button class="app-card" data-url="${app.url}" type="button" style="--card-index:${index}">
          <span class="app-icon ${app.className}">${app.symbol}</span><span class="app-card-copy"><b>${app.title}</b><small>Open in Nightmare</small></span><span class="launcher-arrow">↗</span>
        </button>`).join("")}
      </div>
      <p class="apps-footnote">Every destination stays inside your Nightmare workspace.</p>
    </main>`;
}

function bindAppsHub(tab) {
  tab.view.querySelectorAll("[data-url]").forEach((button) => {
    button.addEventListener("click", () => navigate(button.dataset.url, { tab }));
  });
}

function toggleFullscreen(element) {
  if (!element) return;
  if (document.fullscreenElement) document.exitFullscreen?.();
  else element.requestFullscreen?.().catch((error) => console.warn("Fullscreen is unavailable:", error));
}

function getBookmarks() {
  try {
    return JSON.parse(localStorage.getItem("nightmare-bookmarks") || "[]");
  } catch (error) {
    console.warn("Could not read bookmarks:", error);
    return [];
  }
}

function saveBookmarks(bookmarks) {
  writeSetting("nightmare-bookmarks", JSON.stringify(bookmarks));
  renderBookmarks();
}

function renderBookmarks() {
  const bookmarks = getBookmarks();
  bookmarksElement.replaceChildren();
  if (!bookmarks.length) {
    bookmarksElement.innerHTML = '<span class="bookmarks-hint">Your starred pages will live here</span>';
    return;
  }
  for (const bookmark of bookmarks) {
    const item = document.createElement("div");
    item.className = "bookmark-item";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "bookmark-link";
    open.title = bookmark.url;
    open.textContent = bookmark.title || new URL(bookmark.url).hostname;
    open.addEventListener("click", () => navigate(bookmark.url));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "bookmark-remove";
    remove.setAttribute("aria-label", `Remove ${open.textContent} bookmark`);
    remove.textContent = "×";
    remove.addEventListener("click", () => saveBookmarks(getBookmarks().filter((entry) => entry.url !== bookmark.url)));
    item.append(open, remove);
    bookmarksElement.append(item);
  }
}

function toggleBookmark() {
  const tab = currentTab();
  if (!tab || tab.type !== "web" || !tab.url) return;
  const bookmarks = getBookmarks();
  if (bookmarks.some((item) => item.url === tab.url)) saveBookmarks(bookmarks.filter((item) => item.url !== tab.url));
  else saveBookmarks([...bookmarks, { url: tab.url, title: tab.title }]);
  updateAddress();
}

function setCloaking(enabled) {
  if (!enabled) {
    const tab = currentTab();
    document.title = tab?.title && !["New Tab", "Games", "Apps"].includes(tab.title)
      ? `${tab.title} — Nightmare`
      : "Nightmare";
    favicon.href = defaultFavicon;
    return;
  }
  const disguises = {
    drive: ["Google Drive", "#57a773", "D"],
    classroom: ["Google Classroom", "#7964db", "C"],
    canvas: ["Canvas", "#d45a49", "C"],
    wikipedia: ["Wikipedia", "#8993a7", "W"],
  };
  const [title, color, letter] = disguises[cloakPreset.value] || disguises.drive;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${color}"/><text x="32" y="44" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="38" fill="white">${letter}</text></svg>`;
  document.title = title;
  favicon.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function openAboutBlank() {
  const blank = window.open("about:blank", "_blank");
  if (!blank) {
    window.alert("Allow pop-ups for this site to open Nightmare in a blank window.");
    return;
  }
  blank.document.title = "";
  blank.document.documentElement.style.cssText = "height:100%;margin:0;background:#08090d";
  blank.document.body.style.cssText = "height:100%;margin:0;overflow:hidden;background:#08090d";
  const frame = blank.document.createElement("iframe");
  frame.title = "Nightmare";
  frame.src = `${window.location.origin}/`;
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
  blank.document.body.append(frame);
}

function panic() {
  const configured = document.querySelector("#panic-url").value.trim();
  let safeUrl = "https://google.com";
  try {
    const candidate = new URL(configured);
    if (["http:", "https:"].includes(candidate.protocol)) safeUrl = candidate.href;
  } catch (error) {
    console.warn("Invalid panic destination; using Google:", error);
  }
  window.location.replace(safeUrl);
}

function chatSend(payload) {
  if (chat.socket?.readyState === WebSocket.OPEN) chat.socket.send(JSON.stringify(payload));
}

function chatProfile() {
  const identity = chatIdentity();
  const defaultHandle = `user-${identity.replace(/-/g, "").slice(0, 6)}`;
  return {
    name: readSetting("nightmare-chat-name", "Wanderer").slice(0, 24) || "Wanderer",
    handle: readSetting("nightmare-chat-handle", defaultHandle).replace(/^@/, "").slice(0, 24) || defaultHandle,
    color: /^#[0-9a-f]{6}$/i.test(readSetting("nightmare-chat-color", "#f0445e")) ? readSetting("nightmare-chat-color", "#f0445e") : "#f0445e",
    status: readSetting("nightmare-chat-status", "Online").slice(0, 40) || "Online",
    avatarUrl: readSetting("nightmare-chat-avatar", "").slice(0, 500),
    bannerUrl: readSetting("nightmare-chat-banner", "").slice(0, 500),
    identity,
  };
}

function profileInitial(name) {
  return [...(name || "N")].slice(0, 1).join("").toUpperCase();
}

function updateProfileDisplay() {
  const profile = chatProfile();
  const avatar = document.querySelector("#profile-avatar");
  avatar.textContent = profileInitial(profile.name);
  avatar.style.setProperty("--user-color", profile.color);
  document.querySelector("#profile-name").textContent = profile.name;
  document.querySelector("#profile-handle").textContent = `@${profile.handle}`;
  avatar.style.backgroundImage = safeCssImage(profile.avatarUrl);
  const roleSlot = document.querySelector("#profile-role");
  roleSlot.replaceChildren();
  const role = makeRolePill(chat.selfRole, null);
  if (role) roleSlot.append(role);
}

function safeCssImage(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? `url("${url.href.replace(/["\\]/g, "")}")` : "";
  } catch {
    return "";
  }
}

function safeImageUrl(value) {
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]{1,12000}$/i.test(value || "")) return value;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function safeProfileBanner(value) {
  if (/^linear-gradient\((?:135|145|90)deg,\s*#[0-9a-f]{6},\s*#[0-9a-f]{6}\)$/i.test(value || "")) return value;
  return safeCssImage(value);
}

function customChatRooms() {
  try {
    const rooms = JSON.parse(localStorage.getItem("nightmare-chat-rooms") || "[]");
    return Array.isArray(rooms)
      ? rooms.filter((room) => room && /^[a-z0-9-]{1,24}$/.test(room.id) && !DEFAULT_ROOMS.some((known) => known.id === room.id))
      : [];
  } catch (error) {
    console.warn("Could not read custom chat rooms:", error);
    return [];
  }
}

function allChatRooms() {
  const rooms = new Map();
  for (const room of [...DEFAULT_ROOMS, ...customChatRooms()]) rooms.set(room.id, room);
  for (const name of chat.serverRooms) {
    if (!rooms.has(name)) rooms.set(name, { id: name, topic: "A room made by the community." });
  }
  return [...rooms.values()];
}

function renderChatChannels() {
  const navs = {
    messages: document.querySelector("#chat-messages-channels"),
    info: document.querySelector("#chat-info-channels"),
    social: document.querySelector("#chat-social-channels"),
    support: document.querySelector("#chat-support-channels"),
  };
  Object.values(navs).forEach((nav) => nav.replaceChildren());
  const rooms = allChatRooms();
  for (const room of rooms) {
    const category = room.category || "messages";
    const nav = navs[category] || navs.messages;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chat-channel";
    button.classList.toggle("active", room.id === chat.room);
    button.setAttribute("aria-current", room.id === chat.room ? "page" : "false");
    button.innerHTML = '<span class="channel-hash">#</span>';
    const name = document.createElement("span");
    name.className = "channel-name";
    name.textContent = room.id;
    const count = document.createElement("span");
    count.className = "channel-member-count";
    const memberCount = room.id === chat.room ? chat.users.length : 0;
    count.textContent = memberCount ? String(memberCount) : "";
    if (["rules", "announcements", "updates"].includes(room.id)) {
      const lock = document.createElement("span");
      lock.className = "channel-lock";
      lock.textContent = "⌑";
      lock.title = "Owner posts only";
      button.append(name, lock, count);
    } else {
      button.append(name, count);
    }
    button.addEventListener("click", () => joinChatRoom(room.id));
    nav.append(button);
  }
}

function joinChatRoom(name) {
  const cleanName = String(name || "").toLowerCase().trim().replace(/^#/, "")
    .replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
  if (!cleanName) return;
  chat.room = cleanName;
  chat.messages = [];
  chat.users = [];
  chat.locked = false;
  chat.slowmode = 0;
  chat.typingUsers.clear();
  chat.replyTo = null;
  document.querySelector("#active-channel-name").textContent = cleanName;
  const room = allChatRooms().find((entry) => entry.id === cleanName);
  document.querySelector("#active-channel-topic").textContent = room?.topic || "A room made by the community.";
  updateComposerPermissions();
  document.querySelector("#typing-indicator").textContent = "";
  updateReplyPreview();
  renderChatChannels();
  renderMembers();
  renderChatFeed();
  chatSend({ type: "join", room: cleanName, ...chatProfile() });
  if (!DEFAULT_ROOMS.some((entry) => entry.id === cleanName) &&
      !customChatRooms().some((entry) => entry.id === cleanName) &&
      !chat.serverRooms.includes(cleanName)) {
    const rooms = [...customChatRooms(), { id: cleanName, topic: "A room made by the community." }];
    writeSetting("nightmare-chat-rooms", JSON.stringify(rooms));
    renderChatChannels();
  }
}

function createChatRoom() {
  const value = window.prompt("Name your room (letters, numbers, and hyphens):");
  if (!value) return;
  joinChatRoom(value);
}

function renderMembers() {
  const owners = chat.users.filter((user) => user.role === "owner");
  const mods = chat.users.filter((user) => user.role === "mod");
  const regulars = chat.users.filter((user) => !["owner", "mod"].includes(user.role));
  const ownerList = document.querySelector("#owner-list");
  const modList = document.querySelector("#mods-list");
  const onlineList = document.querySelector("#member-list");
  ownerList.replaceChildren(...owners.map((user) => createMemberCard(user)));
  modList.replaceChildren(...mods.map((user) => createMemberCard(user)));
  onlineList.replaceChildren(...regulars.map((user) => createMemberCard(user)));
  document.querySelector("#owner-count").textContent = String(owners.length);
  document.querySelector("#mods-count").textContent = String(mods.length);
  document.querySelector("#members-online-count").textContent = String(chat.users.length);
  document.querySelector("#online-count").textContent = String(chat.users.length);
  document.querySelector("#members-empty").hidden = chat.users.length > 0;
  const self = chat.users.find((user) => user.id === chat.selfId);
  if (self) {
    chat.selfRole = self.role || "";
    updateChatProfile(self);
    updateComposerPermissions();
  }
  renderChatChannels();
}

function createMemberCard(user) {
  const card = document.createElement("article");
  card.className = `member-card${user.id === chat.selfId ? " member-self" : ""}`;
  const banner = document.createElement("div");
  banner.className = "member-banner";
  const background = safeProfileBanner(user.bannerUrl || "");
  if (background) banner.style.backgroundImage = background;
  const body = document.createElement("div");
  body.className = "member-card-body";
  const avatarWrap = document.createElement("div");
  avatarWrap.className = "member-avatar-wrap";
  const avatar = document.createElement("span");
  avatar.className = "member-avatar";
  avatar.style.setProperty("--user-color", user.color || "#f0445e");
  avatar.textContent = profileInitial(user.name);
  avatar.style.backgroundImage = safeCssImage(user.avatarUrl || "");
  const dot = document.createElement("i");
  dot.className = "online-dot";
  avatarWrap.append(avatar, dot);
  const info = document.createElement("div");
  info.className = "member-detail";
  const nameLine = document.createElement("div");
  nameLine.className = "member-name-line";
  const name = document.createElement("b");
  name.textContent = user.name || "Wanderer";
  name.style.color = user.color || "";
  const handle = document.createElement("small");
  handle.textContent = `@${user.handle || "wanderer"}`;
  nameLine.append(name, handle);
  const badges = document.createElement("div");
  badges.className = "member-badges";
  const role = makeRolePill(user.role, user.badge);
  if (role) badges.append(role);
  const status = document.createElement("small");
  status.className = "member-status";
  status.textContent = user.status || "Online";
  info.append(nameLine, badges, status);
  body.append(avatarWrap, info);
  card.append(banner, body);
  if (chat.selfRole && user.id !== chat.selfId &&
      !(chat.selfRole === "mod" && ["owner", "mod"].includes(user.role))) {
    card.classList.add("member-moderatable");
    const actions = moderationActions(user.handle);
    card.append(actions);
    card.addEventListener("click", (event) => {
      if (event.target.closest(".member-moderation")) return;
      card.classList.toggle("show-actions");
    });
  }
  return card;
}

function makeRolePill(role, customBadge) {
  if (customBadge?.label) {
    const pill = document.createElement("span");
    pill.className = `role-pill custom-role-pill${customBadge.label === "AI BOT" ? " ai-bot-badge" : ""}`;
    pill.textContent = customBadge.label;
    pill.style.setProperty("--role-color", customBadge.color || "#a77bff");
    return pill;
  }
  if (!role) return null;
  const pill = document.createElement("span");
  pill.className = `role-pill role-${role}`;
  pill.textContent = role === "owner" ? "OWNER" : role === "mod" ? "MOD" : "NIGHTMARE+";
  return pill;
}

function moderationActions(handle) {
  const actions = document.createElement("div");
  actions.className = "member-moderation";
  const controls = [
    ["timeout", "1m", `/timeout @${handle} 1`],
    ["timeout", "5m", `/timeout @${handle} 5`],
    ["timeout", "1h", `/timeout @${handle} 60`],
    ["kick", "Kick", `/kick @${handle}`],
    ["ban", "Ban", `/ban @${handle}`],
  ];
  for (const [, label, command] of controls) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      chatSend({ type: "command", text: command });
    });
    actions.append(button);
  }
  return actions;
}

function updateComposerPermissions() {
  const readOnly = ["rules", "announcements", "updates"].includes(chat.room) && chat.selfRole !== "owner";
  const locked = chat.locked && !["owner", "mod"].includes(chat.selfRole);
  const restricted = readOnly || locked;
  const input = document.querySelector("#chat-input");
  input.disabled = restricted;
  input.placeholder = readOnly ? "Only the Owner can post in this channel"
    : locked ? "This channel is locked to staff"
      : `Message #${chat.room}${chat.slowmode ? ` · ${chat.slowmode}s slowmode` : ""}`;
  document.querySelector("#chat-composer").classList.toggle("read-only", restricted);
}

function formatMessageTime(timestamp) {
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(timestamp));
}

function renderChatFeed() {
  const feed = document.querySelector("#chat-feed");
  feed.replaceChildren();
  let previous = null;
  for (const message of chat.messages) {
    const grouped = previous && !message.system && !previous.system &&
      previous.userId === message.userId &&
      message.timestamp - previous.timestamp < 5 * 60 * 1000;
    const item = document.createElement("article");
    item.className = `chat-message${grouped ? " grouped" : ""}${message.system ? " system-message" : ""}${message.bot ? " ai-bot-message" : ""}`;
    item.dataset.messageId = message.id;
    if (!grouped) {
      const avatar = document.createElement("div");
      avatar.className = "message-avatar";
      avatar.style.setProperty("--user-color", message.color || "#a8a6b2");
      avatar.textContent = profileInitial(message.name);
      avatar.style.backgroundImage = safeCssImage(message.avatarUrl || "");
      item.append(avatar);
    } else {
      const spacer = document.createElement("div");
      spacer.className = "message-avatar-spacer";
      item.append(spacer);
    }
    const body = document.createElement("div");
    body.className = "message-body";
    if (!grouped) {
      const header = document.createElement("div");
      header.className = "message-header";
      const author = document.createElement("span");
      author.className = "message-author";
      author.textContent = message.name || "Wanderer";
      author.style.color = message.color || "";
      const time = document.createElement("time");
      time.className = "message-time";
      time.dateTime = new Date(message.timestamp).toISOString();
      time.textContent = formatMessageTime(message.timestamp);
      header.append(author);
      const handle = document.createElement("span");
      handle.className = "message-handle";
      handle.textContent = `@${message.handle || "wanderer"}`;
      header.append(handle);
      const role = makeRolePill(message.role, message.badge);
      if (role) header.append(role);
      header.append(time);
      if (message.edited) {
        const edited = document.createElement("span");
        edited.className = "edited-tag";
        edited.textContent = "(edited)";
        header.append(edited);
      }
      body.append(header);
    }
    if (message.replyTo?.text) {
      const quote = document.createElement("div");
      quote.className = "message-quote";
      quote.innerHTML = '<span>↳</span><b></b><span class="quote-text"></span>';
      quote.querySelector("b").textContent = message.replyTo.name || "Wanderer";
      quote.querySelector(".quote-text").textContent = message.replyTo.text;
      body.append(quote);
    }
    const content = document.createElement("p");
    content.className = "message-content";
    content.textContent = message.text;
    body.append(content);
    if (message.attachment) {
      const image = document.createElement("img");
      image.className = "message-attachment";
      image.src = safeImageUrl(message.attachment);
      image.alt = "Shared chat image";
      image.loading = "lazy";
      body.append(image);
    }
    const reactions = document.createElement("div");
    reactions.className = "message-reactions";
    for (const [emoji, users] of Object.entries(message.reactions || {})) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "reaction-pill";
      pill.classList.toggle("reacted", users.includes(chat.selfId));
      pill.textContent = `${emoji} ${users.length}`;
      pill.addEventListener("click", () => chatSend({ type: "reaction", messageId: message.id, emoji }));
      reactions.append(pill);
    }
    if (reactions.childElementCount) body.append(reactions);
    item.append(body);
    if (!message.system) {
      const actions = document.createElement("div");
      actions.className = "message-actions";
      const reply = document.createElement("button");
      reply.type = "button";
      reply.title = "Reply";
      reply.setAttribute("aria-label", "Reply to message");
      reply.textContent = "↶";
      reply.addEventListener("click", () => setReply(message));
      actions.append(reply);
      for (const emoji of CHAT_REACTIONS) {
        const react = document.createElement("button");
        react.type = "button";
        react.title = `React ${emoji}`;
        react.textContent = emoji;
        react.addEventListener("click", () => chatSend({ type: "reaction", messageId: message.id, emoji }));
        actions.append(react);
      }
      if (message.userId === chat.selfId) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.title = "Edit message";
        edit.textContent = "✎";
        edit.addEventListener("click", () => {
          const replacement = window.prompt("Edit message", message.text);
          if (replacement !== null) chatSend({ type: "edit", messageId: message.id, text: replacement });
        });
        actions.append(edit);
      }
      if (message.userId === chat.selfId || chat.selfRole) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.title = "Delete message";
        remove.textContent = "⌫";
        remove.addEventListener("click", () => {
          if (window.confirm("Delete this message?")) chatSend({ type: "delete", messageId: message.id });
        });
        actions.append(remove);
      }
      if (chat.selfRole && message.userId !== chat.selfId &&
          !(chat.selfRole === "mod" && ["owner", "mod"].includes(message.role))) {
        actions.append(moderationActions(message.handle || message.name));
      }
      item.append(actions);
    }
    feed.append(item);
    previous = message;
  }
  requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
}

function setReply(message) {
  chat.replyTo = { id: message.id, name: message.name, text: message.text };
  updateReplyPreview();
  document.querySelector("#chat-input").focus();
}

function updateReplyPreview() {
  const preview = document.querySelector("#reply-preview");
  preview.hidden = !chat.replyTo;
  if (chat.replyTo) {
    const copy = preview.querySelector(".reply-preview-copy");
    copy.replaceChildren();
    const strong = document.createElement("b");
    strong.textContent = `Replying to ${chat.replyTo.name}`;
    const excerpt = document.createElement("span");
    excerpt.textContent = chat.replyTo.text;
    copy.append(strong, excerpt);
  }
}

function updateTypingIndicator() {
  const names = [...chat.typingUsers.values()];
  const indicator = document.querySelector("#typing-indicator");
  indicator.textContent = names.length
    ? `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""} ${names.length === 1 ? "is" : "are"} typing…`
    : "";
}

function updateUnreadBadge() {
  const badge = document.querySelector("#chat-unread");
  badge.hidden = chat.unread === 0;
  badge.textContent = chat.unread > 99 ? "99+" : String(chat.unread);
  document.querySelector("#chat-toggle").classList.toggle("has-unread", chat.unread > 0);
}

function playChatSound() {
  if (readSetting("nightmare-chat-sound", "true") !== "true" ||
      readSetting("nightmare-chat-deafened", "false") === "true") return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    chat.soundContext ||= new AudioContext();
    if (chat.soundContext.state === "suspended") chat.soundContext.resume();
    const oscillator = chat.soundContext.createOscillator();
    const gain = chat.soundContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.035, chat.soundContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, chat.soundContext.currentTime + 0.12);
    oscillator.connect(gain);
    gain.connect(chat.soundContext.destination);
    oscillator.start();
    oscillator.stop(chat.soundContext.currentTime + 0.12);
  } catch (error) {
    console.debug("Chat notification sound unavailable:", error);
  }
}

function setChatOpen(open) {
  chat.open = open;
  const workspace = document.querySelector("#chat-workspace");
  workspace.classList.toggle("open", open);
  workspace.setAttribute("aria-hidden", String(!open));
  const button = document.querySelector("#chat-toggle");
  button.setAttribute("aria-expanded", String(open));
  if (open) {
    chat.unread = 0;
    updateUnreadBadge();
    document.querySelector("#chat-input").focus();
    if (chat.socket?.readyState === WebSocket.OPEN) chatSend({ type: "join", room: chat.room, ...chatProfile() });
  }
}

function updateChatProfile(payload) {
  if (typeof payload.name === "string") {
    writeSetting("nightmare-chat-name", payload.name);
    if (/^#[0-9a-f]{6}$/i.test(payload.color || "")) writeSetting("nightmare-chat-color", payload.color);
    if (typeof payload.status === "string") writeSetting("nightmare-chat-status", payload.status);
    if (typeof payload.handle === "string") writeSetting("nightmare-chat-handle", payload.handle);
    if (typeof payload.avatarUrl === "string") writeSetting("nightmare-chat-avatar", payload.avatarUrl);
    if (typeof payload.bannerUrl === "string") writeSetting("nightmare-chat-banner", payload.bannerUrl);
    if (typeof payload.role === "string") chat.selfRole = payload.role;
    const avatar = document.querySelector("#profile-avatar");
    avatar.textContent = profileInitial(payload.name);
    document.querySelector("#profile-name").textContent = payload.name;
    document.querySelector("#profile-handle").textContent = `@${payload.handle || "wanderer"}`;
    avatar.style.setProperty("--user-color", payload.color || "#f0445e");
    avatar.style.backgroundImage = safeCssImage(payload.avatarUrl || "");
    const roleSlot = document.querySelector("#profile-role");
    roleSlot.replaceChildren();
    const role = makeRolePill(payload.role, payload.badge);
    if (role) roleSlot.append(role);
    updateComposerPermissions();
  }
}

function updateTimeoutBanner(until) {
  clearInterval(timeoutTicker);
  const banner = document.querySelector("#timeout-banner");
  const draw = () => {
    const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1_000));
    if (!seconds) {
      banner.hidden = true;
      clearInterval(timeoutTicker);
      return;
    }
    banner.hidden = false;
    banner.textContent = `You're timed out · ${Math.floor(seconds / 60)}m ${seconds % 60}s remaining`;
  };
  draw();
  timeoutTicker = setInterval(draw, 1_000);
}

function appendPrivateChatLine(text, bot = false) {
  chat.messages.push({
    id: `local-${Date.now()}-${Math.random()}`,
    userId: "nightmare-local",
    name: bot ? "NIGHTMARE AI" : "Nightmare",
    handle: bot ? "nightmare-ai" : "nightmare",
    color: bot ? "#c28bff" : "#a8a6b2",
    badge: bot ? { label: "AI BOT", color: "#a176ff" } : null,
    text,
    timestamp: Date.now(),
    system: true,
    bot,
    reactions: {},
  });
  chat.messages = chat.messages.slice(-50);
  renderChatFeed();
}

function handleChatPayload(data) {
  if (!data || typeof data.type !== "string") return;
  if (data.type === "room-state") {
    chat.room = data.room;
    chat.selfId = data.selfId;
    chat.messages = Array.isArray(data.history) ? data.history : [];
    chat.users = Array.isArray(data.users) ? data.users : [];
    chat.locked = Boolean(data.locked);
    chat.slowmode = Number(data.slowmode) || 0;
    const self = chat.users.find((user) => user.id === chat.selfId);
    chat.selfRole = self?.role || chat.selfRole;
    chat.typingUsers.clear();
    const room = allChatRooms().find((entry) => entry.id === chat.room);
    document.querySelector("#active-channel-name").textContent = chat.room;
    const flags = [chat.locked ? "locked" : "", chat.slowmode ? `${chat.slowmode}s slowmode` : ""].filter(Boolean);
    document.querySelector("#active-channel-topic").textContent = flags.join(" · ") || room?.topic || "A room made by the community.";
    updateComposerPermissions();
    renderChatChannels();
    renderMembers();
    renderChatFeed();
  } else if (data.type === "rooms") {
    chat.serverRooms = Array.isArray(data.rooms)
      ? data.rooms.filter((room) => typeof room === "string" && /^[a-z0-9-]{1,24}$/.test(room))
      : [];
    renderChatChannels();
  } else if (data.type === "members") {
    chat.users = Array.isArray(data.users) ? data.users : [];
    renderMembers();
  } else if (data.type === "room-settings") {
    chat.locked = Boolean(data.locked);
    chat.slowmode = Number(data.slowmode) || 0;
    const flags = [chat.locked ? "locked" : "", chat.slowmode ? `${chat.slowmode}s slowmode` : ""].filter(Boolean);
    const room = allChatRooms().find((entry) => entry.id === chat.room);
    document.querySelector("#active-channel-topic").textContent = flags.join(" · ") || room?.topic || "A room made by the community.";
    updateComposerPermissions();
  } else if (data.type === "message" && data.message) {
    chat.messages.push(data.message);
    chat.messages = chat.messages.slice(-50);
    if (!chat.open && data.message.userId !== chat.selfId && !data.message.system) {
      chat.unread += 1;
      updateUnreadBadge();
      playChatSound();
    }
    if (data.message.userId !== chat.selfId) chat.typingUsers.delete(data.message.userId);
    updateTypingIndicator();
    renderChatFeed();
  } else if (data.type === "typing") {
    if (data.userId === chat.selfId) return;
    if (data.active) chat.typingUsers.set(data.userId, data.name);
    else chat.typingUsers.delete(data.userId);
    clearTimeout(chat.typingExpiry.get(data.userId));
    chat.typingExpiry.delete(data.userId);
    updateTypingIndicator();
    if (data.active) chat.typingExpiry.set(data.userId, setTimeout(() => {
      chat.typingUsers.delete(data.userId);
      updateTypingIndicator();
      chat.typingExpiry.delete(data.userId);
    }, 3_000));
  } else if (data.type === "reaction") {
    const message = chat.messages.find((entry) => entry.id === data.messageId);
    if (message) {
      message.reactions = data.reactions || {};
      renderChatFeed();
    }
  } else if (data.type === "edit") {
    const index = chat.messages.findIndex((entry) => entry.id === data.message?.id);
    if (index !== -1) {
      chat.messages[index] = data.message;
      renderChatFeed();
    }
  } else if (data.type === "delete") {
    chat.messages = chat.messages.filter((entry) => entry.id !== data.messageId);
    renderChatFeed();
  } else if (data.type === "purge") {
    const ids = new Set(data.messageIds || []);
    chat.messages = chat.messages.filter((entry) => !ids.has(entry.id));
    renderChatFeed();
  } else if (data.type === "announcement") {
    activeAnnouncement = data.message || "";
    document.querySelector("#announcement-text").textContent = `${data.by || "Nightmare"}: ${activeAnnouncement}`;
    document.querySelector("#announcement-banner").hidden = !activeAnnouncement;
  } else if (data.type === "moderation") {
    appendPrivateChatLine(data.message || "[MOD] A moderation action occurred.");
  } else if (data.type === "ai-warning" || data.type === "ai-status") {
    appendPrivateChatLine(data.message || "NIGHTMARE AI moderation update.", true);
  } else if (data.type === "timeout") {
    updateTimeoutBanner(Number(data.until));
    if (data.reason) appendPrivateChatLine(`Timeout reason: ${data.reason}`);
  } else if (data.type === "timeout-clear") {
    clearInterval(timeoutTicker);
    document.querySelector("#timeout-banner").hidden = true;
    appendPrivateChatLine("Your timeout has been lifted.");
  } else if (data.type === "help") {
    appendPrivateChatLine((data.lines || []).join("\n"));
  } else if (data.type === "ghost") {
    appendPrivateChatLine(`The static fades in ${Math.max(1, Math.ceil((data.until - Date.now()) / 1_000))} seconds.`);
  } else if (data.type === "clear") {
    chat.messages = [];
    renderChatFeed();
  } else if (data.type === "profile") {
    updateChatProfile(data);
  } else if (data.type === "error") {
    appendPrivateChatLine(data.message || "Chat error.");
    clearTimeout(typingIndicatorTimer);
    typingIndicatorTimer = setTimeout(updateTypingIndicator, 3_000);
  }
}

function connectChat() {
  if (chat.socket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(chat.socket.readyState)) return;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${window.location.host}/chat-ws`);
  chat.socket = socket;
  socket.addEventListener("open", () => {
    chat.reconnectDelay = 500;
    chatSend({ type: "join", room: chat.room, ...chatProfile() });
  });
  socket.addEventListener("message", (event) => {
    try {
      handleChatPayload(JSON.parse(event.data));
    } catch (error) {
      console.warn("Could not parse chat server message:", error);
    }
  });
  socket.addEventListener("close", () => {
    if (chat.socket !== socket) return;
    document.querySelector("#online-pill").classList.add("offline");
    window.setTimeout(() => {
      chat.reconnectDelay = Math.min(chat.reconnectDelay * 1.7, 10_000);
      connectChat();
    }, chat.reconnectDelay);
  });
  socket.addEventListener("open", () => document.querySelector("#online-pill").classList.remove("offline"));
  socket.addEventListener("error", () => socket.close());
}

function sendChatComposer(attachment = "") {
  const input = document.querySelector("#chat-input");
  const text = input.value.trim();
  if ((!text && !attachment) || chat.socket?.readyState !== WebSocket.OPEN) return;
  if (text.startsWith("/")) {
    const [command, ...parts] = text.split(/\s+/);
    const argument = parts.join(" ").trim();
    if (command.toLowerCase() === "/join" && argument) {
      const room = argument.toLowerCase().replace(/^#/, "").replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").slice(0, 24);
      if (room) joinChatRoom(room);
    } else {
      chatSend({ type: "command", text });
    }
  } else {
    chatSend({ type: "message", text: text || "Shared an image", replyTo: chat.replyTo, attachment });
  }
  input.value = "";
  chat.replyTo = null;
  updateReplyPreview();
  chatSend({ type: "typing", active: false });
}

document.querySelector("#chat-toggle").addEventListener("click", () => setChatOpen(!chat.open));
document.querySelector("#chat-close").addEventListener("click", () => setChatOpen(false));
document.querySelector("#create-room").addEventListener("click", createChatRoom);
document.querySelector("#members-refresh").addEventListener("click", () => {
  if (chat.socket?.readyState === WebSocket.OPEN) chatSend({ type: "join", room: chat.room, ...chatProfile() });
});
document.querySelectorAll(".collapsible-category").forEach((button) => {
  button.addEventListener("click", () => {
    const expanded = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(expanded));
    const group = button.closest(".channel-category-group");
    const content = group.querySelector(".category-content");
    if (content) content.hidden = !expanded;
  });
});
document.querySelector("#dismiss-announcement").addEventListener("click", () => {
  document.querySelector("#announcement-banner").hidden = true;
});
document.querySelector("#chat-composer").addEventListener("submit", (event) => {
  event.preventDefault();
  sendChatComposer();
});
document.querySelector("#chat-input").addEventListener("input", () => {
  const now = Date.now();
  if (now - chat.lastTypingSent > 700) {
    chatSend({ type: "typing", active: true });
    chat.lastTypingSent = now;
  }
  clearTimeout(typingStopTimer);
  typingStopTimer = setTimeout(() => chatSend({ type: "typing", active: false }), 1_700);
});
document.querySelector("#cancel-reply").addEventListener("click", () => {
  chat.replyTo = null;
  updateReplyPreview();
});
document.querySelector("#clear-chat").addEventListener("click", () => chatSend({ type: "command", text: "/clear" }));
document.querySelector("#stealth-toggle").addEventListener("click", (event) => {
  const enabled = event.currentTarget.getAttribute("aria-pressed") !== "true";
  event.currentTarget.setAttribute("aria-pressed", String(enabled));
  document.querySelector("#chat-workspace").classList.toggle("stealth-blur", enabled);
  document.querySelector("#chat-stealth-setting").checked = enabled;
  writeSetting("nightmare-chat-stealth", String(enabled));
});
document.querySelector("#pin-toggle").addEventListener("click", (event) => {
  const enabled = event.currentTarget.getAttribute("aria-pressed") !== "true";
  event.currentTarget.setAttribute("aria-pressed", String(enabled));
  document.querySelector("#chat-workspace").classList.toggle("pinned", enabled);
});
document.querySelector("#profile-settings").addEventListener("click", () => {
  const profile = chatProfile();
  document.querySelector("#chat-display-name").value = profile.name;
  document.querySelector("#chat-handle").value = profile.handle;
  document.querySelector("#chat-display-color").value = profile.color;
  document.querySelector("#chat-status").value = profile.status;
  document.querySelector("#chat-avatar-url").value = profile.avatarUrl;
  document.querySelector("#chat-banner-url").value = profile.bannerUrl;
  document.querySelector("#chat-sound").checked = readSetting("nightmare-chat-sound", "true") === "true";
  document.querySelector("#chat-stealth-setting").checked = readSetting("nightmare-chat-stealth", "false") === "true";
  document.querySelector("#profile-mute").setAttribute("aria-pressed", String(readSetting("nightmare-chat-sound", "true") !== "true"));
  document.querySelector("#profile-deafen").setAttribute("aria-pressed", readSetting("nightmare-chat-deafened", "false"));
  document.querySelector("#chat-profile-dialog").showModal();
});
document.querySelectorAll("[data-close-profile]").forEach((button) => {
  button.addEventListener("click", () => document.querySelector("#chat-profile-dialog").close());
});
document.querySelector("#chat-profile-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const handle = document.querySelector("#chat-handle").value.trim().toLowerCase().replace(/^@/, "");
  if (!/^[a-z0-9_.-]{1,24}$/.test(handle)) {
    document.querySelector("#chat-handle").setCustomValidity("Use 1–24 letters, numbers, dots, underscores, or hyphens.");
    document.querySelector("#chat-handle").reportValidity();
    document.querySelector("#chat-handle").setCustomValidity("");
    return;
  }
  const profile = {
    name: document.querySelector("#chat-display-name").value.trim().slice(0, 24) || "Wanderer",
    handle,
    color: document.querySelector("#chat-display-color").value,
    status: document.querySelector("#chat-status").value.trim().slice(0, 40) || "Online",
    avatarUrl: document.querySelector("#chat-avatar-url").value.trim(),
    bannerUrl: document.querySelector("#chat-banner-url").value.trim(),
  };
  writeSetting("nightmare-chat-name", profile.name);
  writeSetting("nightmare-chat-handle", profile.handle);
  writeSetting("nightmare-chat-color", profile.color);
  writeSetting("nightmare-chat-status", profile.status);
  writeSetting("nightmare-chat-avatar", profile.avatarUrl);
  writeSetting("nightmare-chat-banner", profile.bannerUrl);
  writeSetting("nightmare-chat-sound", String(document.querySelector("#chat-sound").checked));
  writeSetting("nightmare-chat-stealth", String(document.querySelector("#chat-stealth-setting").checked));
  document.querySelector("#stealth-toggle").setAttribute("aria-pressed", String(document.querySelector("#chat-stealth-setting").checked));
  document.querySelector("#chat-workspace").classList.toggle("stealth-blur", document.querySelector("#chat-stealth-setting").checked);
  updateProfileDisplay();
  chatSend({ type: "profile", ...profile });
  document.querySelector("#profile-mute").setAttribute("aria-pressed", String(!document.querySelector("#chat-sound").checked));
  document.querySelector("#chat-profile-dialog").close();
});
document.querySelector("#emoji-button").addEventListener("click", () => {
  const input = document.querySelector("#chat-input");
  const emojis = ["✨", "🔥", "😂", "👍", "💀", "❤️"];
  const emoji = emojis[Math.floor(Math.random() * emojis.length)];
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.setRangeText(emoji, start, end, "end");
  input.focus();
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
document.querySelector("#attach-button").addEventListener("click", () => {
  if (window.confirm("Choose OK to upload a small image (max 8 KB), or Cancel to embed an image URL.")) {
    document.querySelector("#chat-image-upload").click();
    return;
  }
  const url = window.prompt("Paste a direct HTTPS image URL (GIF, PNG, JPEG, or WebP):");
  if (!url) return;
  const safe = safeImageUrl(url.trim());
  if (!safe || !/\.(?:png|jpe?g|gif|webp)(?:[?#].*)?$/i.test(safe)) {
    appendPrivateChatLine("Use a direct image URL ending in .gif, .png, .jpg, or .webp.");
    return;
  }
  sendChatComposer(safe);
});
document.querySelector("#chat-image-upload").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (!/^image\/(?:png|jpeg|gif|webp)$/.test(file.type) || file.size > 8_000) {
    appendPrivateChatLine("Choose a PNG, JPEG, GIF, or WebP image no larger than 8 KB.");
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    const attachment = safeImageUrl(String(reader.result || ""));
    if (attachment) sendChatComposer(attachment);
    else appendPrivateChatLine("That image could not be embedded.");
  });
  reader.addEventListener("error", () => appendPrivateChatLine("Could not read that image file."));
  reader.readAsDataURL(file);
});
function renderGifPicker() {
  const picker = document.querySelector("#gif-picker");
  const query = document.querySelector("#gif-search").value.trim().toLowerCase();
  const results = document.querySelector("#gif-results");
  results.replaceChildren();
  for (const gif of gifPresets.filter((item) => `${item.label} ${item.emoji}`.toLowerCase().includes(query))) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gif-result";
    const image = document.createElement("img");
    image.src = safeImageUrl(gif.url);
    image.alt = `${gif.label} GIF`;
    image.loading = "lazy";
    const label = document.createElement("span");
    label.textContent = `${gif.emoji} ${gif.label}`;
    button.append(image, label);
    button.addEventListener("click", () => {
      if (chat.socket?.readyState === WebSocket.OPEN) {
        chatSend({ type: "message", text: `${gif.emoji} ${gif.label}`, attachment: gif.url, replyTo: chat.replyTo });
      }
      picker.hidden = true;
    });
    results.append(button);
  }
  if (!results.childElementCount) results.innerHTML = '<p class="gif-empty">No curated reactions match.</p>';
}
document.querySelector("#gif-button").addEventListener("click", () => {
  const picker = document.querySelector("#gif-picker");
  picker.hidden = !picker.hidden;
  if (!picker.hidden) {
    document.querySelector("#gif-search").value = "";
    renderGifPicker();
    document.querySelector("#gif-search").focus();
  }
});
document.querySelector("#gif-search").addEventListener("input", renderGifPicker);
document.querySelector("#profile-mute").addEventListener("click", (event) => {
  const muted = event.currentTarget.getAttribute("aria-pressed") !== "true";
  event.currentTarget.setAttribute("aria-pressed", String(muted));
  event.currentTarget.title = muted ? "Unmute notification sounds" : "Mute notification sounds";
  writeSetting("nightmare-chat-sound", String(!muted));
});
document.querySelector("#profile-deafen").addEventListener("click", (event) => {
  const deafened = event.currentTarget.getAttribute("aria-pressed") !== "true";
  event.currentTarget.setAttribute("aria-pressed", String(deafened));
  event.currentTarget.title = deafened ? "Enable notifications" : "Deafen notifications";
  writeSetting("nightmare-chat-deafened", String(deafened));
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && chat.open && !settingsDialog.open &&
      !document.querySelector("#chat-profile-dialog").open) {
    setChatOpen(false);
  }
});

function gameDocument(gameId) {
  const gameData = {
    "2048": {
      title: "2048",
      content: '<div class="score-line">SCORE <b id="score">0</b><button id="restart">New game</button></div><div id="board" class="board2048"></div><div class="pad"><button data-move="up">↑</button><span><button data-move="left">←</button><button data-move="down">↓</button><button data-move="right">→</button></span></div><p>Use your arrow keys to combine matching tiles.</p>',
      script: `
        const board=document.querySelector("#board"),scoreEl=document.querySelector("#score");let cells=Array(16).fill(0),score=0;
        function spawn(){let empty=cells.map((v,i)=>v?null:i).filter(v=>v!==null);if(empty.length)cells[empty[Math.random()*empty.length|0]]=Math.random()<.9?2:4}
        function draw(){board.innerHTML=cells.map(v=>'<div class="tile t'+v+'">'+(v||"")+'</div>').join("");scoreEl.textContent=score}
        function move(dir){let moved=false;for(let n=0;n<4;n++){let ids=[];for(let j=0;j<4;j++)ids.push(dir==="left"?n*4+j:dir==="right"?n*4+3-j:dir==="up"?j*4+n:(3-j)*4+n);let line=ids.map(i=>cells[i]).filter(Boolean),out=[];for(let k=0;k<line.length;k++){if(line[k]===line[k+1]){out.push(line[k]*2);score+=line[k]*2;k++}else out.push(line[k])}while(out.length<4)out.push(0);ids.forEach((id,k)=>{if(cells[id]!==out[k])moved=true;cells[id]=out[k]})}if(moved){spawn();draw()}}
        document.addEventListener("keydown",e=>{const m={ArrowLeft:"left",ArrowRight:"right",ArrowUp:"up",ArrowDown:"down",a:"left",d:"right",w:"up",s:"down"}[e.key];if(m){e.preventDefault();move(m)}});
        document.querySelectorAll("[data-move]").forEach(b=>b.onclick=()=>move(b.dataset.move));document.querySelector("#restart").onclick=()=>{cells=Array(16).fill(0);score=0;spawn();spawn();draw()};spawn();spawn();draw();`,
    },
    snake: {
      title: "Snake",
      content: '<div class="score-line">SCORE <b id="score">0</b><button id="restart">Start / restart</button></div><canvas id="snake" width="420" height="420"></canvas><div class="pad"><button data-dir="up">↑</button><span><button data-dir="left">←</button><button data-dir="down">↓</button><button data-dir="right">→</button></span></div><p>Arrow keys or WASD to steer.</p>',
      script: `
        const c=document.querySelector("#snake"),x=c.getContext("2d"),scoreEl=document.querySelector("#score");let snake,dir,food,score,timer,over;
        function reset(){clearInterval(timer);snake=[{x:10,y:10},{x:9,y:10},{x:8,y:10}];dir={x:1,y:0};food={x:15,y:10};score=0;over=false;scoreEl.textContent=0;draw();timer=setInterval(step,110)}
        function draw(){x.fillStyle="#101119";x.fillRect(0,0,420,420);x.strokeStyle="#20212d";for(let i=0;i<21;i++){x.beginPath();x.moveTo(i*20,0);x.lineTo(i*20,420);x.moveTo(0,i*20);x.lineTo(420,i*20);x.stroke()}x.fillStyle="#ff4d6d";x.beginPath();x.arc(food.x*20+10,food.y*20+10,7,0,7);x.fill();snake.forEach((p,i)=>{x.fillStyle=i?"#a24156":"#ff7182";x.fillRect(p.x*20+2,p.y*20+2,16,16)})}
        function step(){const h={x:snake[0].x+dir.x,y:snake[0].y+dir.y};if(h.x<0||h.x>20||h.y<0||h.y>20||snake.some(p=>p.x===h.x&&p.y===h.y)){clearInterval(timer);over=true;return}snake.unshift(h);if(h.x===food.x&&h.y===food.y){score++;scoreEl.textContent=score;food={x:Math.random()*21|0,y:Math.random()*21|0}}else snake.pop();draw()}
        function turn(d){if(d.x!==-dir.x||d.y!==-dir.y)dir=d}const dirs={ArrowUp:{x:0,y:-1},w:{x:0,y:-1},ArrowDown:{x:0,y:1},s:{x:0,y:1},ArrowLeft:{x:-1,y:0},a:{x:-1,y:0},ArrowRight:{x:1,y:0},d:{x:1,y:0}};
        document.addEventListener("keydown",e=>{if(dirs[e.key]){e.preventDefault();turn(dirs[e.key])}});document.querySelectorAll("[data-dir]").forEach(b=>b.onclick=()=>turn(({up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}})[b.dataset.dir]));document.querySelector("#restart").onclick=reset;reset();`,
    },
    minesweeper: {
      title: "Minesweeper",
      content: '<div class="score-line">MINES <b id="mines-left">10</b><button id="restart">New board</button></div><div id="mine-board" class="mine-board"></div><p>Left click to reveal · right click to flag.</p>',
      script: `
        const size=9,total=10,el=document.querySelector("#mine-board"),left=document.querySelector("#mines-left");let grid,done,flags;
        function reset(){grid=Array.from({length:size*size},()=>({mine:false,n:0,open:false,flag:false}));done=false;flags=0;let placed=0;while(placed<total){let i=Math.random()*grid.length|0;if(!grid[i].mine){grid[i].mine=true;placed++}}grid.forEach((v,i)=>{if(v.mine)return;let x=i%size,y=i/size|0;v.n=[-1,0,1].reduce((a,dx)=>a+[-1,0,1].reduce((b,dy)=>{let xx=x+dx,yy=y+dy;return b+(xx>=0&&xx<size&&yy>=0&&yy<size&&grid[yy*size+xx].mine?1:0)},0),0)});draw()}
        function reveal(i){let v=grid[i];if(!v||v.open||v.flag||done)return;v.open=true;if(v.mine){done=true;grid.forEach(c=>{if(c.mine)c.open=true})}else if(!v.n){let x=i%size,y=i/size|0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){let xx=x+dx,yy=y+dy;if(xx>=0&&xx<size&&yy>=0&&yy<size)reveal(yy*size+xx)}}if(grid.filter(c=>c.open&&!c.mine).length===size*size-total)done=true;draw()}
        function draw(){left.textContent=total-flags;el.innerHTML=grid.map((v,i)=>'<button class="mine-cell '+(v.open?"open":"")+'" data-i="'+i+'">'+(v.open?(v.mine?"✹":v.n||""):(v.flag?"⚑":""))+'</button>').join("");el.querySelectorAll("button").forEach(b=>{const i=+b.dataset.i;b.onclick=()=>reveal(i);b.oncontextmenu=e=>{e.preventDefault();if(!grid[i].open&&!done){grid[i].flag=!grid[i].flag;flags+=grid[i].flag?1:-1;draw()}}})}
        document.querySelector("#restart").onclick=reset;reset();`,
    },
    tetris: {
      title: "Tetris",
      content: '<div class="score-line">LINES <b id="lines">0</b><button id="restart">Restart</button></div><canvas id="tetris" width="300" height="600"></canvas><p>← → move · ↑ rotate · ↓ drop</p>',
      script: `
        const c=document.querySelector("#tetris"),ctx=c.getContext("2d"),N=30,W=10,H=20,colors=["#ef476f","#ffd166","#06d6a0","#118ab2","#9b5de5","#f15bb5","#00bbf9"],shapes=[[[1,1,1,1]],[[1,1],[1,1]],[[0,1,0],[1,1,1]],[[1,0,0],[1,1,1]],[[0,0,1],[1,1,1]],[[0,1,1],[1,1,0]],[[1,1,0],[0,1,1]]];let board,piece,lines,timer,dead;
        function fresh(){board=Array.from({length:H},()=>Array(W).fill(0));lines=0;dead=false;document.querySelector("#lines").textContent=0;spawn();clearInterval(timer);timer=setInterval(()=>step(0,1),550);draw()}
        function spawn(){const s=shapes[Math.random()*shapes.length|0];piece={m:s.map(r=>r.slice()),x:3,y:0,color:colors[Math.random()*colors.length|0]};if(collide(0,0,piece.m)){dead=true;clearInterval(timer)}}
        function collide(dx,dy,m=piece.m){return m.some((r,y)=>r.some((v,x)=>v&&(piece.x+x+dx<0||piece.x+x+dx>=W||piece.y+y+dy>=H||piece.y+y+dy>=0&&board[piece.y+y+dy][piece.x+x+dx])))}
        function step(dx,dy){if(dead)return;if(!collide(dx,dy)){piece.x+=dx;piece.y+=dy}else if(dy){piece.m.forEach((r,y)=>r.forEach((v,x)=>{if(v&&piece.y+y>=0)board[piece.y+y][piece.x+x]=piece.color}));board=board.filter(r=>r.some(v=>!v));while(board.length<H)board.unshift(Array(W).fill(0));lines=H-board.length+lines;document.querySelector("#lines").textContent=lines;spawn()}draw()}
        function rotate(){const m=piece.m[0].map((_,i)=>piece.m.map(r=>r[i]).reverse());if(!collide(0,0,m))piece.m=m;draw()}
        function draw(){ctx.fillStyle="#11121a";ctx.fillRect(0,0,c.width,c.height);board.forEach((r,y)=>r.forEach((v,x)=>cell(x,y,v)));if(piece)piece.m.forEach((r,y)=>r.forEach((v,x)=>{if(v)cell(piece.x+x,piece.y+y,piece.color)}));if(dead){ctx.fillStyle="#fff";ctx.font="bold 18px sans-serif";ctx.textAlign="center";ctx.fillText("GAME OVER",150,300)}}
        function cell(x,y,color){if(y<0)return;ctx.fillStyle=color||"#1c1d27";ctx.fillRect(x*N+1,y*N+1,N-2,N-2);if(color){ctx.fillStyle="rgba(255,255,255,.16)";ctx.fillRect(x*N+3,y*N+3,N-6,3)}}
        document.addEventListener("keydown",e=>{if(["ArrowLeft","ArrowRight","ArrowDown","ArrowUp"," "].includes(e.key)){e.preventDefault();if(e.key==="ArrowUp")rotate();else if(e.key===" ")while(!collide(0,1))piece.y++;else step(e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0,e.key==="ArrowDown"?1:0)}});document.querySelector("#restart").onclick=fresh;fresh();`,
    },
    hextris: {
      title: "Hextris",
      content: '<div class="score-line">SCORE <b id="hex-score">0</b><button id="restart">Restart</button></div><canvas id="hextris" width="440" height="440"></canvas><div class="pad"><span><button data-turn="-1">←</button><button data-turn="1">→</button><button data-turn="0">Drop</button></span></div><p>← → rotate lanes · Space to drop · Match three colors.</p>',
      script: `
        const c=document.querySelector("#hextris"),ctx=c.getContext("2d"),colors=["#ff526b","#a57aff","#42d9b5","#ffbd59"];let lanes,turn,score,timer,dead;
        function restart(){lanes=Array.from({length:6},()=>[]);turn=0;score=0;dead=false;document.querySelector("#hex-score").textContent=0;clearInterval(timer);timer=setInterval(drop,1450);draw()}
        function drop(){if(dead)return;const stack=lanes[turn];stack.push(colors[Math.random()*colors.length|0]);if(stack.length>6){dead=true;clearInterval(timer)}let same=0;for(let i=stack.length-1;i>=0&&stack[i]===stack.at(-1);i--)same++;if(same>=3){stack.splice(stack.length-same,same);score+=same;document.querySelector("#hex-score").textContent=score}draw()}
        function draw(){ctx.clearRect(0,0,440,440);ctx.save();ctx.translate(220,220);for(let lane=0;lane<6;lane++){const a=(lane*Math.PI/3)-Math.PI/2;ctx.beginPath();ctx.moveTo(Math.cos(a)*75,Math.sin(a)*75);ctx.lineTo(Math.cos(a)*190,Math.sin(a)*190);ctx.strokeStyle="#2b2c38";ctx.lineWidth=2;ctx.stroke();lanes[lane].forEach((color,i)=>{const r=105+i*20;ctx.beginPath();ctx.arc(Math.cos(a)*r,Math.sin(a)*r,8,0,7);ctx.fillStyle=color;ctx.fill()})}ctx.beginPath();for(let i=0;i<6;i++){const a=i*Math.PI/3-Math.PI/2;ctx.lineTo(Math.cos(a)*68,Math.sin(a)*68)}ctx.closePath();ctx.fillStyle="#191a25";ctx.fill();ctx.strokeStyle="#55516b";ctx.stroke();let a=turn*Math.PI/3-Math.PI/2;ctx.beginPath();ctx.moveTo(Math.cos(a)*88,Math.sin(a)*88);ctx.lineTo(Math.cos(a)*115,Math.sin(a)*115);ctx.strokeStyle="#fff";ctx.lineWidth=4;ctx.stroke();if(dead){ctx.fillStyle="#fff";ctx.font="bold 16px sans-serif";ctx.textAlign="center";ctx.fillText("STACK FULL",0,5)}ctx.restore()}
        document.addEventListener("keydown",e=>{if(e.key==="ArrowLeft"){turn=(turn+5)%6;draw()}else if(e.key==="ArrowRight"){turn=(turn+1)%6;draw()}else if(e.code==="Space"){e.preventDefault();drop()}});document.querySelectorAll("[data-turn]").forEach(b=>b.onclick=()=>{const d=+b.dataset.turn;if(d===0)drop();else{turn=(turn+d+6)%6;draw()}});document.querySelector("#restart").onclick=restart;restart();`,
    },
  };
  const game = gameData[gameId] || gameData["2048"];
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 20%,#21151d,#0d0e14 65%);color:#eee;font:14px system-ui,sans-serif}.game{text-align:center}.game h1{margin:0 0 18px;font-size:24px;letter-spacing:2px}.game p{color:#8d8e9c;font-size:12px}.score-line{display:flex;justify-content:center;align-items:center;gap:10px;margin:0 auto 14px;color:#8e90a0;font-size:10px;letter-spacing:1.6px}.score-line b{color:#ff8290;font-size:17px;letter-spacing:0}.score-line button{margin-left:12px;padding:8px 12px;border:1px solid #37313c;border-radius:8px;background:#191821;color:#ddd;cursor:pointer}.board2048{width:min(78vw,360px);display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:9px;border:1px solid #38303a;border-radius:13px;background:#201b23}.tile{aspect-ratio:1;display:grid;place-items:center;border-radius:8px;background:#302a33;color:#f2e7de;font-size:clamp(19px,6vw,32px);font-weight:700}.t2{background:#716068}.t4{background:#a87970}.t8{background:#df8162}.t16{background:#e95a4f}.t32,.t64{background:#e43e55}.t128,.t256,.t512,.t1024,.t2048{background:#d4a444;color:#20151b;font-size:clamp(14px,4vw,25px)}#snake{width:min(76vw,420px);height:auto;border:1px solid #302c37;border-radius:8px}.mine-board{display:grid;grid-template-columns:repeat(9,34px);gap:3px}.mine-cell{width:34px;height:34px;border:1px solid #3a3542;border-radius:5px;background:#282630;color:#ff9aa4;font-weight:700;cursor:pointer}.mine-cell.open{background:#16171f;color:#70d8bd}.game canvas{max-width:80vw;height:auto;border:1px solid #302c37;border-radius:8px;background:#11121a}.pad{display:grid;gap:5px;justify-content:center;margin-top:12px}.pad span{display:flex;justify-content:center;gap:5px}.pad button{min-width:36px;height:33px;border:1px solid #38313e;border-radius:7px;background:#211e28;color:#eee;cursor:pointer}
  </style></head><body><main class="game"><h1>${game.title}</h1>${game.content}</main><script>${game.script}<\/script></body></html>`;
}

document.querySelector("#address-form").addEventListener("submit", (event) => {
  event.preventDefault();
  navigate(addressBar.value);
  addressBar.blur();
});
document.querySelector("#new-tab").addEventListener("click", () => createTab());
document.querySelector("#home-button").addEventListener("click", () => renderHome(currentTab()));
document.querySelector("#bookmark-button").addEventListener("click", toggleBookmark);
document.querySelector("#fullscreen-button").addEventListener("click", () => toggleFullscreen(currentTab()?.frame));
document.querySelector("#back-button").addEventListener("click", () => {
  try { currentTab()?.frame?.contentWindow.history.back(); } catch (error) { console.warn("Could not navigate back:", error); }
});
document.querySelector("#forward-button").addEventListener("click", () => {
  try { currentTab()?.frame?.contentWindow.history.forward(); } catch (error) { console.warn("Could not navigate forward:", error); }
});
document.querySelector("#reload-button").addEventListener("click", () => {
  const tab = currentTab();
  if (tab?.frame && tab.type === "web") tab.frame.contentWindow.location.reload();
  else if (tab?.type === "game") tab.frame.srcdoc = tab.frame.srcdoc;
  else if (tab) tab.type === "games" ? showHub("games") : tab.type === "apps" ? showHub("apps") : renderHome(tab);
});
document.querySelectorAll("[data-hub]").forEach((button) => {
  button.addEventListener("click", () => showHub(button.dataset.hub));
});
document.querySelector("#settings-button").addEventListener("click", () => settingsDialog.showModal());
document.querySelector("#about-blank-button").addEventListener("click", openAboutBlank);
document.querySelector("#panic-key").value = readSetting("nightmare-panic-key", "`");
document.querySelector("#panic-url").value = readSetting("nightmare-panic-url", "https://google.com");
document.querySelector("#panic-key").addEventListener("input", (event) => writeSetting("nightmare-panic-key", event.target.value.slice(0, 1)));
document.querySelector("#panic-url").addEventListener("change", (event) => writeSetting("nightmare-panic-url", event.target.value));
themeSelect.value = readSetting("nightmare-theme", "crimson");
document.documentElement.dataset.theme = themeSelect.value;
themeSelect.addEventListener("change", () => {
  document.documentElement.dataset.theme = themeSelect.value;
  writeSetting("nightmare-theme", themeSelect.value);
});
engineSelect.value = readSetting("nightmare-engine", "google");
engineSelect.addEventListener("change", () => writeSetting("nightmare-engine", engineSelect.value));
cloakPreset.value = readSetting("nightmare-cloak-preset", "drive");
cloakToggle.checked = readSetting("nightmare-cloak", "false") === "true";
cloakToggle.addEventListener("change", () => {
  writeSetting("nightmare-cloak", String(cloakToggle.checked));
  setCloaking(cloakToggle.checked);
});
cloakPreset.addEventListener("change", () => {
  writeSetting("nightmare-cloak-preset", cloakPreset.value);
  setCloaking(cloakToggle.checked);
});

document.addEventListener("keydown", (event) => {
  const key = document.querySelector("#panic-key").value;
  const editing = ["INPUT", "TEXTAREA", "SELECT"].includes(event.target?.tagName);
  if (key && event.key === key && !editing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    panic();
    return;
  }
  if (event.key === "Escape") {
    const now = Date.now();
    if (now - lastEscapeAt < 850) {
      event.preventDefault();
      panic();
    }
    lastEscapeAt = now;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
    event.preventDefault();
    addressBar.focus();
    addressBar.select();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "t") {
    event.preventDefault();
    createTab();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "w" && tabs.length > 1) {
    event.preventDefault();
    closeTab(activeTabId);
  }
});

renderBookmarks();
createTab();
setCloaking(cloakToggle.checked);
updateProfileDisplay();
renderChatChannels();
document.querySelector("#chat-stealth-setting").checked = readSetting("nightmare-chat-stealth", "false") === "true";
document.querySelector("#stealth-toggle").setAttribute("aria-pressed", String(document.querySelector("#chat-stealth-setting").checked));
document.querySelector("#chat-workspace").classList.toggle("stealth-blur", document.querySelector("#chat-stealth-setting").checked);
connectChat();
navigator.serviceWorker?.register("/uv/uv.sw.js", { scope: "/" }).catch((error) => {
  console.debug("Proxy service worker registration skipped:", error);
});
