// Uso: coloque na pasta do Chofox e rode: node reserva-bing.js
const fs = require("fs");
const js = fs.readFileSync("main.js", "utf8").replace(/\r\n/g, "\n");
if (js.includes("searchBing")) {
  console.log("A reserva do Bing já foi instalada.");
  process.exit();
}
const start = js.indexOf("  let primaryError = null;");
const end = js.lastIndexOf("// =====", js.indexOf("\n// IPC\n"));
const fn = js.indexOf("async function searchWeb(");
if (fn < 0 || start < fn || end < start || !js.includes("async function getText(")) {
  console.log("Não achei os trechos no main.js (o buscas.js precisa ter sido rodado). Nada foi alterado.");
  process.exit(1);
}

const bing = String.raw`let duckPausedUntil = 0;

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

`;

const general = String.raw`  const base = { query: cleanQuery, category: selectedCategory };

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

`;

if (!fs.existsSync("main.js.bak4")) fs.copyFileSync("main.js", "main.js.bak4");
fs.writeFileSync("main.js", js.slice(0, fn) + bing + js.slice(fn, start) + general + js.slice(end));
console.log("Pronto! Rode: npm start");