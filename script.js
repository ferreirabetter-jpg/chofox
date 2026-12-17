
"use strict";

const $ = selector => document.querySelector(selector);

const elements = {
  tabs: $("#tabs"),
  address: $("#addressInput"),
  addressForm: $("#addressForm"),
  back: $("#backButton"),
  forward: $("#forwardButton"),
  reload: $("#reloadButton"),
  home: $("#homeButton"),
  newTab: $("#newTab"),
  bookmark: $("#bookmarkButton"),
  history: $("#historyButton"),
  bookmarks: $("#bookmarksButton"),
  bookmarkShortcuts: $("#bookmarkShortcuts"),

  homePage: $("#homePage"),
  searchPage: $("#searchPage"),
  libraryPage: $("#libraryPage"),
  errorPage: $("#errorPage"),

  homeSearchForm: $("#homeSearchForm"),
  homeSearchInput: $("#homeSearchInput"),
  speedDialGrid: $("#speedDialGrid"),
  speedDialLimit: $("#speedDialLimit"),
  addSpeedDial: $("#addSpeedDial"),

  resultsSearchForm: $("#resultsSearchForm"),
  resultsSearchInput: $("#resultsSearchInput"),
  searchCategories: $("#searchCategories"),
  searchStatus: $("#searchStatus"),
  searchResults: $("#searchResults"),

  quickAnswer: $("#quickAnswer"),
  quickAnswerContent: $("#quickAnswerContent"),
  quickAnswerSources: $("#quickAnswerSources"),

  discussionResults: $("#discussionResults"),
  discussionItems: $("#discussionItems"),

  searchSidePanel: $("#searchSidePanel"),
  sportsPanel: $("#sportsPanel"),
  sportsTitle: $("#sportsTitle"),
  sportsTeamInfo: $("#sportsTeamInfo"),
  sportsUpcoming: $("#sportsUpcoming"),
  sportsRecent: $("#sportsRecent"),
  sportsStandings: $("#sportsStandings"),
  sportsSource: $("#sportsSource"),
  sportsUpcomingCount: $("#sportsUpcomingCount"),
  closeSportsPanel: $("#closeSportsPanel"),

  knowledgePanel: $("#knowledgePanel"),
  knowledgeContent: $("#knowledgeContent"),

  themeToggle: $("#themeToggle"),
  searchSettingsButton: $("#searchSettingsButton"),
  searchSettingsOverlay: $("#searchSettingsOverlay"),
  closeSearchSettings: $("#closeSearchSettings"),
  searchThemeSelect: $("#searchThemeSelect"),
  quickAnswersToggle: $("#quickAnswersToggle"),
  discussionsToggle: $("#discussionsToggle"),
  safeSearchToggle: $("#safeSearchToggle"),
  saveSearchSettings: $("#saveSearchSettings"),

  clearSearchInput: $("#clearSearchInput"),

  libraryTitle: $("#libraryTitle"),
  libraryDescription: $("#libraryDescription"),
  libraryItems: $("#libraryItems"),
  clearHistory: $("#clearHistory"),

  modalOverlay: $("#modalOverlay"),
  speedDialForm: $("#speedDialForm"),
  shortcutTitle: $("#shortcutTitle"),
  shortcutUrl: $("#shortcutUrl"),
  modalError: $("#modalError"),
  closeModal: $("#closeModal"),
  cancelModal: $("#cancelModal"),

  errorMessage: $("#errorMessage"),
  errorRetry: $("#errorRetry"),
  toast: $("#toast")
};

const DEFAULT_SETTINGS = {
  theme: "system",
  quickAnswers: true,
  discussions: true,
  safeSearch: true
};

let settings = { ...DEFAULT_SETTINGS };

let state = {
  tabs: [],
  activeTabId: null,
  history: [],
  bookmarks: [],
  speedDial: [],
  canGoBack: false,
  canGoForward: false
};

let currentPage = "home";
let currentSearch = "";
let currentCategory = "general";
let lastFailedUrl = "";
let toastTimeout = null;
let searchRequestId = 0;

/* ANIMAÇÕES DAS ABAS */

const tabElements = new Map();
const closingTabs = new Set();
const tabCloseAnimations = new Map();

let hasRenderedTabs = false;

const TAB_ANIMATION_DURATION = 190;

const reducedMotion = window.matchMedia?.(
  "(prefers-reduced-motion: reduce)"
);

function animateTabOpen(element) {
  if (!hasRenderedTabs || reducedMotion?.matches) return;
  if (typeof element.animate !== "function") return;

  element.animate(
    [
      {
        opacity: 0,
        transform: "translateY(7px) scale(0.96)",
        filter: "blur(2px)"
      },
      {
        opacity: 1,
        transform: "translateY(0) scale(1)",
        filter: "blur(0)"
      }
    ],
    {
      duration: TAB_ANIMATION_DURATION,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)"
    }
  );
}

function animateTabClose(id, element) {
  if (closingTabs.has(id)) return;

  closingTabs.add(id);
  element.style.pointerEvents = "none";

  if (reducedMotion?.matches || typeof element.animate !== "function") {
    element.remove();
    tabElements.delete(id);
    closingTabs.delete(id);
    tabCloseAnimations.delete(id);
    return;
  }

  const animation = element.animate(
    [
      {
        opacity: 1,
        transform: "translateY(0) scale(1)",
        filter: "blur(0)",
        width: "205px",
        flexBasis: "205px",
        minWidth: "90px",
        maxWidth: "230px",
        marginRight: "0px",
        paddingLeft: "9px",
        paddingRight: "9px"
      },
      {
        opacity: 0,
        transform: "translateY(4px) scale(0.94)",
        filter: "blur(2px)",
        width: "0px",
        flexBasis: "0px",
        minWidth: "0px",
        maxWidth: "0px",
        marginRight: "-4px",
        paddingLeft: "0px",
        paddingRight: "0px"
      }
    ],
    {
      duration: TAB_ANIMATION_DURATION,
      easing: "cubic-bezier(0.4, 0, 1, 1)",
      fill: "forwards"
    }
  );

  tabCloseAnimations.set(id, animation);

  animation.finished
    .catch(() => {})
    .finally(() => {
      const currentAnimation = tabCloseAnimations.get(id);

      if (currentAnimation !== animation) return;

      tabCloseAnimations.delete(id);

      if (!state.tabs.some(tab => tab.id === id)) {
        element.remove();
        tabElements.delete(id);
      }

      closingTabs.delete(id);
    });
}

const CATEGORY_LABELS = {
  general: "Tudo",
  images: "Imagens",
  videos: "Vídeos",
  news: "Notícias",
  sports: "Esportes",
  discussions: "Discussões"
};

function createElement(tag, className, text) {
  const node = document.createElement(tag);

  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);

  return node;
}

function safeUrl(value) {
  try {
    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) return "";

    return url.href;
  } catch {
    return "";
  }
}

function faviconFor(value) {
  const url = safeUrl(value);
  if (!url) return "";

  try {
    const domain = new URL(url).hostname;

    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
  } catch {
    return "";
  }
}

function getSiteName(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value || "";
  }
}

function showToast(message) {
  if (!elements.toast) return;

  elements.toast.textContent = message;
  elements.toast.classList.add("visible");

  clearTimeout(toastTimeout);

  toastTimeout = setTimeout(() => {
    elements.toast.classList.remove("visible");
  }, 2600);
}

function getActiveTab() {
  return state.tabs.find(tab => tab.id === state.activeTabId);
}

function showPage(name) {
  currentPage = name;

  elements.homePage?.classList.toggle("hidden", name !== "home");
  elements.searchPage?.classList.toggle("hidden", name !== "search");
  elements.libraryPage?.classList.toggle("hidden", name !== "library");
  elements.errorPage?.classList.toggle("hidden", name !== "error");

  if (name === "home" && elements.address) {
    elements.address.value = "";
  }
}

function updateNavigation() {
  const tab = getActiveTab();

  if (elements.back) {
    elements.back.disabled = !state.canGoBack;
  }

  if (elements.forward) {
    elements.forward.disabled = !state.canGoForward;
  }

  elements.bookmark?.classList.toggle(
    "saved",
    Boolean(
      tab &&
      state.bookmarks.some(item => item.url === tab.url)
    )
  );

  if (!tab || !elements.address) return;

  if (!tab.internal) {
    elements.address.value = tab.url || "";
  } else if (tab.internal === "home") {
    elements.address.value = "";
  }
}

/* ABAS */

function renderTabs() {
  if (!elements.tabs) return;

  const currentIds = new Set(
    state.tabs.map(tab => tab.id)
  );

  // Inicia o fechamento animado das abas removidas.
  for (const [id, element] of tabElements) {
    if (!currentIds.has(id) && !closingTabs.has(id)) {
      animateTabClose(id, element);
    }
  }

  for (const tab of state.tabs) {
    let button = tabElements.get(tab.id);

    const isNew = !button;

    // Cancela um fechamento caso a aba volte ao estado.
    if (button && closingTabs.has(tab.id)) {
      const animation = tabCloseAnimations.get(tab.id);

      if (animation) {
        animation.cancel();
      }

      tabCloseAnimations.delete(tab.id);
      closingTabs.delete(tab.id);

      button.style.pointerEvents = "";
      button.style.opacity = "";
      button.style.transform = "";
      button.style.filter = "";
      button.style.width = "";
      button.style.flexBasis = "";
      button.style.minWidth = "";
      button.style.maxWidth = "";
      button.style.marginRight = "";
      button.style.paddingLeft = "";
      button.style.paddingRight = "";
    }

    if (isNew) {
      button = createElement("button", "tab");
      button.type = "button";

      const favicon = createElement("img", "tab-favicon");
      favicon.alt = "";

      const title = createElement("span", "tab-title");

      const close = createElement("span", "tab-close", "×");
      close.title = "Fechar aba";
      close.setAttribute("role", "button");
      close.setAttribute("aria-label", "Fechar aba");
      close.tabIndex = 0;

      button.append(favicon, title, close);

      button.addEventListener("click", event => {
        const closeButton = event.target.closest(".tab-close");
        const currentId = button.dataset.tabId;

        if (closeButton) {
          event.stopPropagation();
          window.chofox.closeTab(currentId);
          return;
        }

        window.chofox.activateTab(currentId);
      });

      close.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          window.chofox.closeTab(button.dataset.tabId);
        }
      });

      tabElements.set(tab.id, button);
      elements.tabs.append(button);

      animateTabOpen(button);
    }

    button.dataset.tabId = String(tab.id);

    button.classList.toggle(
      "active",
      tab.id === state.activeTabId
    );

    button.title = tab.title || "Nova aba";

    const favicon = button.querySelector(".tab-favicon");
    const title = button.querySelector(".tab-title");
    const close = button.querySelector(".tab-close");

    const faviconUrl = tab.favicon || faviconFor(tab.url);

    if (faviconUrl && favicon.src !== faviconUrl) {
      favicon.src = faviconUrl;
    } else if (!faviconUrl) {
      favicon.removeAttribute("src");
    }

    favicon.style.display = "";

    favicon.onerror = () => {
      favicon.removeAttribute("src");
      favicon.style.display = "none";
    };

    title.textContent = tab.title || "Nova aba";

    close.setAttribute(
      "aria-label",
      `Fechar aba ${tab.title || ""}`
    );

    let loading = button.querySelector(".tab-loading");

    if (tab.loading && !loading) {
      loading = createElement("span", "tab-loading");
      button.insertBefore(loading, close);
    } else if (!tab.loading && loading) {
      loading.remove();
    }
  }

  hasRenderedTabs = true;
}

function renderBookmarkShortcuts() {
  if (!elements.bookmarkShortcuts) return;

  elements.bookmarkShortcuts.replaceChildren();

  for (const item of state.bookmarks.slice(0, 8)) {
    const button = createElement("button", "bookmark-shortcut");

    button.type = "button";
    button.title = item.url;

    const icon = createElement("img");
    icon.alt = "";
    icon.src = item.favicon || faviconFor(item.url);
    icon.onerror = () => icon.remove();

    const label = createElement(
      "span",
      "",
      item.title || getSiteName(item.url)
    );

    button.append(icon, label);

    button.addEventListener("click", () => {
      window.chofox.openBookmark(item.url);
    });

    elements.bookmarkShortcuts.append(button);
  }
}

function renderSpeedDial() {
  if (!elements.speedDialGrid) return;

  elements.speedDialGrid.replaceChildren();

  for (const item of state.speedDial) {
    const card = createElement("div", "speed-dial-item");
    card.title = item.url;

    const iconBox = createElement("div", "speed-dial-icon");
    const icon = createElement("img");

    icon.alt = "";
    icon.src = item.favicon || faviconFor(item.url);

    icon.onerror = () => {
      icon.remove();

      const fallback = createElement(
        "span",
        "fallback-letter",
        (item.title || "?").charAt(0).toUpperCase()
      );

      iconBox.append(fallback);
    };

    iconBox.append(icon);

    const name = createElement(
      "span",
      "speed-dial-name",
      item.title
    );

    const remove = createElement("button", "speed-dial-remove", "×");

    remove.type = "button";
    remove.title = "Remover atalho";
    remove.setAttribute("aria-label", `Remover ${item.title}`);

    remove.addEventListener("click", async event => {
      event.stopPropagation();

      try {
        await window.chofox.removeSpeedDial(item.id);
        showToast("Atalho removido.");
      } catch (error) {
        showToast(error.message || "Não foi possível remover.");
      }
    });

    card.append(iconBox, name, remove);

    card.addEventListener("click", () => {
      window.chofox.openSpeedDial(item.url);
    });

    elements.speedDialGrid.append(card);
  }

  const remaining = 10 - state.speedDial.length;

  if (elements.speedDialLimit) {
    elements.speedDialLimit.textContent =
      remaining > 0
        ? `${remaining} espaço(s) disponível(is)`
        : "Limite de 10 atalhos atingido";
  }

  if (elements.addSpeedDial) {
    elements.addSpeedDial.disabled = remaining <= 0;
  }
}

function renderLibrary(type) {
  showPage("library");

  if (!elements.libraryItems) return;

  elements.libraryItems.replaceChildren();

  const isHistory = type === "history";
  const items = isHistory ? state.history : state.bookmarks;

  if (elements.libraryTitle) {
    elements.libraryTitle.textContent = isHistory
      ? "Histórico"
      : "Favoritos";
  }

  if (elements.libraryDescription) {
    elements.libraryDescription.textContent = isHistory
      ? "Páginas que você visitou recentemente."
      : "Seus sites salvos.";
  }

  elements.clearHistory?.classList.toggle("hidden", !isHistory);

  if (!items.length) {
    elements.libraryItems.append(
      createElement(
        "div",
        "empty-state",
        isHistory
          ? "Seu histórico está vazio."
          : "Você ainda não salvou nenhum favorito."
      )
    );

    return;
  }

  for (const item of items) {
    const row = createElement("div", "library-item");
    const icon = createElement("img");

    icon.alt = "";
    icon.src = item.favicon || faviconFor(item.url);
    icon.onerror = () => icon.remove();

    const text = createElement("div", "library-item-text");

    const title = createElement(
      "div",
      "library-item-title",
      item.title || item.url
    );

    const url = createElement(
      "div",
      "library-item-url",
      item.url
    );

    text.append(title, url);
    row.append(icon, text);

    if (isHistory && item.date) {
      const date = new Date(item.date);

      row.append(
        createElement(
          "span",
          "library-item-date",
          date.toLocaleString("pt-BR", {
            dateStyle: "short",
            timeStyle: "short"
          })
        )
      );
    }

    row.addEventListener("click", () => {
      if (isHistory) {
        window.chofox.openHistory(item.url);
      } else {
        window.chofox.openBookmark(item.url);
      }
    });

    elements.libraryItems.append(row);
  }
}

function updateState(newState) {
  if (!newState) return;

  state = {
    ...state,
    ...newState
  };

  renderTabs();
  renderBookmarkShortcuts();
  renderSpeedDial();
  updateNavigation();

  if (currentPage === "library") {
    const isHistory =
      elements.libraryTitle?.textContent === "Histórico";

    renderLibrary(isHistory ? "history" : "bookmarks");
  }
}

/* RESULTADOS DA PESQUISA */

function renderSearchResults(data) {
  if (!elements.searchResults) return;

  elements.searchResults.replaceChildren();

  const results = Array.isArray(data?.results)
    ? data.results
    : [];

  elements.searchResults.classList.toggle("grid", currentCategory === "images");

  if (!results.length) {
    elements.searchResults.append(
      createElement(
        "div",
        "empty-state",
        "Nenhum resultado encontrado para essa pesquisa."
      )
    );

    return;
  }

  for (const result of results) {
    const url = safeUrl(result.url);
    if (!url) continue;

    const article = createElement("article", "search-result");

    const site = createElement("div", "result-site");
    const icon = createElement("img");

    icon.alt = "";
    icon.src = faviconFor(url);
    icon.onerror = () => icon.remove();

    const siteName = createElement(
      "span",
      "",
      getSiteName(url)
    );

    site.append(icon, siteName);

    const link = createElement(
      "a",
      "result-title",
      result.title || getSiteName(url)
    );

    link.href = "#";

    link.addEventListener("click", event => {
      event.preventDefault();

      window.chofox.openSearchResult(
        state.activeTabId,
        url
      );
    });

    const description = createElement(
      "p",
      "result-description",
      result.content || "Sem descrição disponível."
    );

    article.append(site, link, description);

    if (
      (currentCategory === "images" || currentCategory === "videos") &&
      (result.img_src || result.thumbnail)
    ) {
      const imageUrl = safeUrl(
        result.img_src || result.thumbnail
      );

      if (imageUrl) {
        const image = createElement("img", "result-image");

        image.alt = result.title || "Imagem do resultado";
        image.loading = "lazy";
        image.src = imageUrl;
        image.onerror = () => image.remove();

        article.append(image);
      }
    }

    elements.searchResults.append(article);
  }
}

function updateCategoryButtons(category) {
  if (!elements.searchCategories) return;

  for (const button of elements.searchCategories.querySelectorAll("[data-category]")) {
    button.classList.toggle(
      "active",
      button.dataset.category === category
    );
  }
}

function hideContextPanels() {
  elements.quickAnswer?.classList.add("hidden");
  elements.searchSidePanel?.classList.add("hidden");
  elements.sportsPanel?.classList.add("hidden");
  elements.knowledgePanel?.classList.add("hidden");
  elements.discussionResults?.classList.add("hidden");
}

function isLikelySportsSearch(query) {
  const text = query.toLocaleLowerCase("pt-BR");

  const terms = [
    "tabela ",
    "classificação ",
    "próximos jogos",
    "proximos jogos",
    "jogos hoje",
    "jogos amanhã",
    "jogos amanha",
    "resultados de ",
    "nba ",
    "nfl ",
    "vôlei",
    "volei",
    "futsal",
    "futebol",
    "futevôlei",
    "futevolei",
    "basquete",
    "tenis",
    "tênis"
  ];

  return terms.some(term => text.includes(term));
}

function renderSportsNotice(query) {
  if (!elements.quickAnswer || !settings.quickAnswers) return;

  elements.quickAnswer.classList.remove("hidden");

  elements.quickAnswerContent.replaceChildren();

  const title = createElement(
    "h2",
    "quick-answer-title",
    "Pesquisa esportiva"
  );

  const description = createElement(
    "p",
    "quick-answer-description",
    `Você pesquisou por "${query}". O Chofox ainda precisa de uma fonte de dados esportivos conectada para apresentar calendário, resultados e classificações verificadas.`
  );

  const note = createElement(
    "p",
    "quick-answer-note",
    "Os resultados da web abaixo podem ajudar enquanto os dados esportivos estruturados não estão integrados."
  );

  elements.quickAnswerContent.append(title, description, note);
  elements.quickAnswerSources?.replaceChildren();
}

function renderDiscussionNotice() {
  if (!elements.discussionResults || !settings.discussions) return;

  elements.discussionResults.classList.remove("hidden");
  elements.discussionItems?.replaceChildren();

  elements.discussionItems?.append(
    createElement(
      "p",
      "discussion-notice",
      "A busca por discussões está usando os resultados gerais da web. Uma fonte específica de fóruns poderá ser integrada posteriormente."
    )
  );
}

async function runSearch(query, category = "general", page = 1) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return;

  const requestId = ++searchRequestId;

  currentSearch = cleanQuery;
  currentCategory = category;

  showPage("search");
  hideContextPanels();

  if (elements.resultsSearchInput) {
    elements.resultsSearchInput.value = cleanQuery;
  }

  if (elements.searchStatus) {
    elements.searchStatus.textContent = "Pesquisando...";
  }

  elements.searchResults?.replaceChildren();

  updateCategoryButtons(category);

  if (category === "sports" || isLikelySportsSearch(cleanQuery)) {
  }

  if (category === "discussions") {
    renderDiscussionNotice();
  }

  /*
   * O backend aceita general, images, videos e news.
   * Sports e discussions usam general até existir integração própria.
   */
  const backendCategory = [
    "general",
    "images",
    "videos",
    "news",
    "sports"
  ].includes(category)
    ? category
    : "general";

  try {
    const data = await window.chofox.search(
      cleanQuery,
      backendCategory,
      page
    );

    if (requestId !== searchRequestId) return;

    const results = Array.isArray(data?.results)
      ? data.results
      : [];

    if (elements.searchStatus) {
      elements.searchStatus.textContent =
        `${results.length} resultado(s) encontrados.`;
    }

    renderSearchResults({
      ...data,
      results
    });
  } catch (error) {
    if (requestId !== searchRequestId) return;

    if (elements.searchStatus) {
      elements.searchStatus.textContent =
        "Não foi possível concluir a pesquisa.";
    }

    elements.searchResults?.append(
      createElement(
        "div",
        "empty-state",
        error.message || "O serviço de pesquisa está indisponível."
      )
    );
  }
}

function showInternalPage(page) {
  if (!page) return;

  if (page.type === "home") {
    showPage("home");
    return;
  }

  if (page.type === "search") {
    runSearch(
      page.query,
      page.category || "general"
    );
  }
}

/* MODAL DE ATALHOS */

function openModal() {
  if (!elements.modalOverlay) return;

  if (elements.modalError) {
    elements.modalError.textContent = "";
  }

  if (elements.shortcutTitle) {
    elements.shortcutTitle.value = "";
  }

  if (elements.shortcutUrl) {
    elements.shortcutUrl.value = "";
  }

  elements.modalOverlay.classList.remove("hidden");
  elements.shortcutTitle?.focus();
}

function closeModal() {
  elements.modalOverlay?.classList.add("hidden");
}

/* CONFIGURAÇÕES */

function loadSettings() {
  try {
    const stored = localStorage.getItem("chofox-search-settings");

    if (stored) {
      const parsed = JSON.parse(stored);

      settings = {
        ...DEFAULT_SETTINGS,
        ...parsed
      };

      if (!["system", "dark", "light"].includes(settings.theme)) {
        settings.theme = "system";
      }

      settings.quickAnswers = Boolean(settings.quickAnswers);
      settings.discussions = Boolean(settings.discussions);
      settings.safeSearch = Boolean(settings.safeSearch);
    }
  } catch (error) {
    console.warn("Não foi possível carregar preferências:", error);
  }

  applyTheme(settings.theme);

  if (elements.searchThemeSelect) {
    elements.searchThemeSelect.value = settings.theme;
  }

  if (elements.quickAnswersToggle) {
    elements.quickAnswersToggle.checked = settings.quickAnswers;
  }

  if (elements.discussionsToggle) {
    elements.discussionsToggle.checked = settings.discussions;
  }

  if (elements.safeSearchToggle) {
    elements.safeSearchToggle.checked = settings.safeSearch;
  }
}

function applyTheme(theme) {
  const root = document.documentElement;

  const systemDark = window.matchMedia?.(
    "(prefers-color-scheme: dark)"
  ).matches;

  const actualTheme = theme === "system"
    ? (systemDark ? "dark" : "light")
    : theme;

  root.dataset.theme = actualTheme;
  root.style.colorScheme = actualTheme;

  const metaTheme = document.querySelector('meta[name="theme-color"]');

  if (metaTheme) {
    metaTheme.content = actualTheme === "dark"
      ? "#11131a"
      : "#f5f6f8";
  }
}

function saveSettings() {
  if (
    !elements.searchThemeSelect ||
    !elements.quickAnswersToggle ||
    !elements.discussionsToggle ||
    !elements.safeSearchToggle
  ) {
    return;
  }

  settings = {
    theme: elements.searchThemeSelect.value,
    quickAnswers: elements.quickAnswersToggle.checked,
    discussions: elements.discussionsToggle.checked,
    safeSearch: elements.safeSearchToggle.checked
  };

  try {
    localStorage.setItem(
      "chofox-search-settings",
      JSON.stringify(settings)
    );
  } catch (error) {
    console.warn("Não foi possível salvar preferências:", error);
  }

  applyTheme(settings.theme);
  elements.searchSettingsOverlay?.classList.add("hidden");

  showToast("Preferências salvas.");

  if (currentPage === "search" && currentSearch) {
    runSearch(currentSearch, currentCategory);
  }
}

function openSearchSettings() {
  elements.searchSettingsOverlay?.classList.remove("hidden");
}

function closeSearchSettings() {
  elements.searchSettingsOverlay?.classList.add("hidden");
}

function searchSuggestion(query) {
  if (!query) return;
  runSearch(query, "general");
}

/* EVENTOS */

elements.newTab?.addEventListener("click", () => {
  window.chofox.newTab();
});

elements.addressForm?.addEventListener("submit", event => {
  event.preventDefault();

  const input = elements.address?.value.trim();
  if (!input) return;

  window.chofox.navigate(state.activeTabId, input);
  elements.address.blur();
});

elements.back?.addEventListener("click", () => {
  window.chofox.back(state.activeTabId);
});

elements.forward?.addEventListener("click", () => {
  window.chofox.forward(state.activeTabId);
});

elements.reload?.addEventListener("click", () => {
  window.chofox.reload(state.activeTabId);
});

elements.home?.addEventListener("click", () => {
  window.chofox.home(state.activeTabId);
});

elements.bookmark?.addEventListener("click", async () => {
  try {
    const result = await window.chofox.addBookmark(state.activeTabId);

    showToast(
      result
        ? "Página adicionada aos favoritos."
        : "Não foi possível salvar esta página."
    );
  } catch (error) {
    showToast(error.message || "Erro ao salvar favorito.");
  }
});

elements.history?.addEventListener("click", () => {
  renderLibrary("history");
});

elements.bookmarks?.addEventListener("click", () => {
  renderLibrary("bookmarks");
});

elements.homeSearchForm?.addEventListener("submit", event => {
  event.preventDefault();

  runSearch(
    elements.homeSearchInput?.value,
    "general"
  );
});

elements.resultsSearchForm?.addEventListener("submit", event => {
  event.preventDefault();

  runSearch(
    elements.resultsSearchInput?.value,
    currentCategory
  );
});

elements.searchCategories?.addEventListener("click", event => {
  const button = event.target.closest("[data-category]");
  if (!button) return;

  runSearch(currentSearch, button.dataset.category);
});

document.querySelectorAll("[data-search-suggestion]").forEach(button => {
  button.addEventListener("click", () => {
    searchSuggestion(button.dataset.searchSuggestion);
  });
});

elements.addSpeedDial?.addEventListener("click", openModal);

elements.speedDialForm?.addEventListener("submit", async event => {
  event.preventDefault();

  const title = elements.shortcutTitle?.value.trim();
  const url = elements.shortcutUrl?.value.trim();

  try {
    await window.chofox.addSpeedDial({ title, url });

    closeModal();
    showToast("Atalho adicionado.");
  } catch (error) {
    if (elements.modalError) {
      elements.modalError.textContent =
        error.message || "Não foi possível adicionar o atalho.";
    }
  }
});

elements.closeModal?.addEventListener("click", closeModal);
elements.cancelModal?.addEventListener("click", closeModal);

elements.modalOverlay?.addEventListener("click", event => {
  if (event.target === elements.modalOverlay) {
    closeModal();
  }
});

elements.clearHistory?.addEventListener("click", async () => {
  const confirmed = window.confirm(
    "Deseja apagar todo o histórico?"
  );

  if (!confirmed) return;

  try {
    await window.chofox.clearHistory();
    showToast("Histórico apagado.");
  } catch (error) {
    showToast(error.message || "Não foi possível apagar o histórico.");
  }
});

elements.errorRetry?.addEventListener("click", () => {
  if (lastFailedUrl) {
    window.chofox.navigate(
      state.activeTabId,
      lastFailedUrl
    );
  }
});

elements.themeToggle?.addEventListener("click", () => {
  const current = document.documentElement.dataset.theme;
  const next = current === "dark" ? "light" : "dark";

  settings.theme = next;
  applyTheme(next);

  if (elements.searchThemeSelect) {
    elements.searchThemeSelect.value = next;
  }

  try {
    localStorage.setItem(
      "chofox-search-settings",
      JSON.stringify(settings)
    );
  } catch (error) {
    console.warn("Não foi possível salvar o tema:", error);
  }
});

elements.searchSettingsButton?.addEventListener(
  "click",
  openSearchSettings
);

elements.closeSearchSettings?.addEventListener(
  "click",
  closeSearchSettings
);

elements.saveSearchSettings?.addEventListener(
  "click",
  saveSettings
);

elements.searchSettingsOverlay?.addEventListener("click", event => {
  if (event.target === elements.searchSettingsOverlay) {
    closeSearchSettings();
  }
});

elements.clearSearchInput?.addEventListener("click", () => {
  if (!elements.resultsSearchInput) return;

  elements.resultsSearchInput.value = "";
  elements.resultsSearchInput.focus();
});

elements.closeSportsPanel?.addEventListener("click", () => {
  elements.sportsPanel?.classList.add("hidden");
  elements.searchSidePanel?.classList.add("hidden");
});

/* ATALHOS DE TECLADO */

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeModal();
    closeSearchSettings();
  }

  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === "l"
  ) {
    event.preventDefault();
    elements.address?.focus();
    elements.address?.select();
  }

  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === "t"
  ) {
    event.preventDefault();
    window.chofox.newTab();
  }

  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === "w"
  ) {
    event.preventDefault();

    if (state.activeTabId !== null) {
      window.chofox.closeTab(state.activeTabId);
    }
  }

  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === "k"
  ) {
    event.preventDefault();

    if (currentPage === "search") {
      elements.resultsSearchInput?.focus();
      elements.resultsSearchInput?.select();
    } else {
      elements.homeSearchInput?.focus();
    }
  }
});

/* SINCRONIZAÇÃO COM O TEMA DO SISTEMA */

reducedMotion?.addEventListener?.("change", () => {
  // A preferência é consultada novamente em cada animação.
});

window.matchMedia?.("(prefers-color-scheme: dark)")
  .addEventListener("change", () => {
    if (settings.theme === "system") {
      applyTheme("system");
    }
  });

/* INICIALIZAÇÃO */

loadSettings();

window.chofox.onState(updateState);
window.chofox.onInternalPage(showInternalPage);

window.chofox.onNavigationError(error => {
  lastFailedUrl = error.url || "";

  if (elements.errorMessage) {
    elements.errorMessage.textContent =
      error.message || "Verifique sua conexão e tente novamente.";
  }

  showPage("error");
});

window.chofox.getState()
  .then(updateState)
  .catch(error => {
    console.error("Falha ao iniciar Chofox:", error);
    showToast("Não foi possível carregar os dados do navegador.");
  });
