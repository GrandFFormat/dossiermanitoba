// Fabrique l'icône et l'image de partage de DossierManitoba, avec Chromium (Playwright).
//
//   commun/nb.svg                        l'icône vectorielle (onglet du navigateur)
//   commun/nb-48.png, nb-180.png, nb-512.png
//   favicon.ico                          un .ico qui contient le PNG de 48 px
//   dossiermanitoba-partage.png        l'image de partage, 1200 × 630 (format exact de Facebook, Reddit, X ;
//                                        )
//
// Même mise en page que l'image de partage de DossierQuébec. Manitoba (4 déc. 2026) : la plante en
// « F » du drapeau franco-manitobain (commun/plante-franco-manitobaine.png, rendue à partir du
// fichier de Wikimedia Commons, domaine public), blanche sur le vert du drapeau, comme l'affiche de
// la version française.
//
// Usage : node scripts/fabriquer-images.mjs

import { writeFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

// Les trois couleurs du drapeau franco-manitobain : le vert de la plante, l'or du blé, le rouge de
// la rivière Rouge. Les noms restent ceux du N.-B. pour ne pas toucher au reste du fichier.
const BLEU = '#06622f', BLEU2 = '#9b0010', OR = '#f7cd05', ENCRE = '#131313', PAPIER = '#f2f0ea';
const LYS = `data:image/png;base64,${readFileSync('commun/plante-franco-manitobaine.png').toString('base64')}`;

// L'icône : la plante blanche sur la tuile verte, coins carrés comme le monogramme de DQ.
// (la plante est plus haute que large ; 34 × 49 dans une tuile de 64.)
const ICONE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="DossierManitoba">
  <rect width="64" height="64" fill="${BLEU}"/>
  <image href="${LYS}" x="15" y="7.5" width="34" height="49"/>
</svg>
`;

const police = (fichier) => pathToFileURL(`commun/polices/${fichier}`).href;
const COUVERTURE = `<!doctype html><html><head><meta charset="utf-8"><style>
  @font-face{font-family:'Barlow';font-weight:600;src:url(${police('barlow-600.woff2')})}
  @font-face{font-family:'Barlow';font-weight:700;src:url(${police('barlow-700.woff2')})}
  @font-face{font-family:'Barlow Condensed';font-weight:700;src:url(${police('barlow-condensed-700.woff2')})}
  *{box-sizing:border-box;margin:0}
  body{width:1200px;height:630px;background:${ENCRE};padding:16px;font-family:Barlow,sans-serif}
  .carte{position:relative;width:100%;height:100%;background:${PAPIER};padding:58px 60px}
  h1{font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:124px;line-height:.9;letter-spacing:-.01em;color:${ENCRE};display:flex;align-items:center;gap:22px}
  h1 b{color:${BLEU};font-weight:700}
  h1 img{width:62px;height:90px;flex:none;background:${BLEU};padding:10px 12px;box-sizing:content-box}
  .filet{width:360px;height:7px;background:${ENCRE};margin:32px 0 30px}
  h2{font-weight:700;font-size:52px;letter-spacing:-.01em;color:${ENCRE};text-transform:uppercase}
  h2 span{color:transparent;-webkit-text-stroke:2px ${ENCRE}}
  .bas{position:absolute;left:60px;bottom:54px;max-width:470px;line-height:1.35;font-weight:600;font-size:22px;letter-spacing:.06em;color:#555;text-transform:uppercase}
  .adresse{position:absolute;right:60px;bottom:48px;background:#e2efe7;border:4px solid ${ENCRE};box-shadow:10px 10px 0 ${ENCRE};padding:12px 24px;font-weight:700;font-size:30px;letter-spacing:.06em;color:${ENCRE}}
  .drapeau{position:absolute;left:0;right:0;top:0;height:10px;background:linear-gradient(90deg,${BLEU} 0 34%,${OR} 34% 67%,${BLEU2} 67%)}
</style></head><body><div class="carte">
  <div class="drapeau"></div>
  <h1><span>DOSSIER<b>MANITOBA</b></span><img src="${LYS}" alt=""></h1>
  <div class="filet"></div>
  <h2>Qui siège, <span>qui légifère,</span> qui vote quoi.</h2>
  <p class="bas">Site citoyen indépendant<br>Vraies données publiques</p>
  <p class="adresse">DOSSIERMANITOBA.CA</p>
</div></body></html>`;

// Un .ico n'est qu'un petit en-tête devant une image PNG.
function ico(png, taille) {
  const tete = Buffer.alloc(22);
  tete.writeUInt16LE(0, 0); tete.writeUInt16LE(1, 2); tete.writeUInt16LE(1, 4);
  tete.writeUInt8(taille, 6); tete.writeUInt8(taille, 7); tete.writeUInt8(0, 8); tete.writeUInt8(0, 9);
  tete.writeUInt16LE(1, 10); tete.writeUInt16LE(32, 12);
  tete.writeUInt32LE(png.length, 14); tete.writeUInt32LE(22, 18);
  return Buffer.concat([tete, png]);
}

const navigateur = await chromium.launch();
try {
  writeFileSync('commun/nb.svg', ICONE);
  const page = await navigateur.newPage();
  for (const taille of [48, 180, 512]) {
    await page.setViewportSize({ width: taille, height: taille });
    await page.setContent(`<html><body style="margin:0">${ICONE.replace('<svg ', `<svg width="${taille}" height="${taille}" `)}</body></html>`);
    await page.screenshot({ path: `commun/nb-${taille}.png` });
  }
  writeFileSync('favicon.ico', ico(readFileSync('commun/nb-48.png'), 48));

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(pathToFileURL('scripts/').href);   // les polices locales se chargent depuis file://
  await page.setContent(COUVERTURE, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'dossiermanitoba-partage.png' });
  console.log('images faites : commun/nb.svg, nb-48/180/512.png, favicon.ico, dossiermanitoba-partage.png');
} finally {
  await navigateur.close();
}
