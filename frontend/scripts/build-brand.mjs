// Generates every MailVanta logo asset from one definition. Run: npm run brand
import fs from "node:fs";
import opentype from "opentype.js";
import sharp from "sharp";

const OUT = "public/brand";
fs.mkdirSync(OUT, { recursive: true });

/* ---------- Mark geometry (64 x 64 grid) ----------
   A forward-leaning envelope. The gap between flap and body is the "V";
   the flap overshoots the body up and to the right, like a message leaving. */
const BODY = [[16, 19, 2.5], [33.2, 41.5, 2.5], [57, 19.5, 2], [49.6, 55, 7], [6.6, 55, 7]];
const FLAP = [[19.5, 11.5, 2.5], [62, 8, 2.5], [34.6, 34, 2.5]];

function rounded(points) {
  const n = points.length;
  const f = (v) => +v.toFixed(2);
  let d = "";
  points.forEach(([x, y, r], i) => {
    const toward = ([px, py]) => {
      const len = Math.hypot(px - x, py - y);
      const t = Math.min(r, len / 2) / len;
      return [f(x + (px - x) * t), f(y + (py - y) * t)];
    };
    const a = toward(points[(i + n - 1) % n]);
    const b = toward(points[(i + 1) % n]);
    d += `${i ? "L" : "M"}${a}Q${x},${y} ${b}`;
  });
  return d + "Z";
}
const body = rounded(BODY);
const flap = rounded(FLAP);

const grad = (id, a, b) =>
  `<linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

const THEMES = {
  light: { body: ["#172554", "#2563EB"], flap: ["#2563EB", "#7C3AED"], text: "#172554" },
  dark: { body: ["#BFDBFE", "#FFFFFF"], flap: ["#60A5FA", "#A78BFA"], text: "#FFFFFF" },
  tile: { body: ["#DBEAFE", "#FFFFFF"], flap: ["#93C5FD", "#DDD6FE"], text: "#FFFFFF" },
};
const mark = (t, id) => ({
  defs: grad(`${id}b`, ...THEMES[t].body) + grad(`${id}f`, ...THEMES[t].flap),
  art: `<path d="${body}" fill="url(#${id}b)"/><path d="${flap}" fill="url(#${id}f)"/>`,
});
const svg = (w, h, inner, label = "MailVanta") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}"><title>${label}</title>${inner}</svg>\n`;

/* ---------- Wordmark, outlined so no font is needed ---------- */
const buf = fs.readFileSync("../node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-800-normal.woff");
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
function word(size, x, baseline, tracking = -0.025) {
  let d = "";
  const glyphs = [..."MailVanta"].map((c) => font.charToGlyph(c));
  glyphs.forEach((g, i) => {
    d += g.getPath(x, baseline, size).toPathData(2);
    const kern = glyphs[i + 1] ? font.getKerningValue(g, glyphs[i + 1]) : 0;
    x += ((g.advanceWidth + kern) / font.unitsPerEm + tracking) * size;
  });
  return { d, end: Math.ceil(x) };
}

function horizontal(theme, id) {
  const m = mark(theme, id);
  const w = word(42, 74, 46.5);
  return svg(w.end + 4, 64, `<defs>${m.defs}</defs>${m.art}<path d="${w.d}" fill="${THEMES[theme].text}"/>`);
}
function icon(theme, id) {
  const m = mark(theme, id);
  return svg(64, 64, `<defs>${m.defs}</defs>${m.art}`);
}
// App tile: works on any browser tab colour. `radius` 0 lets iOS apply its own mask.
function tile(radius, scale = 0.72) {
  const m = mark("tile", "t");
  const o = 32 - 34.3 * scale, p = 32 - 31.5 * scale;
  return svg(64, 64, `<defs>${grad("bg", "#172554", "#2563EB")}${m.defs}</defs><rect width="64" height="64" rx="${radius}" fill="url(#bg)"/><g transform="translate(${o.toFixed(2)} ${p.toFixed(2)}) scale(${scale})">${m.art}</g>`);
}

const files = {
  "logo-primary.svg": horizontal("light", "p"),
  "logo-on-light.svg": horizontal("light", "l"),
  "logo-on-dark.svg": horizontal("dark", "d"),
  "logo-sidebar.svg": horizontal("dark", "s"),
  "icon.svg": icon("light", "i"),
  "icon-on-dark.svg": icon("dark", "j"),
  "icon-app.svg": tile(15),
  "favicon.svg": tile(15, 0.8),
};
for (const [name, data] of Object.entries(files)) fs.writeFileSync(`${OUT}/${name}`, data);

/* ---------- Raster ---------- */
const png = (s, width) => sharp(Buffer.from(s), { density: 72 * Math.max(1, width / 64) }).resize({ width }).png().toBuffer();
const save = async (name, s, width) => fs.writeFileSync(name, await png(s, width));
await Promise.all([
  save(`${OUT}/logo-primary.png`, files["logo-primary.svg"], 1200),
  save(`${OUT}/logo-on-light.png`, files["logo-on-light.svg"], 1200),
  save(`${OUT}/logo-on-dark.png`, files["logo-on-dark.svg"], 1200),
  save(`${OUT}/icon-512.png`, files["icon.svg"], 512),
  save(`${OUT}/icon-app-192.png`, files["icon-app.svg"], 192),
  save(`${OUT}/icon-app-512.png`, files["icon-app.svg"], 512),
  save("app/apple-icon.png", tile(0), 180),
]);

const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((s) => png(files["favicon.svg"], s)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
images.forEach((img, i) => {
  const at = 6 + 16 * i;
  head[at] = head[at + 1] = sizes[i];
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(img.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += img.length;
});
fs.writeFileSync("app/favicon.ico", Buffer.concat([head, ...images]));
fs.writeFileSync("app/icon.svg", files["favicon.svg"]);

// Paths for the animated loader
fs.writeFileSync("components/brand-paths.ts", `// Generated by scripts/build-brand.mjs\nexport const BODY = "${body}";\nexport const FLAP = "${flap}";\n`);
console.log("Brand assets written");
