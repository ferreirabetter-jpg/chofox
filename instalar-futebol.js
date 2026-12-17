// Uso: coloque na pasta do Chofox e rode: node instalar-futebol.js
const fs = require("fs");
const out = {};
const read = f => out[f] ?? (out[f] = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n"));
function swap(file, find, put) {
  if (!read(file).includes(find)) throw new Error(file + ": não achei o trecho: " + find);
  out[file] = out[file].replace(find, () => put);
}
if (read("main.js").includes("chofox:futebol")) {
  console.log("O futebol já foi instalado.");
  process.exit();
}

swap("main.js", "function registerIpc() {", String.raw`const LEAGUES = ["bra.1", "bra.2", "eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "por.1", "arg.1", "usa.1", "ksa.1"];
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

function registerIpc() {
  handle("chofox:futebol", query => football(query));
`);
swap("preload.js", "  onState(callback) {", '  football: query => invoke("chofox:futebol", query),\n\n  onState(callback) {');
swap("index.html", '<script src="extras.js"></script>', '<script src="extras.js"></script>\n  <script src="futebol.js"></script>');

out["futebol.js"] = String.raw`"use strict";
(() => {
  const originalSearch = runSearch;
  let turn = 0, timer = null;

  const when = iso => new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  function card(match) {
    const node = createElement("div", "match");
    const score = match.state === "pre" ? " x " : " " + match.home.score + " x " + match.away.score + " ";
    node.append(createElement("strong", "", match.home.name + score + match.away.name));
    let line = when(match.date);
    if (match.state === "in") line = "AO VIVO: " + (match.detail === "HT" ? "intervalo" : match.clock + " de jogo") + " (começou " + when(match.date) + ")";
    if (match.state === "post") line += " | encerrado";
    node.append(createElement("div", match.state === "in" ? "match-live" : "", line));
    const extra = [match.league, match.place].filter(Boolean).join(" | ");
    if (extra) node.append(createElement("div", "", extra));
    if (match.state !== "post") {
      if (match.channels.length) node.append(createElement("div", "", "Onde passa: " + match.channels.join(", ")));
      const link = createElement("button", "subtle-button", "Procurar onde assistir");
      link.addEventListener("click", () => window.chofox.openSearchResult(state.activeTabId,
        "https://www.google.com/search?q=" + encodeURIComponent("onde assistir " + match.home.name + " x " + match.away.name)));
      node.append(link);
    }
    return node;
  }

  function fill(target, matches, empty) {
    target.replaceChildren(...(matches.length ? matches.map(card) : [createElement("p", "", empty)]));
  }

  async function update(query, id) {
    let data;
    try { data = await window.chofox.football(query); }
    catch (error) {
      if (id === turn) showToast("Não consegui buscar os jogos agora.");
      console.warn(error);
      return;
    }
    if (id !== turn || !data) return;
    elements.sportsTitle.textContent = data.team;
    elements.sportsTeamInfo.replaceChildren(...(data.live ? [createElement("h3", "", "Jogo de hoje"), card(data.live)] : []));
    elements.sportsUpcomingCount.textContent = "";
    fill(elements.sportsUpcoming, data.next, "Nenhuma partida marcada encontrada.");
    fill(elements.sportsRecent, data.past, "Nenhum resultado encontrado.");
    elements.sportsStandings.parentElement.classList.add("hidden");
    elements.sportsSource.textContent = "Dados da ESPN. Atualizado às " + new Date().toLocaleTimeString("pt-BR");
    elements.searchSidePanel.classList.remove("hidden");
    elements.sportsPanel.classList.remove("hidden");
  }

  runSearch = async function (query, category = "general", page = 1) {
    const clean = String(query || "").trim();
    if (!clean) return;
    const id = ++turn;
    clearInterval(timer);
    const search = originalSearch(clean, category, page);
    update(clean, id);
    timer = setInterval(() => {
      if (currentPage === "search" && !elements.sportsPanel.classList.contains("hidden")) update(clean, id);
    }, 30000);
    await search;
  };
})();
`;
out["extras.css"] = read("extras.css") + `
.match { padding: 10px 0; border-bottom: 1px solid var(--border); }
.match strong { display: block; color: var(--text); font-size: 12px; }
.match button { margin-top: 6px; padding: 5px 9px; font-size: 11px; }
.match-live { color: var(--accent); font-weight: 700; }
`;

for (const [file, text] of Object.entries(out)) {
  if (fs.existsSync(file) && !fs.existsSync(file + ".bak3")) fs.copyFileSync(file, file + ".bak3");
  fs.writeFileSync(file, text);
}
console.log("Pronto! Rode: npm start");