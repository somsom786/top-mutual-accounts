import {
  formatHandle,
  normalizeHandle,
} from "./mutuals.js";

const form = document.querySelector("#scan-form");
const handleInput = document.querySelector("#handle");
const scanButton = document.querySelector("#scan-button");
const statusElement = document.querySelector("#status");
const progressElement = document.querySelector("#progress");
const progressBar = document.querySelector("#progress span");
const resultList = document.querySelector("#result-list");
const emptyState = document.querySelector("#empty-state");
const resultsSubtitle = document.querySelector("#results-subtitle");
const metricElements = {
  following: document.querySelector("#metric-following"),
  mutuals: document.querySelector("#metric-mutuals"),
  scanned: document.querySelector("#metric-scanned"),
  found: document.querySelector("#metric-found"),
};

let activeStream = null;

async function init() {
  const storedHandle = window.localStorage.getItem("top-mutual-accounts-handle");
  if (storedHandle) {
    handleInput.value = storedHandle;
  }

  try {
    const response = await fetch("/api/status");
    const status = await response.json();
    if (!status.tokenConfigured) {
      setStatus("No X_BEARER_TOKEN is configured, so scans use demo data until the server has an API token.");
    }
  } catch {
    setStatus("Server status is unavailable.");
  }
}

function startScan(event) {
  event.preventDefault();

  const handle = normalizeHandle(handleInput.value);
  if (!handle) {
    setStatus("Enter a valid X handle.");
    return;
  }

  window.localStorage.setItem("top-mutual-accounts-handle", formatHandle(handle));
  resetResults();
  setScanning(true);
  setStatus(`Starting scan for ${formatHandle(handle)}.`);

  if (activeStream) {
    activeStream.close();
  }

  activeStream = new EventSource(`/api/scan?handle=${encodeURIComponent(handle)}`);

  activeStream.addEventListener("progress", (eventSourceMessage) => {
    const payload = JSON.parse(eventSourceMessage.data);
    renderProgress(payload);
  });

  activeStream.addEventListener("done", (eventSourceMessage) => {
    const payload = JSON.parse(eventSourceMessage.data);
    renderResults(payload);
    setScanning(false);
    activeStream.close();
    activeStream = null;
  });

  activeStream.addEventListener("scan-error", (eventSourceMessage) => {
    const payload = JSON.parse(eventSourceMessage.data);
    setStatus(payload.message || "Scan failed.");

    setScanning(false);
    if (activeStream) {
      activeStream.close();
      activeStream = null;
    }
  });

  activeStream.onerror = () => {
    if (!activeStream) {
      return;
    }

    setStatus("Scan connection closed.");
    setScanning(false);
    activeStream.close();
    activeStream = null;
  };
}

function renderProgress(payload) {
  setStatus(payload.message || "Scanning...");

  if (payload.stats) {
    updateMetrics({
      followingCount: payload.stats.followingCount,
      mutualCount: payload.stats.mutualCount,
      scannedMutuals: payload.stats.scannedMutuals,
      recommendations: 0,
    });
  }

  if (payload.total) {
    progressElement.setAttribute("aria-hidden", "false");
    progressBar.style.width = `${Math.round((payload.current / payload.total) * 100)}%`;
  } else {
    progressElement.setAttribute("aria-hidden", "false");
    progressBar.style.width = "12%";
  }
}

function renderResults(payload) {
  updateMetrics(payload.stats);
  resultList.replaceChildren();

  if (payload.mode === "demo") {
    setStatus("Demo results shown. Add X_BEARER_TOKEN to the server environment for live X data.");
  } else {
    setStatus(`Scan complete for ${formatHandle(payload.viewer?.username)}.`);
  }

  const count = payload.recommendations?.length || 0;
  resultsSubtitle.textContent = count > 0
    ? `${count} accounts ranked by mutual-follow overlap.`
    : "No recommendations met the mutual threshold.";

  if (count === 0) {
    emptyState.hidden = false;
    emptyState.textContent = "No accounts found yet. Try increasing API scan limits on the server.";
    return;
  }

  emptyState.hidden = true;
  for (const [index, account] of payload.recommendations.entries()) {
    resultList.append(createAccountCard(account, index + 1));
  }

  progressBar.style.width = "100%";
}

function resetResults() {
  resultList.replaceChildren();
  emptyState.hidden = false;
  emptyState.textContent = "Scanning...";
  resultsSubtitle.textContent = "Accounts you do not follow yet, ranked by how many of your mutuals follow them.";
  updateMetrics();
  progressBar.style.width = "0%";
}

function updateMetrics(stats = {}) {
  metricElements.following.textContent = formatNumber(stats.followingCount || 0);
  metricElements.mutuals.textContent = formatNumber(stats.mutualCount || 0);
  metricElements.scanned.textContent = formatNumber(stats.scannedMutuals || 0);
  metricElements.found.textContent = formatNumber(stats.recommendations || 0);
}

function createAccountCard(account, rank) {
  const article = document.createElement("article");
  article.className = "account-card";

  const header = document.createElement("div");
  header.className = "account-card__header";

  const identity = document.createElement("div");
  identity.className = "identity";

  const name = document.createElement("h3");
  name.textContent = account.name || formatHandle(account.username);

  const handle = document.createElement("a");
  handle.href = `https://x.com/${account.username}`;
  handle.target = "_blank";
  handle.rel = "noreferrer";
  handle.textContent = formatHandle(account.username);

  identity.append(name, handle);

  const count = document.createElement("div");
  count.className = "mutual-count";
  count.innerHTML = `<span>${account.mutualCount}</span><small>mutuals</small>`;

  header.append(identity, count);

  const meta = document.createElement("div");
  meta.className = "account-meta";
  meta.append(createPill(`#${rank}`));
  if (account.verified) {
    meta.append(createPill("verified"));
  }
  meta.append(createPill(`${formatNumber(account.publicMetrics.followersCount)} followers`));

  const bio = document.createElement("p");
  bio.className = "bio";
  bio.textContent = account.description || "No bio available.";

  const mutuals = document.createElement("div");
  mutuals.className = "mutuals";
  for (const mutual of account.mutuals.slice(0, 10)) {
    mutuals.append(createPill(formatHandle(mutual.username)));
  }

  if (account.mutuals.length > 10) {
    mutuals.append(createPill(`+${account.mutuals.length - 10}`));
  }

  article.append(header, meta, bio, mutuals);
  return article;
}

function createPill(text) {
  const pill = document.createElement("span");
  pill.className = "pill";
  pill.textContent = text;
  return pill;
}

function setStatus(message) {
  statusElement.textContent = message;
}

function setScanning(scanning) {
  scanButton.disabled = scanning;
  handleInput.disabled = scanning;
  scanButton.textContent = scanning ? "Scanning" : "Scan";
  progressElement.setAttribute("aria-hidden", scanning ? "false" : "true");
}

function formatNumber(value) {
  return new Intl.NumberFormat("en", { notation: value >= 10000 ? "compact" : "standard" }).format(value);
}

form.addEventListener("submit", startScan);
init();
