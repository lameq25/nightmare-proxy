"use strict";

const tabsElement = document.querySelector("#tabs");
const viewsElement = document.querySelector("#tab-views");
const addressBar = document.querySelector("#address-bar");
const settingsDialog = document.querySelector("#settings-dialog");
const cloakToggle = document.querySelector("#cloak-toggle");
const cloakPreset = document.querySelector("#cloak-preset");
const favicon = document.querySelector('link[rel="icon"]');
const defaultFavicon = favicon.href;
const tabs = [];
let activeTabId = null;
let nextTabId = 1;

function currentTab() {
  return tabs.find((tab) => tab.id === activeTabId);
}

function makeHomeView() {
  const home = document.createElement("div");
  home.className = "home-view";
  home.innerHTML = `
    <div class="brand-mark" aria-hidden="true">L</div>
    <h1>Find your way.</h1>
    <p class="home-subtitle">A little more space to explore.</p>
    <form class="home-search" autocomplete="off">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>
      <input type="text" aria-label="Search Google or enter a URL" placeholder="Search Google or enter a URL" spellcheck="false">
      <button type="submit" aria-label="Search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
      </button>
    </form>
    <div class="shortcuts" aria-label="Quick launch">
      <button class="shortcut" data-url="https://www.google.com"><span class="shortcut-icon">G</span><span class="shortcut-label">Google</span></button>
      <button class="shortcut" data-url="https://www.youtube.com"><span class="shortcut-icon">▶</span><span class="shortcut-label">YouTube</span></button>
      <button class="shortcut" data-url="https://www.wikipedia.org"><span class="shortcut-icon">W</span><span class="shortcut-label">Wikipedia</span></button>
      <button class="shortcut" data-url="https://github.com"><span class="shortcut-icon">⌘</span><span class="shortcut-label">GitHub</span></button>
    </div>
    <p class="home-caption">A calm place for your next search.</p>
  `;
  home.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    navigate(home.querySelector("input").value);
  });
  home.querySelectorAll("[data-url]").forEach((shortcut) => {
    shortcut.addEventListener("click", () => navigate(shortcut.dataset.url));
  });
  return home;
}

function createTab() {
  const id = nextTabId++;
  const button = document.createElement("button");
  button.className = "tab";
  button.type = "button";
  button.setAttribute("aria-label", "Switch to tab");
  button.innerHTML = '<span class="tab-icon" aria-hidden="true"></span><span class="tab-label">New Tab</span><span class="tab-close" role="button" aria-label="Close tab" title="Close tab">×</span>';

  const view = document.createElement("section");
  view.className = "tab-view";
  view.append(makeHomeView());

  const tab = { id, button, view, url: "", title: "New Tab" };
  button.addEventListener("click", (event) => {
    if (event.target.closest(".tab-close")) {
      closeTab(id);
    } else {
      activateTab(id);
    }
  });
  tabsElement.append(button);
  viewsElement.append(view);
  tabs.push(tab);
  activateTab(id);
  return tab;
}

function activateTab(id) {
  activeTabId = id;
  for (const tab of tabs) {
    const active = tab.id === id;
    tab.button.classList.toggle("active", active);
    tab.view.classList.toggle("active", active);
    tab.button.setAttribute("aria-current", active ? "page" : "false");
  }
  updateAddress();
}

function closeTab(id) {
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index === -1) return;
  const [tab] = tabs.splice(index, 1);
  const wasActive = activeTabId === id;
  tab.button.remove();
  tab.view.remove();
  if (tabs.length === 0) {
    createTab();
  } else if (wasActive) {
    activateTab(tabs[Math.max(0, index - 1)].id);
  }
}

function normalizeAddress(input) {
  const value = input.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }
  if (/^[\w-]+(?:\.[\w-]+)+(?:\:\d+)?(?:\/[^\s]*)?$/i.test(value)) {
    return `https://${value}`;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
}

function navigate(input) {
  const destination = normalizeAddress(input);
  if (!destination) {
    addressBar.setCustomValidity("Enter a valid web address or search term.");
    addressBar.reportValidity();
    addressBar.setCustomValidity("");
    return;
  }
  const tab = currentTab();
  if (!tab || !window.__uv$config) return;

  tab.url = destination;
  tab.title = new URL(destination).hostname.replace(/^www\./, "");
  const home = tab.view.querySelector(".home-view");
  if (home) home.remove();
  let frame = tab.view.querySelector("iframe");
  if (!frame) {
    frame = document.createElement("iframe");
    frame.className = "page-frame";
    frame.title = "Proxied website";
    frame.referrerPolicy = "no-referrer";
    frame.addEventListener("load", () => {
      try {
        const proxiedTitle = frame.contentDocument.title;
        if (proxiedTitle) tab.title = proxiedTitle.slice(0, 80);
      } catch {
        // Some sites intentionally prevent access to their document.
      }
      updateTabLabel(tab);
      updateAddress();
    });
    tab.view.append(frame);
  }
  frame.src = `${window.__uv$config.prefix}${window.__uv$config.encodeUrl(destination)}`;
  updateTabLabel(tab);
  updateAddress();
}

function updateTabLabel(tab) {
  const label = tab.button.querySelector(".tab-label");
  if (label) label.textContent = tab.title;
  tab.button.title = tab.title;
  if (tab.id === activeTabId && !cloakToggle.checked) {
    document.title = tab.title === "New Tab" ? "Lyra" : `${tab.title} — Lyra`;
  }
}

function updateAddress() {
  const tab = currentTab();
  addressBar.value = tab?.url || "";
  if (tab) updateTabLabel(tab);
}

function goHome() {
  const tab = currentTab();
  if (!tab) return;
  tab.url = "";
  tab.title = "New Tab";
  tab.view.replaceChildren(makeHomeView());
  updateTabLabel(tab);
  updateAddress();
}

function setCloaking(enabled) {
  const preset = cloakPreset.value;
  if (!enabled) {
    document.title = currentTab()?.title && currentTab().title !== "New Tab"
      ? `${currentTab().title} — Lyra`
      : "Lyra";
    favicon.href = defaultFavicon;
    return;
  }
  const disguise = preset === "classes"
    ? { title: "Classes", color: "#6f70dc" }
    : { title: "Google Drive", color: "#58a86d" };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${disguise.color}"/><path d="M20 18h24v5H20zm0 12h24v5H20zm0 12h16v5H20z" fill="#fff"/></svg>`;
  document.title = disguise.title;
  favicon.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

document.querySelector("#address-form").addEventListener("submit", (event) => {
  event.preventDefault();
  navigate(addressBar.value);
  addressBar.blur();
});
document.querySelector("#new-tab").addEventListener("click", () => createTab());
document.querySelector("#home-button").addEventListener("click", goHome);
document.querySelector("#back-button").addEventListener("click", () => {
  try { currentTab()?.view.querySelector("iframe")?.contentWindow.history.back(); } catch { /* Navigation may be restricted by the site. */ }
});
document.querySelector("#forward-button").addEventListener("click", () => {
  try { currentTab()?.view.querySelector("iframe")?.contentWindow.history.forward(); } catch { /* Navigation may be restricted by the site. */ }
});
document.querySelector("#reload-button").addEventListener("click", () => {
  const frame = currentTab()?.view.querySelector("iframe");
  if (frame) frame.contentWindow.location.reload();
  else goHome();
});
document.querySelector("#settings-button").addEventListener("click", () => settingsDialog.showModal());
cloakToggle.addEventListener("change", () => {
  localStorage.setItem("lyra-cloak", String(cloakToggle.checked));
  setCloaking(cloakToggle.checked);
});
cloakPreset.addEventListener("change", () => {
  localStorage.setItem("lyra-cloak-preset", cloakPreset.value);
  setCloaking(cloakToggle.checked);
});

document.addEventListener("keydown", (event) => {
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

cloakPreset.value = localStorage.getItem("lyra-cloak-preset") || "drive";
cloakToggle.checked = localStorage.getItem("lyra-cloak") === "true";
createTab();
setCloaking(cloakToggle.checked);

navigator.serviceWorker?.register("/uv/uv.sw.js", { scope: "/" }).catch((error) => {
  console.debug("Proxy service worker registration skipped:", error);
});
