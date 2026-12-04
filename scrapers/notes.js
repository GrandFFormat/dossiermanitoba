// Scraper — Les notes explicatives OFFICIELLES des projets de loi du Manitoba.
//
// Pourquoi avant tout résumé par IA : l'Assemblée publie, dans le texte même de chaque projet,
// une note explicative rédigée par ses légistes, en français ET en anglais. Elle dit déjà ce que
// fait le texte, en langage plus clair que le texte de loi. Elle est officielle, elle est
// gratuite, et elle ne peut pas se tromper sur le contenu du projet. Le guide le dit :
// DossierOntario est parti en ligne sans résumés IA et tenait debout grâce à elle.
//
// Structure dans la page (la même depuis la 37e législature) :
//   <table class="xnote" id="exNote">
//     <p class="centerb">Explanatory Note | NOTE EXPLICATIVE   ← le titre
//     <p>…chapeau…                                              ← une ou deux phrases
//     <p class="list">…annonce de la liste…
//     <p class="bull1">…une puce…
//
// Ce scraper est INCRÉMENTAL : il ne relit que les projets dont la note manque encore. Un
// passage quotidien ne coûte donc que les nouveaux projets.
//
// Écrit summary / summaryEn dans data/bills.json, avec summaryAiGenerated à false : ce n'est pas
// un résumé d'IA, c'est le texte de l'Assemblée, et le site doit le dire.

import { readFileSync, writeFileSync } from 'node:fs';
import { lire, texte, estPageDeProjet, PageAbsente } from './mb-commun.js';

const PATH = 'data/bills.json';

/**
 * La note explicative d'une page de projet, en liste de puces « - … ».
 * Rend null si la page n'a pas de note (les projets de forme n'en ont pas).
 */
function lireNote(html) {
  if (!estPageDeProjet(html)) return null;
  let bloc = (html.match(/<table class="xnote"[^>]*>([\s\S]*?)<\/table>/) || [])[1];
  if (!bloc) return null;

  // Les commentaires HTML, retirés AVANT le découpage en <p>. Sur la page française du projet 31
  // (43-3), toute la note ANGLAISE est enfermée dans un <!-- … --> au-dessus de la française : le
  // <!-- ouvre dans un <p> et le --> ferme dans un autre, donc plus rien ne le voyait une fois le
  // bloc découpé, et le résumé français s'ouvrait sur 24 puces en anglais.
  bloc = bloc.replace(/<!--[\s\S]*?-->/g, ' ');

  const lignes = [];
  for (const m of bloc.matchAll(/<p([^>]*)>([\s\S]*?)(?=<p[^>]*>|$)/g)) {
    const classe = (m[1].match(/class="([^"]*)"/) || [])[1] || '';
    const t = texte(m[2]);
    if (!t) continue;
    // Le titre de la note n'est pas une puce : c'est l'étiquette du bloc.
    if (/centerb/.test(classe) && /^(Explanatory Note|NOTE EXPLICATIVE|Note explicative)$/i.test(t)) continue;
    lignes.push(t);
  }
  if (!lignes.length) return null;

  // Une phrase qui annonce la liste (« Key amendments include the following. ») n'apporte rien
  // une fois que les puces sont là : le lecteur a la liste sous les yeux.
  const utiles = lignes.filter((l, i) => !(i > 0 && /^(Key amendments include|Les modifications|Voici les principales)/i.test(l) && l.length < 90));
  return utiles.map((l) => `- ${l}`).join('\n');
}

async function noteDe(url) {
  if (!url) return null;
  try {
    return lireNote(await lire(url));
  } catch (e) {
    if (e instanceof PageAbsente) return null;
    throw e;
  }
}

/** Écrit le fichier. Appelé en cours de route, pas seulement à la fin. */
function sauver(data) {
  writeFileSync(PATH, JSON.stringify(data, null, 2) + '\n');
}

async function main() {
  // « --max N » : essai à blanc sur les N premiers projets, pour vérifier la forme des notes
  // avant de lancer les 45 minutes de lecture.
  const iMax = process.argv.indexOf('--max');
  const max = iMax > 0 ? Number(process.argv[iMax + 1]) : Infinity;

  const data = JSON.parse(readFileSync(PATH, 'utf-8'));
  // Un projet déjà constaté sans note, dans une session TERMINÉE, ne sera pas relu : sa page ne
  // changera plus. Dans la session en cours, au contraire, la note peut arriver demain.
  let aFaire = data.bills.filter((b) => !b.formel && (!b.summary || !b.summaryEn)
    && !(b.sansNote && b.introSession !== data.sessionEnCours));
  console.log(`${data.bills.length} projets · ${aFaire.length} sans note explicative lue`);
  if (Number.isFinite(max)) {
    aFaire = aFaire.slice(0, max);
    console.log(`  essai à blanc : ${aFaire.length} projet(s)`);
  }
  if (!aFaire.length) return;

  let lues = 0;
  const sans = [];
  for (const b of aFaire) {
    const cle = `${b.num}-${b.legislature}-${b.introSession}`;
    try {
      if (!b.summary) b.summary = await noteDe(b.url);
      if (!b.summaryEn) b.summaryEn = await noteDe(b.urlEn);
    } catch (e) {
      console.error(`  ✗ ${cle} : ${e.message}`);
      continue;
    }
    if (b.summary || b.summaryEn) {
      b.summaryAiGenerated = false;
      b.summarySource = "note explicative officielle de l'Assemblée, publiée dans le texte du projet de loi";
      b.summarySourceEn = "the Assembly's official explanatory note, published with the text of the bill";
      lues++;
    } else {
      // On note le constat, pour ne pas relire cette page tous les jours. La marque ne vaut que
      // pour une session terminée (voir le filtre plus haut) : sessionEnCours la rend inopérante.
      b.sansNote = true;
      sans.push(cle);
    }
    // On sauve en cours de route : une coupure ne doit pas effacer 40 minutes de lecture.
    if (lues % 25 === 0 && lues) { sauver(data); process.stdout.write(`  ${lues}… (écrit)\n`); }
  }

  sauver(data);
  console.log(`\n${lues} notes explicatives écrites dans ${PATH}`);
  const bilingues = data.bills.filter((b) => b.summary && b.summaryEn).length;
  const uneSeule = data.bills.filter((b) => Boolean(b.summary) !== Boolean(b.summaryEn));
  console.log(`  dans les deux langues : ${bilingues}`);
  if (uneSeule.length) {
    console.log(`  ⚠ ${uneSeule.length} dans une seule langue : ${uneSeule.slice(0, 10).map((b) => `${b.num}-${b.legislature}-${b.introSession}`).join(', ')}`);
  }
  if (sans.length) {
    console.log(`  ⚠ ${sans.length} sans note explicative dans la page : ${sans.slice(0, 10).join(', ')}${sans.length > 10 ? '…' : ''}`);
  }
}

main().catch((e) => { console.error(`ÉCHEC : ${e.message}`); process.exit(1); });
