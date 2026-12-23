// Run npm run brand to rebuild all MailVayu assets, including the loader.
import fs from "node:fs";
import sharp from "sharp";

const OUT = "public/brand";
fs.mkdirSync(OUT, { recursive: true });

// Outlines in the coordinate system of the approved 2172 × 724 artwork.
// The open space between the two shapes forms the V of the envelope.
const body = [
  "M251.5 358.3 L261.3 303.6 Q264.5 282.7 289.8 295.6 L441 392.4",
  "Q466 406.7 490.5 392.4 L690.2 265.7 Q689.4 276.2 684.4 292.8",
  "L631.4 482 C623.8 505.6 600.8 525 575 525 H269",
  "C241 525 226.6 501 234.9 470.6 C193.2 464.5 156.4 474 126 491.8",
  "C151 450.7 202.7 430 249 429.7 C302.6 430 346.4 422.1 386.8 386.9",
  "C347 400.2 314 404.6 268 399.6 C211 393.3 179.6 393.9 129.3 415",
  "C158.6 380.8 204.1 364.7 251.5 358.3Z",
].join(" ");
const flap = [
  "M272.6 280 C288.8 260.8 301.6 253.2 325.7 252 L554.5 239.8",
  "C630 235.7 698 219.9 737.7 199.8 C718.4 225.1 680.3 246.5 646.3 266.9",
  "L482.5 363 Q466.8 372.8 451 363 L318.6 281.7 Q290.9 266.2 272.6 280Z",
].join(" ");

// Custom lettering stays independent of browser fonts. Both a's share an outline.
const a = [
  "M1031.5 341 Q1029.5 336.8 1034 333.8 C1047.5 324.1 1071.2 318 1093.3 318",
  "C1144 318 1172.8 344 1172.8 389 V482 Q1172.8 486 1168.8 486",
  "H1132.5 Q1128.7 486 1128.7 482 V468 Q1109 490 1078.3 490",
  "C1042.4 490 1018 471 1018 438 C1018 403 1045 384.5 1085.3 384.5",
  "Q1106.4 384.8 1124.8 391.9 C1124.8 369 1113.5 357.7 1091.5 357.7",
  "Q1070.2 357.7 1048.6 369.7 Q1044 372.2 1042.5 367.5Z",
  "M1125 420 Q1112.8 414.8 1097.3 414.8 C1077.6 414.8 1065.5 422 1065.5 435.9",
  "C1065.5 449.6 1076 456.2 1090.5 456.2 C1111.3 456.2 1125 442 1125 425Z",
].join(" ");
const wordmark = [
  '<path d="M769.8 269.5 Q769.8 265.35 774 265.35 H813 Q816.5 265.35 818.2 268 L886 365.8 L954.5 267.9 Q956.1 265.35 959 265.35 H999 Q1003.2 265.35 1003.2 269.5 V482 Q1003.2 486 999 486 H958 Q953.7 486 953.7 482 V350.8 L893.3 435 Q891.8 437.2 889.3 437.2 H882.7 Q880.2 437.2 878.8 435 L818.4 350.8 V482 Q818.4 486 814.4 486 H774 Q769.8 486 769.8 482Z"/>',
  `<path d="${a}"/>`,
  '<circle cx="1217.4" cy="278.4" r="26.8"/><rect x="1193.5" y="322" width="47.5" height="164" rx="4"/>',
  '<rect x="1262" y="261" width="47" height="225" rx="4"/>',
  '<path d="M1318 270 Q1316.4 265.35 1321.4 265.35 H1364 Q1367.9 265.35 1370.4 268.8 L1423.4 414.2 L1475.7 269 Q1478.3 265.35 1482 265.35 H1525.5 Q1531 265.35 1528.4 270.3 L1448.9 482.1 Q1447.9 486 1444.5 486 H1402 Q1398.3 486 1398 482.2Z"/>',
  `<path transform="translate(494.3)" d="${a}"/>`,
  '<path d="M1670.8 327 Q1668.7 322 1674.3 322 H1717 Q1721.2 322 1722.5 325.5 L1762.9 425.1 L1800.2 325.5 Q1801.5 322 1805.2 322 H1848 Q1853.6 322 1851.5 327 L1781.5 503 C1766.7 539 1748.4 556.4 1716.3 556.4 Q1703.5 556.4 1689.2 551.7 Q1684.7 550.5 1686 546 L1694.7 514.7 Q1695.8 510.6 1700.3 511.9 C1721 518.8 1730 511.8 1737.2 495.2 L1740.2 485.6Z"/>',
  '<path d="M1861.8 326 Q1861.8 322 1866 322 H1905.4 Q1909.3 322 1909.3 326 V410.5 C1909.3 434 1922 446.6 1943.4 446.6 C1964.4 446.6 1977 434 1977 410.5 V326 Q1977 322 1981.2 322 H2020.6 Q2024.8 322 2024.8 326 V411 C2024.8 462 1995 490 1943.4 490 C1891.6 490 1861.8 462 1861.8 411Z"/>',
].join("");

const blue = "#0859EC", sky = "#0499FD", navy = "#0A1D45";
const mark = (small = false) =>
  `<path fill="${blue}" d="${body}"/><path fill="${sky}"${small ? ' transform="translate(0 -14)"' : ""} d="${flap}"/>`;
const svg = (w, h, viewBox, art) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}" role="img" aria-label="MailVayu"><title>MailVayu</title>${art}</svg>\n`;
const logo = (ink) => mark() + `<g fill="${ink}" fill-rule="evenodd">${wordmark}</g>`;
const horizontal = (ink) => svg(1920, 360, "116 198 1920 360", logo(ink));
const icon = svg(640, 640, "112 43 640 640", mark());
// A wider crease keeps the flap distinct at 16px. The icon itself stays transparent.
const favicon = svg(640, 640, "112 36 640 640", mark(true));

// Leave clear space for platform masks. iOS and Android supply their own corner radius.
function tile(size, radius = 0) {
  const x = 432 - size / 2, y = 363 - size / 2;
  return svg(size, size, `${x} ${y} ${size} ${size}`,
    `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="white"/>` + mark());
}
const appIcon = tile(744, 160);
const primary = horizontal(navy);
const dark = horizontal("#FFFFFF");
const files = {
  "logo-primary.svg": primary,
  "logo-on-light.svg": primary,
  "logo-on-dark.svg": dark,
  "logo-sidebar.svg": primary,
  "icon.svg": icon,
  "icon-on-dark.svg": icon,
  "icon-app.svg": appIcon,
  "favicon.svg": favicon,
};
for (const [name, data] of Object.entries(files)) fs.writeFileSync(`${OUT}/${name}`, data);

const png = (s, width) => sharp(Buffer.from(s)).resize({ width }).png().toBuffer();
const save = async (name, s, width) => fs.writeFileSync(name, await png(s, width));
const social = svg(1200, 630, "0 0 1200 630",
  '<rect width="1200" height="630" fill="#F3F8FF"/><g transform="translate(62 126) scale(.5)">' + logo(navy) + "</g>");
await Promise.all([
  save(`${OUT}/logo-primary.png`, primary, 1200),
  save(`${OUT}/logo-on-light.png`, primary, 1200),
  save(`${OUT}/logo-on-dark.png`, dark, 1200),
  save(`${OUT}/logo-email.png`, primary, 320),
  save(`${OUT}/icon-512.png`, icon, 512),
  save(`${OUT}/icon-app-192.png`, appIcon, 192),
  save(`${OUT}/icon-app-512.png`, appIcon, 512),
  save(`${OUT}/icon-maskable-512.png`, tile(880), 512),
  save("app/apple-icon.png", tile(744), 180),
  save("app/opengraph-image.png", social, 1200),
]);

const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((s) => png(favicon, s)));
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
fs.writeFileSync("app/icon.svg", favicon);

// Reuse the two paths independently for the loading animation.
fs.writeFileSync("components/brand-paths.ts", `// Generated by scripts/build-brand.mjs
export const BODY = "${body}";
export const FLAP = "${flap}";
export const BLUE = "${blue}";
export const SKY = "${sky}";
`);
console.log("MailVayu brand assets written");
