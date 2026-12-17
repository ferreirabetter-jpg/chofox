// Uso: coloque na pasta do Chofox e rode: node mais.js
const fs = require("fs");
const out = {};
const read = f => out[f] ?? (out[f] = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n"));
function swap(file, find, put) {
  if (!read(file).includes(find)) throw new Error(file + ": não achei o trecho: " + find);
  out[file] = out[file].replace(find, () => put);
}
if (read("main.js").includes("chofox:ui")) {
  console.log("Essas funções já foram instaladas.");
  process.exit();
}

swap("main.js", "function registerIpc() {", String.raw`const closedTabs = [];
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
`);
swap("main.js", "const [tab] = tabs.splice(index, 1);", "const [tab] = tabs.splice(index, 1);\n  if (!tab.internal && safeUrl(tab.url)) closedTabs.push(tab.url);");
swap("main.js", "    createWindow();\n\n    createTab();", "    createWindow();\n\n    restoreSession();\n    win.on(\"close\", saveSession);");
swap("main.js", 'ses.on("will-download", (_event, item) => {', 'ses.on("will-download", (_event, item) => {\n    trackDownload(item);');
swap("preload.js", "  onState(callback) {", String.raw`  ui: (name, value) => invoke("chofox:ui", name, value),
  onUi: callback => ipcRenderer.on("chofox:ui", (_event, message) => callback(message)),

  onState(callback) {`);
swap("index.html", '<script src="extras.js"></script>', '<script src="extras.js"></script>\n  <script src="mais.js-ui.js"></script>');
out["index.html"] = out["index.html"].replace("mais.js-ui.js", "mais-ui.js");

out["mais-ui.js"] = String.raw`"use strict";
(() => {
  const make = (tag, cls, text) => createElement(tag, cls, text);
  const button = (text, cls, action) => {
    const b = make("button", cls, text);
    b.addEventListener("click", action);
    return b;
  };

  /* Pergunta de permissão: fica sobre a barra de endereço */
  const ask = make("div", "top-bar hidden");
  const question = make("strong");
  const queue = [];
  function nextQuestion() {
    ask.classList.toggle("hidden", !queue.length);
    if (queue.length) question.textContent = queue[0].text;
  }
  const reply = allow => {
    window.chofox.ui("answer", { id: queue.shift().id, allow });
    nextQuestion();
  };
  ask.append(question, button("Sim", "yes", () => reply(true)), button("Não", "subtle-button", () => reply(false)));

  /* Busca na página */
  const find = make("div", "top-bar hidden");
  const input = make("input");
  input.placeholder = "Procurar na página";
  const count = make("span");
  let last = "";
  const search = back => {
    window.chofox.ui("find", { text: input.value, back, fresh: input.value !== last });
    last = input.value;
  };
  const closeFind = () => {
    find.classList.add("hidden");
    last = "";
    window.chofox.ui("stop-find");
  };
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") search(e.shiftKey);
    if (e.key === "Escape") closeFind();
  });
  find.append(input, count, button("Anterior", "subtle-button", () => search(true)), button("Próximo", "subtle-button", () => search(false)), button("Fechar", "subtle-button", closeFind));
  document.body.append(find, ask);

  /* Downloads */
  function render(list) {
    elements.libraryItems.replaceChildren();
    if (!list.length) elements.libraryItems.append(make("div", "empty-state", "Nenhum download nesta sessão."));
    for (const item of [...list].reverse()) {
      const row = make("div", "library-item");
      const info = make("div", "library-item-text");
      info.append(make("div", "library-item-title", item.name),
        make("div", "library-item-url", item.state + (item.state === "baixando" ? " " + item.percent + "%" : "")));
      row.append(info);
      if (item.state === "concluído") row.append(button("Mostrar na pasta", "subtle-button", () => window.chofox.ui("show-file", item.id)));
      elements.libraryItems.append(row);
    }
  }
  async function openDownloads() {
    if (!getActiveTab()?.internal) await window.chofox.newTab();
    showPage("library");
    currentPage = "downloads";
    elements.libraryTitle.textContent = "Downloads";
    elements.libraryDescription.textContent = "Arquivos baixados desde que o Chofox abriu.";
    elements.clearHistory.classList.add("hidden");
    render(await window.chofox.ui("list"));
  }
  const side = button("", "side-button", openDownloads);
  side.title = "Downloads";
  side.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/></svg>';
  document.querySelector(".side-bottom")?.before(side);

  window.chofox.onUi(({ name, value }) => {
    if (name === "address") { elements.address.focus(); elements.address.select(); }
    if (name === "find") { find.classList.remove("hidden"); input.focus(); input.select(); }
    if (name === "found") count.textContent = value;
    if (name === "open-downloads") openDownloads();
    if (name === "downloads" && currentPage === "downloads") render(value);
    if (name === "permission") { queue.push(value); nextQuestion(); }
  });
})();
`;
out["extras.css"] = read("extras.css") + `
.top-bar { position: fixed; z-index: 20; top: 43px; left: 0; right: 0; height: 51px; display: flex; align-items: center; justify-content: center; gap: 10px; background: var(--surface-2); font-size: 13px; }
.top-bar input { width: 280px; height: 32px; padding: 0 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text); }
.yes { border: 0; border-radius: 9px; padding: 9px 22px; background: #1f9d55; color: #fff; font-weight: 700; cursor: pointer; }
.yes:hover { background: #25b563; }
`;

for (const [file, text] of Object.entries(out)) {
  if (fs.existsSync(file) && !fs.existsSync(file + ".bak5")) fs.copyFileSync(file, file + ".bak5");
  fs.writeFileSync(file, text);
}
console.log("Pronto! Rode: npm start");