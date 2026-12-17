
"use strict";

const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  dialog
} = require("electron");

const path = require("node:path");
const fs = require("node:fs/promises");
const net = require("node:net");

const fetch = require("cross-fetch");

let HEADER_HEIGHT = 126;
let SIDEBAR = 52;
let panel = null;
const SEARCH_ENDPOINT = "https://searx.be/search";
const DUCKDUCKGO_ENDPOINT = "https://html.duckduckgo.com/html/";

const MAX_SPEED_DIAL = 10;
const MAX_HISTORY = 1000;
const MAX_BOOKMARKS = 1000;
const MAX_QUERY_LENGTH = 300;
const MAX_URL_LENGTH = 4096;
const MAX_SEARCH_RESPONSE = 5 * 1024 * 1024;

const ALLOWED_CATEGORIES = [
  "general",
  "images",
  "videos",
  "news",
  "sports"
];

// ============================================================
// ESTADO GLOBAL
// ============================================================

let win = null;
let nextTabId = 1;
let activeTabId = null;
let tabs = [];

let history = [];
let bookmarks = [];
let speedDial = [];

let saveQueue = Promise.resolve();

let adguardEngine = null;
let AdGuardRequest = null;
let adguardRequestTypes = null;

let adguardReady = false;
let adguardInitializing = null;
let adguardListenerInstalled = false;

let adguardBlockedCount = 0;
let adguardRulesCount = 0;

let finalQuit = false;

const dataPath = () =>
  path.join(app.getPath("userData"), "chofox-data.json");

const adguardCachePath = () =>
  path.join(app.getPath("userData"), "adguard-filters");

const temporaryDataPath = () =>
  `${dataPath()}.tmp`;

// ============================================================
// UTILITÁRIOS
// ============================================================

function cleanString(value, maxLength = 500) {
  if (typeof value !== "string") return "";

  return value
    .trim()
    .slice(0, maxLength);
}

function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isValidDate(value) {
  return Number.isFinite(value) && value > 0;
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

// ============================================================
// DADOS E PERSISTÊNCIA
// ============================================================

function defaultSpeedDial() {
  return [
    {
      id: "youtube",
      title: "YouTube",
      url: "https://www.youtube.com/",
      favicon: ""
    },
    {
      id: "google",
      title: "Google",
      url: "https://www.google.com/",
      favicon: ""
    },
    {
      id: "wikipedia",
      title: "Wikipedia",
      url: "https://www.wikipedia.org/",
      favicon: ""
    },
    {
      id: "github",
      title: "GitHub",
      url: "https://github.com/",
      favicon: ""
    }
  ];
}

function sanitizeHistory(items) {
  if (!Array.isArray(items)) return [];

  return items
    .slice(0, MAX_HISTORY)
    .map(item => {
      if (!isPlainObject(item)) return null;

      const url = safeUrl(item.url);

      if (!url) return null;

      return {
        url,
        title: cleanString(item.title, 300) || url,
        date: isValidDate(Number(item.date))
          ? Number(item.date)
          : Date.now()
      };
    })
    .filter(Boolean);
}

function sanitizeBookmarks(items) {
  if (!Array.isArray(items)) return [];

  return items
    .slice(0, MAX_BOOKMARKS)
    .map(item => {
      if (!isPlainObject(item)) return null;

      const url = safeUrl(item.url);
      const title = cleanString(item.title, 100);

      if (!url || !title) return null;

      return {
        id: cleanString(item.id, 100) || createId(),
        title,
        url,
        favicon: safeUrl(item.favicon) || ""
      };
    })
    .filter(Boolean);
}

function sanitizeSpeedDial(items) {
  if (!Array.isArray(items)) return defaultSpeedDial();

  const result = [];
  const seen = new Set();

  for (const item of items) {
    if (result.length >= MAX_SPEED_DIAL) break;
    if (!isPlainObject(item)) continue;

    const url = safeUrl(item.url);
    const title = cleanString(item.title, 50);

    if (!url || !title || seen.has(url)) continue;

    seen.add(url);

    result.push({
      id: cleanString(item.id, 100) || createId(),
      title,
      url,
      favicon: safeUrl(item.favicon) || ""
    });
  }

  return result.length ? result : defaultSpeedDial();
}

async function loadData() {
  try {
    const raw = await fs.readFile(dataPath(), "utf8");
    const data = JSON.parse(raw);

    if (!isPlainObject(data)) {
      throw new Error("Formato de dados inválido.");
    }

    history = sanitizeHistory(data.history);
    bookmarks = sanitizeBookmarks(data.bookmarks);
    speedDial = sanitizeSpeedDial(data.speedDial);

    console.log("[Chofox] Dados carregados.");
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error(
        "[Chofox] Não foi possível carregar os dados:",
        error
      );
    }

    history = [];
    bookmarks = [];
    speedDial = defaultSpeedDial();
  }
}

function saveData() {
  const snapshot = JSON.stringify({
    history: history.slice(0, MAX_HISTORY),
    bookmarks: bookmarks.slice(0, MAX_BOOKMARKS),
    speedDial: speedDial.slice(0, MAX_SPEED_DIAL)
  }, null, 2);

  saveQueue = saveQueue
    .catch(() => {})
    .then(async () => {
      const temporaryPath = temporaryDataPath();

      await fs.writeFile(
        temporaryPath,
        snapshot,
        "utf8"
      );

      try {
        await fs.rename(
          temporaryPath,
          dataPath()
        );
      } catch (error) {
        // Compatibilidade com situações em que o Windows
        // não permite substituir diretamente o arquivo.
        if (
          error.code !== "EEXIST" &&
          error.code !== "EPERM"
        ) {
          throw error;
        }

        await fs.rm(dataPath(), { force: true });

        await fs.rename(
          temporaryPath,
          dataPath()
        );
      }
    })
    .catch(error => {
      console.error(
        "[Chofox] Erro ao salvar dados:",
        error
      );
    });

  return saveQueue;
}

// ============================================================
// ADGUARD CONTENT BLOCKER
// ============================================================

const ADGUARD_FILTERS = [
  {
    id: 2,
    name: "AdGuard Base",
    url: "https://filters.adtidy.org/extension/chromium/filters/2.txt"
  },
  {
    id: 3,
    name: "AdGuard Tracking Protection",
    url: "https://filters.adtidy.org/extension/chromium/filters/3.txt"
  }
];

const ADGUARD_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const ADGUARD_MAX_FILTER_SIZE = 15 * 1024 * 1024;
const ADGUARD_DOWNLOAD_TIMEOUT = 30000;

async function downloadAdGuardFilter(filter) {
  const directory = adguardCachePath();
  const filePath = path.join(directory, `${filter.id}.txt`);
  const temporaryPath = `${filePath}.tmp`;

  await fs.mkdir(directory, { recursive: true });

  // ----------------------------------------------------------
  // CACHE
  // ----------------------------------------------------------

  try {
    const stat = await fs.stat(filePath);

    if (
      stat.isFile() &&
      stat.size > 0 &&
      stat.size <= ADGUARD_MAX_FILTER_SIZE &&
      Date.now() - stat.mtimeMs < ADGUARD_CACHE_MAX_AGE
    ) {
      const cached = await fs.readFile(filePath, "utf8");

      if (cached.trim()) {
        console.log(`[Chofox] Cache carregado: ${filter.name}`);
        return cached;
      }
    }
  } catch {
    // Cache ausente ou inválido.
  }

  // ----------------------------------------------------------
  // DOWNLOAD
  // ----------------------------------------------------------

  console.log(`[Chofox] Baixando ${filter.name}...`);

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    ADGUARD_DOWNLOAD_TIMEOUT
  );

  try {
    const response = await fetch(filter.url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Chofox Browser/1.0",
        "Accept": "text/plain"
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const contentLength = Number(
      response.headers.get("content-length") || 0
    );

    if (
      Number.isFinite(contentLength) &&
      contentLength > ADGUARD_MAX_FILTER_SIZE
    ) {
      throw new Error("Lista excedeu o tamanho permitido.");
    }

    const content = await response.text();

    if (
      !content.trim() ||
      Buffer.byteLength(content, "utf8") > ADGUARD_MAX_FILTER_SIZE
    ) {
      throw new Error("Lista inválida ou maior que o limite permitido.");
    }

    if (!content.includes("!")) {
      throw new Error("Formato inesperado da lista de filtros.");
    }

    await fs.writeFile(
      temporaryPath,
      content,
      "utf8"
    );

    try {
      await fs.rename(temporaryPath, filePath);
    } catch (error) {
      if (
        error.code !== "EEXIST" &&
        error.code !== "EPERM"
      ) {
        throw error;
      }

      await fs.rm(filePath, { force: true });

      await fs.rename(
        temporaryPath,
        filePath
      );
    }

    console.log(`[Chofox] ${filter.name} atualizado.`);

    return content;
  } catch (error) {
    console.warn(
      `[Chofox] Falha ao baixar ${filter.name}:`,
      error.message
    );

    // --------------------------------------------------------
    // CACHE ANTIGO COMO RESERVA
    // --------------------------------------------------------

    try {
      const cached = await fs.readFile(filePath, "utf8");

      if (
        cached.trim() &&
        Buffer.byteLength(cached, "utf8") <= ADGUARD_MAX_FILTER_SIZE
      ) {
        console.warn(
          `[Chofox] Utilizando cache antigo: ${filter.name}`
        );

        return cached;
      }
    } catch {
      // Não existe cache utilizável.
    }

    throw error;
  } finally {
    clearTimeout(timeout);

    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

function mapElectronRequestType(resourceType, RequestType) {
  const mapping = {
    mainFrame: "Document",
    subFrame: "SubDocument",
    stylesheet: "Stylesheet",
    script: "Script",
    image: "Image",
    font: "Font",
    media: "Media",
    xhr: "XmlHttpRequest",
    fetch: "XmlHttpRequest",
    websocket: "WebSocket",
    webSocket: "WebSocket",
    object: "Object",
    ping: "Other",
    cspReport: "Other",
    other: "Other"
  };

  const typeName = mapping[resourceType] || "Other";

  return RequestType[typeName] ?? RequestType.Other;
}

function installAdGuardRequestListener(browserSession) {
  if (adguardListenerInstalled) {
    return;
  }

  browserSession.webRequest.onBeforeRequest(
    {
      urls: [
        "http://*/*",
        "https://*/*"
      ]
    },
    (details, callback) => {
      let cancelRequest = false;

      try {
        if (
          adguardReady &&
          adguardEngine &&
          AdGuardRequest
        ) {
          const sourceUrl =
            details.frame?.url ||
            details.referrer ||
            "";

          const requestType = mapElectronRequestType(
            details.resourceType,
            adguardRequestTypes
          );

          const request = new AdGuardRequest(
            details.url,
            sourceUrl,
            requestType
          );

          const result = adguardEngine.matchRequest(request);
          const rule = result?.getBasicResult?.();

          if (rule && !rule.isAllowlist()) {
            cancelRequest = true;
            adguardBlockedCount++;
          }
        }
      } catch (error) {
        console.warn(
          "[Chofox] Erro ao analisar requisição:",
          error.message
        );
      }

      // O callback sempre é executado uma única vez.
      callback(
        cancelRequest
          ? { cancel: true }
          : {}
      );
    }
  );

  adguardListenerInstalled = true;
}

async function initializeAdGuard() {
  if (adguardReady) {
    return true;
  }

  if (adguardInitializing) {
    return adguardInitializing;
  }

  adguardInitializing = (async () => {
    const browserSession = session.defaultSession;

    console.log("[Chofox] Inicializando AdGuard...");

    try {
      const module = await import("@adguard/tsurlfilter");

      const {
        Engine,
        Request,
        RequestType,
        setConfiguration
      } = module;

      if (
        typeof Engine?.createAsync !== "function" ||
        typeof Request !== "function" ||
        !RequestType
      ) {
        throw new Error(
          "A API do AdGuard não foi carregada corretamente."
        );
      }

      AdGuardRequest = Request;
      adguardRequestTypes = RequestType;

      if (typeof setConfiguration === "function") {
        setConfiguration({
          engine: "extension",
          version: app.getVersion(),
          verbose: false
        });
      }

      // Baixa as listas simultaneamente.
      const filters = await Promise.all(
        ADGUARD_FILTERS.map(async filter => ({
          id: filter.id,
          content: await downloadAdGuardFilter(filter)
        }))
      );

      const engine = await Engine.createAsync({
        filters
      });

      if (
        !engine ||
        typeof engine.matchRequest !== "function"
      ) {
        throw new Error(
          "O mecanismo de filtragem não foi criado corretamente."
        );
      }

      const rulesCount = engine.getRulesCount();

      if (
        !Number.isFinite(rulesCount) ||
        rulesCount <= 0
      ) {
        throw new Error(
          "Nenhuma regra válida foi carregada."
        );
      }

      adguardEngine = engine;
      adguardRulesCount = rulesCount;

      installAdGuardRequestListener(browserSession);

      adguardReady = true;

      console.log(
        `[Chofox] AdGuard ativado: ${rulesCount} regras carregadas.`
      );

      sendState();

      return true;
    } catch (error) {
      adguardEngine = null;
      AdGuardRequest = null;
      adguardRequestTypes = null;

      adguardReady = false;
      adguardRulesCount = 0;

      console.error(
        "[Chofox] Não foi possível iniciar o AdGuard:",
        error
      );

      sendState();

      return false;
    }
  })();

  try {
    return await adguardInitializing;
  } finally {
    adguardInitializing = null;
  }
}

function getProtectionState() {
  return {
    engine: "AdGuard",
    enabled: adguardReady,
    blockedRequests: adguardBlockedCount,
    rulesCount: adguardRulesCount
  };
}

// ============================================================
// SEGURANÇA E IPC
// ============================================================

function isTrustedSender(event) {
  if (!win || win.isDestroyed()) return false;
  if (event.sender !== win.webContents) return false;

  try {
    return event.senderFrame === win.webContents.mainFrame;
  } catch {
    return false;
  }
}

function handle(channel, callback) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) {
      throw new Error("Origem IPC não autorizada.");
    }

    return callback(...args);
  });
}

function safeUrl(input) {
  if (typeof input !== "string") return null;

  const value = input.trim();

  if (!value || value.length > MAX_URL_LENGTH) {
    return null;
  }

  try {
    const parsed = new URL(value);

    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:"
    ) {
      return null;
    }

    if (!parsed.hostname) return null;

    if (parsed.username || parsed.password) {
      return null;
    }

    return parsed.href;
  } catch {
    return null;
  }
}

// ============================================================
// INTERPRETAÇÃO DA BARRA DE ENDEREÇOS
// ============================================================

function isDottedDomain(value) {
  if (typeof value !== "string") return false;

  const input = value.trim();

  if (!input || input.length > MAX_URL_LENGTH) {
    return false;
  }

  if (/\s/.test(input)) return false;
  if (input.includes("@")) return false;
  if (input.includes("\\")) return false;

  try {
    const parsed = new URL(`https://${input}`);

    const hostname = parsed.hostname
      .toLowerCase()
      .replace(/\.$/, "");

    if (!hostname || !hostname.includes(".")) {
      return false;
    }

    if (net.isIP(hostname) === 4) {
      return true;
    }

    const labels = hostname.split(".");

    if (labels.length < 2) return false;

    for (const label of labels) {
      if (
        !label ||
        label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
      ) {
        return false;
      }
    }

    const tld = labels[labels.length - 1];

    return tld.length >= 2;
  } catch {
    return false;
  }
}

function resolveAddress(input) {
  const value = cleanString(input, MAX_URL_LENGTH);

  if (!value) return null;

  if (/^https?:\/\//i.test(value)) {
    return safeUrl(value);
  }

  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value)) {
    return null;
  }

  if (!isDottedDomain(value)) {
    return null;
  }

  return safeUrl(`https://${value}`);
}

// ============================================================
// ABAS E ESTADO
// ============================================================

function getTab(id) {
  return tabs.find(tab => tab.id === Number(id));
}

function getNavigationCapabilities(tab) {
  if (
    !tab?.view ||
    tab.view.webContents.isDestroyed() ||
    tab.internal
  ) {
    return {
      canGoBack: false,
      canGoForward: false
    };
  }

  try {
    const navigation =
      tab.view.webContents.navigationHistory;

    return {
      canGoBack: navigation.canGoBack(),
      canGoForward: navigation.canGoForward()
    };
  } catch {
    return {
      canGoBack: false,
      canGoForward: false
    };
  }
}

function publicState() {
  const activeTab = getTab(activeTabId);
  const navigation = getNavigationCapabilities(activeTab);

  return {
    tabs: tabs.map(tab => ({
      id: tab.id,
      title: tab.title,
      url: tab.url,
      loading: tab.loading,
      favicon: tab.favicon,
      internal: tab.internal
    })),

    activeTabId,

    history: history.slice(0, 100),
    bookmarks,
    speedDial,

    canGoBack: navigation.canGoBack,
    canGoForward: navigation.canGoForward,

    protection: getProtectionState()
  };
}

function sendState() {
  if (!win || win.isDestroyed()) return;
  if (win.webContents.isDestroyed()) return;

  try {
    win.webContents.send(
      "chofox:state",
      publicState()
    );
  } catch (error) {
    console.error(
      "[Chofox] Erro ao atualizar estado:",
      error
    );
  }
}

function updateBounds() {
  if (!win || win.isDestroyed()) return;

  const { width, height } = win.getContentBounds();
  const left = SIDEBAR + (panel ? 380 : 0);
  if (panel) panel.setBounds({ x: SIDEBAR, y: HEADER_HEIGHT, width: 380, height: Math.max(0, height - HEADER_HEIGHT) });

  for (const tab of tabs) {
    if (!tab.view) continue;

    tab.view.setBounds({
      x: left,
      y: HEADER_HEIGHT,
      width: Math.max(0, width - left),
      height: Math.max(0, height - HEADER_HEIGHT)
    });
  }
}

function setActiveTab(id) {
  const tab = getTab(id);

  if (!tab) return false;

  activeTabId = tab.id;

  for (const item of tabs) {
    if (!item.view) continue;

    item.view.setVisible(
      item.id === activeTabId && !item.internal
    );
  }

  if (
    tab.internal &&
    win &&
    !win.isDestroyed()
  ) {
    win.webContents.send("chofox:internal-page", {
      type: tab.internal,
      query: tab.query || "",
      category: tab.category || "general"
    });
  }

  updateBounds();
  sendState();

  return true;
}

// ============================================================
// HISTÓRICO
// ============================================================

function addHistory(url, title) {
  const valid = safeUrl(url);

  if (!valid) return;

  const now = Date.now();
  const previous = history[0];

  if (
    previous &&
    previous.url === valid &&
    now - previous.date < 3000
  ) {
    previous.title =
      cleanString(title, 300) || previous.title;

    previous.date = now;
  } else {
    history.unshift({
      url: valid,
      title: cleanString(title, 300) || valid,
      date: now
    });
  }

  history = history.slice(0, MAX_HISTORY);

  saveData();
}

// ============================================================
// PÁGINAS INTERNAS
// ============================================================

function setTabInternal(
  tab,
  type,
  query = "",
  category = "general"
) {
  if (!tab || !tab.view) return;

  const contents = tab.view.webContents;

  if (!contents.isDestroyed()) {
    contents.stop();
  }

  tab.internal = type;
  tab.query = cleanString(query, MAX_QUERY_LENGTH);

  tab.category = ALLOWED_CATEGORIES.includes(category)
    ? category
    : "general";

  tab.url = type === "home"
    ? "chofox://home"
    : `chofox://search?q=${encodeURIComponent(tab.query)}`;

  tab.title = type === "home"
    ? "Nova aba"
    : `${tab.query} - Pesquisa Chofox`;

  tab.loading = false;

  tab.view.setVisible(false);

  if (
    tab.id === activeTabId &&
    win &&
    !win.isDestroyed()
  ) {
    win.webContents.send("chofox:internal-page", {
      type,
      query: tab.query,
      category: tab.category
    });
  }

  sendState();
}

// ============================================================
// NAVEGAÇÃO
// ============================================================

function showNavigationError(tab, message, url) {
  if (
    tab.id === activeTabId &&
    win &&
    !win.isDestroyed()
  ) {
    win.webContents.send("chofox:navigation-error", {
      message: cleanString(message, 1000) ||
        "Não foi possível carregar a página.",

      url: safeUrl(url) || tab.url
    });
  }
}

function navigateTab(tab, input) {
  if (!tab || !tab.view) return;

  const queryOrAddress = cleanString(
    input,
    MAX_URL_LENGTH
  );

  if (!queryOrAddress) return;

  const address = resolveAddress(queryOrAddress);

  if (address) {
    loadTabUrl(tab, address);
    return;
  }

  const query = queryOrAddress.slice(
    0,
    MAX_QUERY_LENGTH
  );

  setTabInternal(
    tab,
    "search",
    query,
    "general"
  );
}

function loadTabUrl(tab, address) {
  const valid = safeUrl(address);

  if (!valid || !tab?.view) return;

  tab.internal = null;
  tab.query = "";
  tab.url = valid;
  tab.title = "Carregando...";
  tab.loading = true;

  tab.view.setVisible(tab.id === activeTabId);

  sendState();

  tab.view.webContents.loadURL(valid).catch(error => {
    tab.loading = false;

    showNavigationError(
      tab,
      error.message,
      valid
    );

    sendState();
  });
}

// ============================================================
// CRIAÇÃO DE ABAS
// ============================================================

function createTab(options = {}) {
  const id = nextTabId++;

  const view = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  const tab = {
    id,
    view,

    title: "Nova aba",
    url: "chofox://home",
    favicon: "",

    loading: false,
    internal: "home",

    query: "",
    category: "general"
  };

  tabs.push(tab);

  win.contentView.addChildView(view);

  const contents = view.webContents;

  contents.setWindowOpenHandler(({ url }) => {
    const valid = safeUrl(url);

    if (valid) {
      createTab({
        url: valid,
        activate: true
      });
    }

    return {
      action: "deny"
    };
  });

  contents.on("will-navigate", (event, url) => {
    if (!safeUrl(url)) {
      event.preventDefault();
    }
  });

  contents.on("will-redirect", (event, url) => {
    if (!safeUrl(url)) {
      event.preventDefault();
    }
  });

  contents.on("page-title-updated", (_event, title) => {
    tab.title = cleanString(title, 300) || tab.url;
    sendState();
  });

  contents.on("page-favicon-updated", (_event, favicons) => {
    tab.favicon = Array.isArray(favicons)
      ? safeUrl(favicons[0]) || ""
      : "";

    sendState();
  });

  contents.on("did-start-loading", () => {
    tab.loading = true;
    sendState();
  });

  contents.on("did-stop-loading", () => {
    tab.loading = false;

    if (contents.isDestroyed()) return;

    tab.url = safeUrl(contents.getURL()) || tab.url;
    tab.title = cleanString(contents.getTitle(), 300) ||
      tab.title;

    sendState();
  });

  contents.on("did-navigate", (_event, url) => {
    const valid = safeUrl(url);

    if (!valid) return;

    tab.url = valid;
    tab.internal = null;

    addHistory(
      valid,
      contents.getTitle() || tab.title
    );

    sendState();
  });

  contents.on(
    "did-navigate-in-page",
    (_event, url, isMainFrame) => {
      if (!isMainFrame) return;

      const valid = safeUrl(url);

      if (!valid) return;

      tab.url = valid;

      addHistory(
        valid,
        contents.getTitle() || tab.title
      );

      sendState();
    }
  );

  contents.on(
    "did-fail-load",
    (
      _event,
      errorCode,
      errorDescription,
      validatedURL,
      isMainFrame
    ) => {
      if (!isMainFrame || errorCode === -3) return;

      tab.loading = false;

      showNavigationError(
        tab,
        errorDescription,
        validatedURL
      );

      sendState();
    }
  );

  contents.on("render-process-gone", () => {
    tab.loading = false;

    showNavigationError(
      tab,
      "A página foi encerrada inesperadamente.",
      tab.url
    );

    sendState();
  });

  view.setVisible(false);

  if (options.url) {
    navigateTab(tab, options.url);
  } else {
    setTabInternal(tab, "home");
  }

  if (options.activate !== false) {
    setActiveTab(id);
  }

  return tab;
}

// ============================================================
// FECHAMENTO DE ABAS
// ============================================================

function closeTab(id) {
  const index = tabs.findIndex(
    tab => tab.id === Number(id)
  );

  if (index < 0) return;

  const [tab] = tabs.splice(index, 1);
  if (!tab.internal && safeUrl(tab.url)) closedTabs.push(tab.url);

  try {
    if (win && !win.isDestroyed()) {
      win.contentView.removeChildView(tab.view);
    }

    if (!tab.view.webContents.isDestroyed()) {
      tab.view.webContents.close();
    }
  } catch (error) {
    console.error(
      "[Chofox] Erro ao fechar aba:",
      error
    );
  }

  if (activeTabId === tab.id) {
    if (tabs.length) {
      const next = tabs[Math.max(0, index - 1)];
      setActiveTab(next.id);
    } else {
      createTab();
    }
  }

  sendState();
}

// ============================================================
// PESQUISADOR CHOFOX
// ============================================================

function decodeHtmlEntities(value) {
  const named = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    rsquo: "’",
    lsquo: "‘",
    rdquo: "”",
    ldquo: "“",
    hellip: "…",
    copy: "©",
    reg: "®"
  };

  return String(value || "").replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, entity) => {
      if (entity[0] === "#") {
        const hex = entity[1]?.toLowerCase() === "x";

        const number = Number.parseInt(
          entity.slice(hex ? 2 : 1),
          hex ? 16 : 10
        );

        if (
          Number.isFinite(number) &&
          number >= 0 &&
          number <= 0x10FFFF
        ) {
          try {
            return String.fromCodePoint(number);
          } catch {}
        }

        return match;
      }

      return named[entity.toLowerCase()] ?? match;
    }
  );
}

function stripHtml(value) {
  return decodeHtmlEntities(
    String(value || "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function getHtmlAttribute(attributes, name) {
  const expression = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i"
  );

  const match = String(attributes || "").match(expression);

  return match
    ? decodeHtmlEntities(
        match[1] ?? match[2] ?? match[3] ?? ""
      )
    : "";
}

function resolveDuckDuckGoUrl(rawUrl) {
  if (!rawUrl) return null;

  try {
    const parsed = new URL(
      rawUrl,
      DUCKDUCKGO_ENDPOINT
    );

    const redirected = parsed.searchParams.get("uddg");

    if (redirected) {
      return safeUrl(redirected);
    }

    return safeUrl(parsed.href);
  } catch {
    return null;
  }
}

function parseDuckDuckGoResults(html) {
  const results = [];

  const anchorExpression =
    /<a\b(?=[^>]*class=["'][^"']*\bresult__a\b)([^>]*)>([\s\S]*?)<\/a>/gi;

  const snippetExpression =
    /<(?:a|div|td)\b(?=[^>]*class=["'][^"']*\bresult__snippet\b)([^>]*)>([\s\S]*?)<\/(?:a|div|td)>/gi;

  const anchors = [...html.matchAll(anchorExpression)];
  const snippets = [...html.matchAll(snippetExpression)];

  for (
    let index = 0;
    index < anchors.length && index < 30;
    index++
  ) {
    const match = anchors[index];

    const rawUrl = getHtmlAttribute(
      match[1],
      "href"
    );

    const url = resolveDuckDuckGoUrl(rawUrl);
    const title = stripHtml(match[2]);

    const snippetMatch = snippets[index];

    const snippetHtml = snippetMatch
      ? snippetMatch[2] || ""
      : "";

    const content = stripHtml(snippetHtml);

    if (!url || !title) continue;

    results.push({
      title: title.slice(0, 300),
      url,
      content: content.slice(0, 700),
      engine: "DuckDuckGo",
      img_src: "",
      thumbnail: "",
      publishedDate: null
    });
  }

  return results;
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 15000);

  try {
    return await fetch(url, {
      ...options,
      redirect: "follow",
      signal: controller.signal,

      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",

        Accept: "application/json, text/html;q=0.9, */*;q=0.8",

        ...(options.headers || {})
      }
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function readLimitedResponse(response) {
  const body = await response.text();

  if (
    Buffer.byteLength(body, "utf8") >
    MAX_SEARCH_RESPONSE
  ) {
    throw new Error(
      "A resposta da pesquisa excedeu o limite permitido."
    );
  }

  return body;
}

function normalizeSearxResults(data) {
  if (!data || !Array.isArray(data.results)) {
    throw new Error(
      "A instância não retornou uma lista válida de resultados."
    );
  }

  return data.results
    .slice(0, 30)
    .map(item => {
      if (!item || typeof item !== "object") {
        return null;
      }

      return {
        title: cleanString(item.title, 300) ||
          "Sem título",

        url: safeUrl(item.url) || "",

        content: cleanString(item.content, 700),

        engine: cleanString(item.engine, 100) ||
          "SearXNG",

        img_src: safeUrl(item.img_src) || "",

        thumbnail: safeUrl(item.thumbnail) || "",

        publishedDate: item.publishedDate || null
      };
    })
    .filter(item => item && item.url);
}

async function searchSearx(query, category, page) {
  const endpoint = new URL(SEARCH_ENDPOINT);

  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("format", "json");
  endpoint.searchParams.set("language", "pt-BR");
  endpoint.searchParams.set("safesearch", "2");
  endpoint.searchParams.set("pageno", String(page));

  if (category !== "general") {
    endpoint.searchParams.set("categories", category);
  }

  const response = await fetchWithTimeout(
    endpoint.href,
    {
      headers: {
        Accept: "application/json"
      }
    }
  );

  if (!response.ok) {
    throw new Error(
      `SearXNG respondeu com HTTP ${response.status}.`
    );
  }

  const contentType = (
    response.headers.get("content-type") || ""
  ).toLowerCase();

  const body = await readLimitedResponse(response);
  const trimmedBody = body.trim();

  if (
    contentType.includes("text/html") ||
    /^<!doctype/i.test(trimmedBody) ||
    /^<html/i.test(trimmedBody) ||
    trimmedBody.startsWith("<")
  ) {
    throw new Error(
      "SearXNG devolveu HTML em vez de JSON."
    );
  }

  let data;

  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(
      "SearXNG respondeu com JSON inválido."
    );
  }

  return {
    results: normalizeSearxResults(data),
    provider: "SearXNG"
  };
}

async function searchDuckDuckGo(query) {
  const endpoint = new URL(DUCKDUCKGO_ENDPOINT);

  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("kl", "br-pt");
  endpoint.searchParams.set("kp", "1");

  const response = await fetchWithTimeout(
    endpoint.href,
    {
      headers: {
        Accept: "text/html"
      }
    }
  );

  if (!response.ok) {
    throw new Error(
      `DuckDuckGo respondeu com HTTP ${response.status}.`
    );
  }

  const contentType = (
    response.headers.get("content-type") || ""
  ).toLowerCase();

  if (
    contentType &&
    !contentType.includes("text/html") &&
    !contentType.includes("application/xhtml")
  ) {
    throw new Error(
      "DuckDuckGo devolveu um formato inesperado."
    );
  }

  const html = await readLimitedResponse(response);

  if (
    /captcha|anomaly|automated requests|unusual traffic/i.test(html)
  ) {
    throw new Error(
      "DuckDuckGo solicitou uma verificação."
    );
  }

  const results = parseDuckDuckGoResults(html);

  if (!results.length) {
    throw new Error(
      "DuckDuckGo não apresentou resultados interpretáveis."
    );
  }

  return {
    results,
    provider: "DuckDuckGo"
  };
}

async function getText(url) {
  const response = await fetchWithTimeout(url, { headers: { "Accept-Language": "pt-BR,pt;q=0.9" } });
  if (!response.ok) throw new Error("A fonte respondeu com HTTP " + response.status + ".");
  return readLimitedResponse(response);
}

async function searchMedia(query, category, page) {
  if (category === "images") {
    const html = await getText("https://www.bing.com/images/async?q=" + encodeURIComponent(query) +
      "&first=" + ((page - 1) * 35 + 1) + "&count=35&adlt=strict&mkt=pt-BR");
    const results = [];
    for (const match of html.matchAll(/\sm="([^"]*murl[^"]*)"/g)) {
      try {
        const data = JSON.parse(decodeHtmlEntities(match[1]));
        const url = safeUrl(data.purl);
        if (url) results.push({ title: cleanString(data.t, 120), url, content: "", img_src: safeUrl(data.turl) || "" });
      } catch {}
    }
    return { results, provider: "Bing Imagens" };
  }

  if (category === "videos") {
    const html = await getText("https://www.youtube.com/results?hl=pt-BR&gl=BR&search_query=" + encodeURIComponent(query));
    const found = html.match(/ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!found) throw new Error("Não consegui ler os vídeos do YouTube.");
    const results = [];
    const walk = node => {
      if (!node || typeof node !== "object" || results.length >= 30) return;
      const video = node.videoRenderer;
      if (video?.videoId) {
        results.push({
          title: cleanString(video.title?.runs?.[0]?.text, 300),
          url: "https://www.youtube.com/watch?v=" + video.videoId,
          content: [video.ownerText?.runs?.[0]?.text, video.lengthText?.simpleText, video.publishedTimeText?.simpleText].filter(Boolean).join(" | "),
          thumbnail: "https://i.ytimg.com/vi/" + video.videoId + "/mqdefault.jpg"
        });
        return;
      }
      Object.values(node).forEach(walk);
    };
    walk(JSON.parse(found[1]));
    return { results, provider: "YouTube" };
  }

  const term = category === "sports" ? query + " esporte" : query;
  const xml = await getText("https://news.google.com/rss/search?hl=pt-BR&gl=BR&ceid=BR:pt-419&q=" + encodeURIComponent(term));
  const tag = (item, name) => decodeHtmlEntities(item.match(new RegExp("<" + name + "[^>]*>([\\s\\S]*?)</" + name + ">"))?.[1] || "");
  const results = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 30).map(([, item]) => {
    const date = new Date(tag(item, "pubDate"));
    return {
      title: cleanString(tag(item, "title"), 300),
      url: safeUrl(tag(item, "link")) || "",
      content: [tag(item, "source"), isNaN(date) ? "" : date.toLocaleDateString("pt-BR")].filter(Boolean).join(" | ")
    };
  }).filter(result => result.url);
  return { results, provider: "Google Notícias" };
}

let duckPausedUntil = 0;

async function searchBing(query, page) {
  const xml = await getText("https://www.bing.com/search?format=rss&setlang=pt-BR&cc=BR&adlt=strict&q=" +
    encodeURIComponent(query) + "&first=" + ((page - 1) * 10 + 1));
  const tag = (item, name) => decodeHtmlEntities(item.match(new RegExp("<" + name + "[^>]*>([\\s\\S]*?)</" + name + ">"))?.[1] || "");
  const results = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
    title: cleanString(tag(item, "title"), 300),
    url: safeUrl(tag(item, "link")) || "",
    content: cleanString(stripHtml(tag(item, "description")), 700)
  })).filter(result => result.url);
  if (!results.length) throw new Error("O Bing não retornou resultados.");
  return { results, provider: "Bing" };
}

async function searchWeb(
  query,
  category = "general",
  page = 1
) {
  const cleanQuery = cleanString(
    query,
    MAX_QUERY_LENGTH
  );

  const selectedCategory =
    ALLOWED_CATEGORIES.includes(category)
      ? category
      : "general";

  const selectedPage = Math.max(
    1,
    Math.min(20, Number(page) || 1)
  );

  if (!cleanQuery) {
    throw new Error(
      "Digite algo para pesquisar."
    );
  }

  if (selectedCategory !== "general") {
    const media = await searchMedia(cleanQuery, selectedCategory, selectedPage);
    return { query: cleanQuery, category: selectedCategory, fallback: false, ...media };
  }

  const base = { query: cleanQuery, category: selectedCategory };

  if (selectedPage === 1 && Date.now() > duckPausedUntil) {
    let timer;
    try {
      const duck = await Promise.race([
        searchDuckDuckGo(cleanQuery),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("demorou demais")), 2500); })
      ]);
      return { ...base, fallback: false, ...duck };
    } catch (error) {
      // Depois de uma falha, vai direto ao Bing por 2 minutos
      duckPausedUntil = Date.now() + 120000;
      console.warn("[Chofox Search] DuckDuckGo falhou:", error.message);
    } finally {
      clearTimeout(timer);
    }
  }

  return { ...base, fallback: true, ...(await searchBing(cleanQuery, selectedPage)) };
}

// ============================================================
// IPC
// ============================================================

function closePanel() {
  if (!panel) return;
  win.contentView.removeChildView(panel);
  panel.webContents.close();
  panel = null;
}

const LEAGUES = ["bra.1", "bra.2", "eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "por.1", "arg.1", "usa.1", "ksa.1"];
let teamList = null;

async function espn(address) {
  const response = await fetchWithTimeout(address);
  if (!response.ok) throw new Error("ESPN respondeu com HTTP " + response.status);
  return JSON.parse(await readLimitedResponse(response));
}

const plain = text => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Verdadeiro se as palavras diferem por poucas letras (ex.: chealsea)
function close(a, b) {
  if (a === b) return true;
  if (a.length < 6 || b.length < 6 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i + 1);
}

async function findTeam(query) {
  if (!teamList) {
    const lists = await Promise.allSettled(LEAGUES.map(league =>
      espn("https://site.api.espn.com/apis/site/v2/sports/soccer/" + league + "/teams")));
    const found = lists.flatMap(list => list.value?.sports?.[0]?.leagues?.[0]?.teams || []).map(item => item.team);
    if (!found.length) throw new Error("Não consegui carregar a lista de times.");
    teamList = found;
  }
  const words = plain(query).split(" ");
  let best = null, size = 0;
  for (const team of teamList) {
    for (const name of [team.displayName, team.shortDisplayName, team.name]) {
      const parts = plain(name).split(" ");
      const length = parts.join(" ").length;
      if (length > size && length > 3 && words.some((_, i) => parts.every((part, j) => close(words[i + j] || "", part)))) {
        best = team;
        size = length;
      }
    }
  }
  return best;
}

function readMatch(event) {
  const game = event.competitions?.[0] || {};
  const status = game.status || event.status || {};
  const side = where => {
    const c = game.competitors?.find(item => item.homeAway === where) || {};
    return { name: c.team?.displayName || "?", score: String(c.score?.displayValue ?? c.score ?? "") };
  };
  return {
    id: event.id,
    date: event.date,
    state: status.type?.state || "pre",
    detail: status.type?.shortDetail || "",
    clock: status.displayClock || "",
    home: side("home"),
    away: side("away"),
    place: game.venue?.fullName || "",
    league: event.league?.name || "",
    channels: [...new Set((game.broadcasts || []).flatMap(b => b.names || b.media?.shortName || []))]
  };
}

async function football(query) {
  const team = await findTeam(cleanString(query, MAX_QUERY_LENGTH));
  if (!team) return null;
  const base = "https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/teams/" + encodeURIComponent(team.id) + "/schedule";
  const [past, next, today] = await Promise.allSettled([
    espn(base),
    espn(base + "?fixture=true"),
    espn("https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500")
  ]);
  if (past.status === "rejected" && next.status === "rejected") throw new Error("A ESPN não respondeu.");
  const playing = (today.value?.events || []).find(event =>
    event.competitions?.[0]?.competitors?.some(c => String(c.team?.id) === String(team.id)));
  const live = playing ? readMatch(playing) : null;
  const list = data => (data.value?.events || []).map(readMatch).filter(match => match.id !== live?.id);
  const byDate = (a, b) => new Date(a.date) - new Date(b.date);
  return {
    team: team.displayName,
    live,
    next: list(next).filter(m => m.state !== "post").sort(byDate).slice(0, 5),
    past: list(past).filter(m => m.state === "post").sort(byDate).reverse().slice(0, 5)
  };
}

const closedTabs = [];
const downloads = [];
const answers = new Map();
const pending = new Map();
let askId = 0;

const sessionPath = () => path.join(app.getPath("userData"), "chofox-abas.json");

function saveSession() {
  if (!tabs.length) return;
  const urls = tabs.filter(t => !t.internal && safeUrl(t.url)).map(t => t.url);
  const active = urls.indexOf(getTab(activeTabId)?.url);
  try { require("node:fs").writeFileSync(sessionPath(), JSON.stringify({ urls, active })); } catch {}
}

function restoreSession() {
  let saved = {};
  try { saved = JSON.parse(require("node:fs").readFileSync(sessionPath(), "utf8")); } catch {}
  const urls = (saved.urls || []).filter(safeUrl).slice(0, 15);
  const made = urls.map(url => createTab({ url, activate: false }));
  if (made.length) setActiveTab((made[saved.active] || made[0]).id);
  else createTab();
  setInterval(saveSession, 30000);
}

function tellUi(name, value) {
  if (win && !win.isDestroyed()) win.webContents.send("chofox:ui", { name, value });
}

function trackDownload(item) {
  const entry = { id: downloads.length, name: item.getFilename(), state: "baixando", percent: 0, path: "" };
  downloads.push(entry);
  const update = state => {
    const total = item.getTotalBytes();
    entry.percent = total ? Math.round(item.getReceivedBytes() / total * 100) : 0;
    entry.path = item.getSavePath();
    entry.name = entry.path ? path.basename(entry.path) : entry.name;
    entry.state = state;
    tellUi("downloads", downloads);
  };
  item.on("updated", () => update("baixando"));
  item.once("done", (_e, state) => update(state === "completed" ? "concluído" : "cancelado"));
}

function shortcut(event, input) {
  if (input.type !== "keyDown") return;
  const key = input.key.toLowerCase();
  const tab = getTab(activeTabId);
  const page = tab && !tab.internal ? tab.view.webContents : null;
  const ui = name => { win.webContents.focus(); tellUi(name); };
  let action;
  if (key === "f11") action = () => win.setFullScreen(!win.isFullScreen());
  else if (input.control || input.meta) {
    action = {
      t: () => {
        if (!input.shift) { createTab(); ui("address"); }
        else if (closedTabs.length) createTab({ url: closedTabs.pop() });
      },
      w: () => closeTab(activeTabId),
      l: () => ui("address"),
      f: () => page && ui("find"),
      j: () => ui("open-downloads"),
      m: () => page?.setAudioMuted(!page.isAudioMuted()),
      p: () => page?.print(),
      "=": () => page?.setZoomLevel(Math.min(5, page.getZoomLevel() + 0.5)),
      "+": () => page?.setZoomLevel(Math.min(5, page.getZoomLevel() + 0.5)),
      "-": () => page?.setZoomLevel(Math.max(-5, page.getZoomLevel() - 0.5)),
      "0": () => page?.setZoomLevel(0)
    }[key];
  }
  if (action) { event.preventDefault(); action(); }
}

function askPermission(contents, permission, callback, details) {
  if (permission === "fullscreen") return callback(true);
  const names = { geolocation: "sua localização", notifications: "notificações", "clipboard-read": "ler o que você copiou" };
  let what = names[permission];
  if (permission === "media") {
    const types = details.mediaTypes || [];
    what = [types.includes("audio") && "microfone", types.includes("video") && "câmera"].filter(Boolean).join(" e ");
  }
  const tab = tabs.find(t => t.view.webContents === contents);
  const url = safeUrl(details.requestingUrl);
  if (!what || !tab || !url) return callback(false);
  const site = new URL(url).hostname;
  const key = site + "|" + what;
  if (answers.has(key)) return callback(answers.get(key));
  const id = ++askId;
  pending.set(id, { key, callback });
  setActiveTab(tab.id);
  tellUi("permission", { id, text: "Permitir que " + site + " use " + what + "?" });
}

function registerIpc() {
  app.on("web-contents-created", (_e, contents) => {
    contents.on("before-input-event", shortcut);
    contents.on("found-in-page", (_ev, r) => tellUi("found", r.activeMatchOrdinal + "/" + r.matches));
  });
  session.defaultSession.setPermissionRequestHandler(askPermission);

  handle("chofox:ui", (name, value) => {
    const tab = getTab(activeTabId);
    const page = tab && !tab.internal ? tab.view.webContents : null;
    if (name === "answer") {
      const request = pending.get(value.id);
      if (!request) return;
      pending.delete(value.id);
      answers.set(request.key, value.allow === true);
      request.callback(value.allow === true);
    } else if (name === "find" && page && value.text) {
      page.findInPage(String(value.text), { forward: !value.back, findNext: value.fresh });
    } else if (name === "stop-find" && page) {
      page.stopFindInPage("clearSelection");
      page.focus();
    } else if (name === "show-file" && downloads[value]?.path) {
      require("electron").shell.showItemInFolder(downloads[value].path);
    } else if (name === "list") {
      return downloads;
    }
  });

  handle("chofox:futebol", query => football(query));

  handle("chofox:layout", (sidebar, bar) => {
    SIDEBAR = sidebar ? 52 : 0;
    HEADER_HEIGHT = bar ? 126 : 95;
    if (!sidebar) closePanel();
    updateBounds();
  });

  handle("chofox:panel", name => {
    const urls = { whatsapp: "https://web.whatsapp.com/", telegram: "https://web.telegram.org/" };
    const same = panel && panel.chofoxName === name;
    closePanel();
    if (!same && urls[name]) {
      panel = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: "persist:painel" } });
      panel.chofoxName = name;
      panel.webContents.session.setPermissionRequestHandler((_c, _p, done) => done(false));
      panel.webContents.setWindowOpenHandler(({ url }) => {
        if (safeUrl(url)) createTab({ url });
        return { action: "deny" };
      });
      win.contentView.addChildView(panel);
      const agent = panel.webContents.getUserAgent().replace(/ (Electron|chofox)\/\S+/gi, "");
      panel.webContents.loadURL(urls[name], { userAgent: agent }).catch(() => {});
    }
    updateBounds();
    return panel ? name : "";
  });

  handle("chofox:window", action => {
    if (action === "minimize") win.minimize();
    else if (action === "close") win.close();
    else if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  handle("chofox:get-state", () => {
    return publicState();
  });

  handle("chofox:new-tab", () => {
    const tab = createTab();
    return tab.id;
  });

  handle("chofox:activate-tab", id => {
    return setActiveTab(id);
  });

  handle("chofox:close-tab", id => {
    closeTab(id);
  });

  handle("chofox:navigate", (id, input) => {
    const tab = getTab(id);

    if (!tab) return false;

    navigateTab(tab, input);

    return true;
  });

  handle("chofox:back", id => {
    const tab = getTab(id);

    if (!tab || tab.internal) return;

    try {
      const navigation =
        tab.view.webContents.navigationHistory;

      if (navigation.canGoBack()) {
        navigation.goBack();
      }
    } catch (error) {
      console.error(
        "[Chofox] Erro ao voltar:",
        error
      );
    }
  });

  handle("chofox:forward", id => {
    const tab = getTab(id);

    if (!tab || tab.internal) return;

    try {
      const navigation =
        tab.view.webContents.navigationHistory;

      if (navigation.canGoForward()) {
        navigation.goForward();
      }
    } catch (error) {
      console.error(
        "[Chofox] Erro ao avançar:",
        error
      );
    }
  });

  handle("chofox:reload", id => {
    const tab = getTab(id);

    if (tab && !tab.internal) {
      tab.view.webContents.reload();
    }
  });

  handle("chofox:home", id => {
    const tab = getTab(id);

    if (tab) {
      setTabInternal(tab, "home");
    }
  });

  handle("chofox:search", (query, category, page) => {
    return searchWeb(query, category, page);
  });

  handle("chofox:open-search-result", (id, url) => {
    const tab = getTab(id);
    const valid = safeUrl(url);

    if (!tab || !valid) return false;

    navigateTab(tab, valid);

    return true;
  });

  // ----------------------------------------------------------
  // FAVORITOS
  // ----------------------------------------------------------

  handle("chofox:add-bookmark", id => {
    const tab = getTab(id);

    if (
      !tab ||
      tab.internal ||
      !safeUrl(tab.url)
    ) {
      return false;
    }

    if (!bookmarks.some(item => item.url === tab.url)) {
      bookmarks.unshift({
        id: createId(),
        title: cleanString(tab.title, 100) || tab.url,
        url: tab.url,
        favicon: safeUrl(tab.favicon) || ""
      });

      bookmarks = bookmarks.slice(0, MAX_BOOKMARKS);

      saveData();
    }

    sendState();

    return true;
  });

  handle("chofox:remove-bookmark", id => {
    const safeId = cleanString(id, 100);

    bookmarks = bookmarks.filter(
      item => item.id !== safeId
    );

    saveData();
    sendState();

    return true;
  });

  handle("chofox:open-bookmark", url => {
    const valid = safeUrl(url);

    if (!valid) return false;

    createTab({
      url: valid,
      activate: true
    });

    return true;
  });

  // ----------------------------------------------------------
  // HISTÓRICO
  // ----------------------------------------------------------

  handle("chofox:open-history", url => {
    const valid = safeUrl(url);

    if (!valid) return false;

    createTab({
      url: valid,
      activate: true
    });

    return true;
  });

  handle("chofox:clear-history", () => {
    history = [];

    saveData();
    sendState();

    return true;
  });

  // ----------------------------------------------------------
  // SPEED DIAL
  // ----------------------------------------------------------

  handle("chofox:add-speed-dial", item => {
    if (!isPlainObject(item)) {
      throw new Error("Atalho inválido.");
    }

    if (speedDial.length >= MAX_SPEED_DIAL) {
      throw new Error(
        "O Speed Dial já tem 10 atalhos."
      );
    }

    const url = resolveAddress(
      cleanString(item.url, MAX_URL_LENGTH)
    );

    const title = cleanString(item.title, 50);

    if (!url || !title) {
      throw new Error(
        "Nome ou endereço inválido."
      );
    }

    if (speedDial.some(entry => entry.url === url)) {
      throw new Error(
        "Esse endereço já está no Speed Dial."
      );
    }

    speedDial.push({
      id: createId(),
      title,
      url,
      favicon: ""
    });

    saveData();
    sendState();

    return true;
  });

  handle("chofox:remove-speed-dial", id => {
    const safeId = cleanString(id, 100);

    speedDial = speedDial.filter(
      item => item.id !== safeId
    );

    saveData();
    sendState();

    return true;
  });

  handle("chofox:open-speed-dial", url => {
    const valid = safeUrl(url);

    if (!valid) return false;

    const tab = getTab(activeTabId);

    if (!tab) return false;

    navigateTab(tab, valid);

    return true;
  });
}

// ============================================================
// SESSÃO E DOWNLOADS
// ============================================================

function sanitizeFilename(filename) {
  const name = path.basename(
    String(filename || "download")
  );

  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 180);

  return cleaned || "download";
}

function configureSession() {
  const ses = session.defaultSession;

  ses.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      const allowed = [
        "fullscreen"
      ];

      callback(allowed.includes(permission));
    }
  );

  ses.on("will-download", (_event, item) => {
    trackDownload(item);
    item.setSaveDialogOptions({
      title: "Salvar arquivo",
      defaultPath: path.join(app.getPath("downloads"), sanitizeFilename(item.getFilename()))
    });
  });
}

// ============================================================
// JANELA PRINCIPAL
// ============================================================

function createWindow() {
  win = new BrowserWindow({
    width: 1380,
    height: 860,
    frame: false,

    minWidth: 850,
    minHeight: 560,

    backgroundColor: "#101116",

    title: "Chofox",

    autoHideMenuBar: true,

    webPreferences: {
      preload: path.join(__dirname, "preload.js"),

      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  win.loadFile(
    path.join(__dirname, "index.html")
  ).catch(error => {
    console.error(
      "[Chofox] Erro ao abrir a interface:",
      error
    );
  });

  win.on("resize", updateBounds);

  win.on("closed", () => {
    win = null;
    panel = null;
  });

  win.webContents.on("did-finish-load", () => {
    updateBounds();
    sendState();

    const active = getTab(activeTabId);

    if (active?.internal) {
      win.webContents.send("chofox:internal-page", {
        type: active.internal,
        query: active.query,
        category: active.category
      });
    }
  });
}

// ============================================================
// INICIALIZAÇÃO
// ============================================================

app.whenReady().then(async () => {
  try {
    await loadData();

    configureSession();

    registerIpc();

    createWindow();

    restoreSession();
    win.on("close", saveSession);

    sendState();

    await initializeAdGuard();

    sendState();
  } catch (error) {
    console.error(
      "[Chofox] Erro durante a inicialização:",
      error
    );
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
    createTab();
    sendState();

    // O mecanismo permanece instalado na sessão.
    // Se a inicialização anterior falhou, tenta novamente.
    if (!adguardReady) {
      initializeAdGuard().catch(error => {
        console.error(
          "[Chofox] Falha ao reativar AdGuard:",
          error
        );
      });
    }
  }
});

// ============================================================
// ENCERRAMENTO SEGURO
// ============================================================

app.on("before-quit", event => {
  if (finalQuit) return;

  event.preventDefault();

  saveData().finally(() => {
    finalQuit = true;
    app.quit();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
