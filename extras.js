"use strict";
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
    const b = make("button", "side-button");
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + icon + "</svg>";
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
  button('<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>', "Início", () => window.chofox.home(state.activeTabId));
  button('<path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.1-5.4A8.5 8.5 0 1 1 21 11.5z"/>', "WhatsApp", () => toggle("whatsapp"));
  button('<path d="M21 3 3 10.5l7 3 3 7zM10 13.5 21 3"/>', "Telegram", () => toggle("telegram"));
  button('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>', "Favoritos", () => internal(() => renderLibrary("bookmarks")));
  button('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', "Histórico", () => internal(() => renderLibrary("history")));
  button('<path d="M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>', "Configurações", () => internal(openSearchSettings)).classList.add("side-bottom");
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
