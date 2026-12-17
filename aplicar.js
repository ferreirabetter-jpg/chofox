// Uso: coloque na pasta do Chofox e rode: node aplicar.js
const fs = require("fs");
const out = {};
const read = f => out[f] ?? (out[f] = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n"));
function swap(file, find, put) {
  const text = read(file);
  if (!text.includes(find)) throw new Error(file + ": não achei o trecho: " + find);
  out[file] = text.replace(find, () => put);
}
if (read("main.js").includes("chofox:layout")) {
  console.log("As melhorias já foram aplicadas.");
  process.exit();
}

swap("main.js", "const HEADER_HEIGHT = 126;", "let HEADER_HEIGHT = 126;\nlet SIDEBAR = 52;\nlet panel = null;");
swap("main.js", "const { width, height } = win.getContentBounds();", String.raw`const { width, height } = win.getContentBounds();
  const left = SIDEBAR + (panel ? 380 : 0);
  if (panel) panel.setBounds({ x: SIDEBAR, y: HEADER_HEIGHT, width: 380, height: Math.max(0, height - HEADER_HEIGHT) });`);
swap("main.js", "x: 0,\n      y: HEADER_HEIGHT,\n      width: Math.max(0, width),", "x: left,\n      y: HEADER_HEIGHT,\n      width: Math.max(0, width - left),");

swap("main.js", "function registerIpc() {", String.raw`function closePanel() {
  if (!panel) return;
  win.contentView.removeChildView(panel);
  panel.webContents.close();
  panel = null;
}

function registerIpc() {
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
`);
swap("main.js", "height: 860,", "height: 860,\n    frame: false,");
swap("main.js", "win = null;\n  });", "win = null;\n    panel = null;\n  });");
swap("main.js", "details.initiator ||", "details.frame?.url ||");

// Downloads: o diálogo precisa ser configurado sem await
const main = read("main.js");
const a = main.indexOf('ses.on(\n    "will-download"');
const b = main.indexOf("// JANELA PRINCIPAL");
const c = main.lastIndexOf("// =====", b);
if (a < 0 || c < a) throw new Error("main.js: bloco de download não encontrado");
out["main.js"] = main.slice(0, a) + String.raw`ses.on("will-download", (_event, item) => {
    item.setSaveDialogOptions({
      title: "Salvar arquivo",
      defaultPath: path.join(app.getPath("downloads"), sanitizeFilename(item.getFilename()))
    });
  });
}

` + main.slice(c);

swap("preload.js", "  onState(callback) {", String.raw`  layout: (sidebar, bar) => invoke("chofox:layout", sidebar, bar),
  panel: name => invoke("chofox:panel", name),
  windowAction: action => invoke("chofox:window", action),

  onState(callback) {`);
swap("index.html", '<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n  <link rel="stylesheet" href="extras.css">');
swap("index.html", '<script src="script.js"></script>', '<script src="script.js"></script>\n  <script src="extras.js"></script>');

out["extras.js"] = String.raw`"use strict";
(() => {
  const KEY = "chofox-extras";
  const base = { wall: "padrao", image: "", clock: true, h24: true, seconds: false, dateName: "", date: "", sidebar: true, bar: true, shortcuts: true, chips: true };
  let cfg = { ...base };
  try { cfg = { ...base, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}

  const walls = {
    padrao: "",
    "pôr do sol": "linear-gradient(160deg,#2b1b4d,#a8405a 60%,#f08a4b)",
    oceano: "linear-gradient(160deg,#07192f,#0f5f7a,#1b9c8f)",
    floresta: "linear-gradient(160deg,#0b1f17,#1f5c3c,#6f8f3a)",
    imagem: ""
  };
  const q = s => document.querySelector(s);
  const make = (tag, cls, text) => createElement(tag, cls, text);

  /* Hora e data ao lado da pesquisa */
  const form = q("#homeSearchForm");
  const row = make("div", "search-row");
  const box = make("div", "clock-box");
  const time = make("strong"), day = make("span"), mark = make("span", "clock-mark");
  box.append(time, day, mark);
  form.before(row);
  row.append(form, box);

  function tick() {
    const now = new Date();
    time.textContent = now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: cfg.seconds ? "2-digit" : undefined, hour12: !cfg.h24 });
    day.textContent = now.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" });
    mark.textContent = "";
    if (!cfg.date) return;
    const [y, m, d] = cfg.date.split("-").map(Number);
    const left = Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    const name = cfg.dateName || new Date(y, m - 1, d).toLocaleDateString("pt-BR");
    mark.textContent = left === 0 ? name + ": é hoje!" : left > 0 ? name + ": faltam " + left + " dia(s)" : name + ": há " + -left + " dia(s)";
  }

  function apply() {
    const home = q("#homePage");
    const picture = cfg.wall === "imagem" && cfg.image ? "url(" + cfg.image + ")" : walls[cfg.wall] || "";
    home.style.backgroundImage = picture ? "linear-gradient(rgba(0,0,0,.3),rgba(0,0,0,.3))," + picture : "";
    home.classList.toggle("has-wall", Boolean(picture));
    box.classList.toggle("hidden", !cfg.clock);
    for (const s of ["#addSpeedDial", "#speedDialGrid", "#speedDialLimit", ".section-heading"]) q(s).classList.toggle("hidden", !cfg.shortcuts);
    q("#homeSuggestions").classList.toggle("hidden", !cfg.chips);
    q("#bookmarksBar").classList.toggle("hidden", !cfg.bar);
    side.classList.toggle("hidden", !cfg.sidebar);
    const root = document.documentElement.style;
    root.setProperty("--header-height", cfg.bar ? "126px" : "95px");
    root.setProperty("--sb", cfg.sidebar ? "52px" : "0px");
    if (!cfg.sidebar) root.setProperty("--panel", "0px");
    window.chofox.layout(cfg.sidebar, cfg.bar);
    tick();
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); }
    catch { showToast("Não consegui salvar. Tente uma imagem menor."); }
    apply();
  }

  /* Telas internas ficam atrás da página web, então abre uma aba nova */
  async function internal(open) {
    if (!getActiveTab()?.internal) await window.chofox.newTab();
    open();
  }

  /* Barra lateral */
  const side = make("nav", "sidebar");
  function button(icon, title, action) {
    const b = make("button", "side-button", icon);
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", action);
    side.append(b);
    return b;
  }
  async function toggle(name) {
    const open = await window.chofox.panel(name);
    document.documentElement.style.setProperty("--panel", open ? "380px" : "0px");
  }
  button("🏠", "Início", () => window.chofox.home(state.activeTabId));
  button("💬", "WhatsApp", () => toggle("whatsapp"));
  button("✈️", "Telegram", () => toggle("telegram"));
  button("⭐", "Favoritos", () => internal(() => renderLibrary("bookmarks")));
  button("🕘", "Histórico", () => internal(() => renderLibrary("history")));
  button("⚙️", "Configurações", () => internal(openSearchSettings)).classList.add("side-bottom");
  document.body.append(side);

  /* Configurações */
  const modal = q(".search-settings-modal");
  const actions = modal.querySelector(".modal-actions");
  function setting(label, input) {
    const line = make("label", "setting-row");
    line.append(make("strong", "", label), input);
    actions.before(line);
    return input;
  }
  function field(key, label, type) {
    const input = make("input");
    input.type = type;
    if (type === "checkbox") input.checked = cfg[key]; else input.value = cfg[key];
    input.addEventListener("change", () => { cfg[key] = type === "checkbox" ? input.checked : input.value; save(); });
    setting(label, input);
  }
  const select = make("select");
  for (const name of Object.keys(walls)) select.append(new Option(name === "imagem" ? "minha imagem" : name, name));
  select.value = cfg.wall;
  select.addEventListener("change", () => { cfg.wall = select.value; save(); });
  setting("Wallpaper", select);

  const file = make("input");
  file.type = "file";
  file.accept = "image/png,image/jpeg,image/webp";
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    try {
      const bitmap = await createImageBitmap(file.files[0]);
      const scale = Math.min(1, 1920 / bitmap.width);
      const canvas = make("canvas");
      canvas.width = bitmap.width * scale;
      canvas.height = bitmap.height * scale;
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      cfg.image = canvas.toDataURL("image/jpeg", 0.85);
      cfg.wall = select.value = "imagem";
      save();
    } catch { showToast("Não consegui abrir essa imagem."); }
  });
  setting("Imagem do computador", file);

  field("clock", "Mostrar relógio", "checkbox");
  field("h24", "Formato 24 horas", "checkbox");
  field("seconds", "Mostrar segundos", "checkbox");
  field("dateName", "Nome da data marcada", "text");
  field("date", "Data marcada", "date");
  field("sidebar", "Barra lateral", "checkbox");
  field("bar", "Barra de favoritos", "checkbox");
  field("shortcuts", "Acesso rápido", "checkbox");
  field("chips", "Sugestões de pesquisa", "checkbox");

  for (const [id, action] of [["#minimizeWindow", "minimize"], ["#maximizeWindow", "maximize"], ["#closeWindow", "close"]]) {
    q(id).addEventListener("click", () => window.chofox.windowAction(action));
  }
  apply();
  setInterval(tick, 1000);
})();
`;

out["extras.css"] = String.raw`.app-content { left: calc(var(--sb, 52px) + var(--panel, 0px)); }
.toolbar-button, .bookmarks-bar-label { display: none; }
.address-form { border-radius: 20px; }
.tab-strip { padding-right: 0; }

.sidebar { position: fixed; z-index: 9; left: 0; top: var(--header-height); bottom: 0; width: 52px; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 10px 0; background: var(--surface); border-right: 1px solid var(--border); }
.side-button { width: 38px; height: 38px; border: 0; border-radius: 10px; background: transparent; font-size: 18px; cursor: pointer; }
.side-button:hover { background: var(--surface-3); }
.side-bottom { margin-top: auto; }

.home-page { background-size: cover; background-position: center; }
.has-wall .home-logo, .has-wall .home-tagline, .has-wall .section-heading, .has-wall .section-heading p, .has-wall .speed-dial-limit { color: #fff; text-shadow: 0 1px 6px rgba(0,0,0,.7); }
.search-row { display: flex; align-items: center; justify-content: center; gap: 12px; margin-bottom: 17px; }
.search-row .home-search { flex: 1; margin: 0; }
.clock-box { display: flex; flex-direction: column; min-width: 130px; padding: 8px 14px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); font-size: 11px; color: var(--muted); }
.clock-box strong { font-size: 24px; color: var(--text); font-variant-numeric: tabular-nums; }
.clock-mark { color: var(--accent); max-width: 180px; }

.search-settings-modal { max-height: 88vh; overflow: auto; }
.search-settings-modal label.setting-row { margin: 0; color: var(--text); }
.search-settings-modal .setting-row input:not([type="checkbox"]) { width: 210px; }

@media (max-width: 900px) { .search-row { flex-direction: column; } .search-row .home-search { flex: none; } }
`;

// Só grava depois que todos os trechos foram encontrados
for (const [file, text] of Object.entries(out)) {
  if (fs.existsSync(file) && !fs.existsSync(file + ".bak")) fs.copyFileSync(file, file + ".bak");
  fs.writeFileSync(file, text);
}
console.log("Pronto! Agora rode: npm start");