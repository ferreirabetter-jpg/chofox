"use strict";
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
