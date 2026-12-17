// Uso: coloque na pasta do Chofox e rode: node buscas.js
const fs = require("fs");
const out = {};
const read = f => out[f] ?? (out[f] = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n"));
function swap(file, find, put) {
  if (!read(file).includes(find)) throw new Error(file + ": não achei o trecho: " + find);
  out[file] = out[file].replace(find, () => put);
}
if (read("main.js").includes("searchMedia")) {
  console.log("As buscas já foram aplicadas.");
  process.exit();
}

swap("main.js", '"videos",\n  "news"\n];', '"videos",\n  "news",\n  "sports"\n];');
swap("main.js", "async function searchWeb(", String.raw`async function getText(url) {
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

async function searchWeb(`);
swap("main.js", "  let primaryError = null;", String.raw`  if (selectedCategory !== "general") {
    const media = await searchMedia(cleanQuery, selectedCategory, selectedPage);
    return { query: cleanQuery, category: selectedCategory, fallback: false, ...media };
  }

  let primaryError = null;`);

swap("script.js", '"videos",\n    "news"\n  ].includes(category)', '"videos",\n    "news",\n    "sports"\n  ].includes(category)');
swap("script.js", "    renderSportsNotice(cleanQuery);\n", "");
swap("script.js", "    : [];\n\n  if (!results.length) {", '    : [];\n\n  elements.searchResults.classList.toggle("grid", currentCategory === "images");\n\n  if (!results.length) {');
swap("script.js", 'currentCategory === "images" &&\n      (result.img_src', '(currentCategory === "images" || currentCategory === "videos") &&\n      (result.img_src');

out["extras.css"] = read("extras.css") + `
.search-results.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 14px; }
.grid .search-result { display: flex; flex-direction: column; margin: 0; min-width: 0; }
.grid .result-image { order: -1; width: 100%; height: 130px; margin: 0 0 6px; }
.grid .result-description, .grid .result-site { display: none; }
.grid .result-title { font-size: 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
`;

for (const [file, text] of Object.entries(out)) {
  if (!fs.existsSync(file + ".bak2")) fs.copyFileSync(file, file + ".bak2");
  fs.writeFileSync(file, text);
}
console.log("Pronto! Rode: npm start");