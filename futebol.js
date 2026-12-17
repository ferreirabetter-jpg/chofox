"use strict";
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
