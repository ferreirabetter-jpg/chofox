// Uso: coloque na pasta do Chofox e rode: node icones.js
const fs = require("fs");
let js = fs.readFileSync("extras.js", "utf8");
const icons = {
  "🏠": '<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>',
  "💬": '<path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.1-5.4A8.5 8.5 0 1 1 21 11.5z"/>',
  "✈️": '<path d="M21 3 3 10.5l7 3 3 7zM10 13.5 21 3"/>',
  "⭐": '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  "🕘": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  "⚙️": '<path d="M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'
};
const find = 'const b = make("button", "side-button", icon);';
if (!js.includes(find)) {
  console.log("Nada para trocar: os ícones já foram aplicados ou o extras.js mudou.");
  process.exit();
}
js = js.replace(find, () => 'const b = make("button", "side-button");\n    b.innerHTML = \'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">\' + icon + "</svg>";');
for (const [emoji, svg] of Object.entries(icons)) {
  js = js.replace('button("' + emoji + '",', () => "button('" + svg + "',");
}
fs.writeFileSync("extras.js", js);
fs.appendFileSync("extras.css", "\n.side-button { display: grid; place-items: center; color: var(--muted); }\n.side-button:hover { color: var(--text); }\n");
console.log("Ícones trocados! Rode: npm start");