// Rafraîchissement TOLÉRANT des données (local ET CI).
//
// Avant, un seul scraper en échec (source bloquée, 403, panne réseau) arrêtait
// TOUT le rafraîchissement — donc aucune donnée n'était publiée, même celles des
// sources qui fonctionnaient (cf. l'échec transitoire du 2026-08-12). Désormais :
// chaque scraper est lancé à tour de rôle ; s'il échoue, on le NOTE et on
// CONTINUE. Le scraper en échec garde simplement ses données de la veille (son
// data/*.json n'est pas réécrit) et le build assemble le site avec ce qui est
// disponible.
//
// Politique de sortie :
//   - Un scraper qui échoue N'ARRÊTE PAS la chaîne (données partielles = publiables).
//   - Le garde-fou anti-corruption OU un build qui échoue EST fatal : on ne publie
//     pas un site cassé (exit 1 → le workflow saute le commit).
//   - En CI, on écrit `builds_ok` et `failed` dans $GITHUB_OUTPUT : le workflow
//     committe les données fraîches si builds_ok, PUIS marque le run en échec si
//     « failed » n'est pas vide (alerte visuelle sans perdre les données).
//
// L'étape des résumés IA (bill-summaries) reste « best effort » : traitée comme
// un scraper tolérant, un échec (clé absente, API en panne) ne bloque rien.
//
// La clé API vient de api.env en local (chargé si le fichier existe) ou des
// variables d'environnement en CI (secret GitHub) — jamais codée en dur.

import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';

// Lance un script node. Lève une erreur si le code de sortie n'est pas 0.
function runOrThrow(label, nodeArgs) {
  console.log(`\n=== ${label} ===`);
  const res = spawnSync(process.execPath, nodeArgs, { stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`code ${res.status}`);
}


// Au Manitoba : ni pétitions en ligne ni promesses (rien de lisible par un robot).
const doPetitions = false;

// 1) Scrapers (source -> data/*.json) — TOLÉRANT.
//
// Au Manitoba, une seule source est lisible par un robot : web2.gov.mb.ca, où l'Assemblée publie
// les projets de loi et les lois. Les député·e·s, le Conseil des ministres, les votes nominatifs
// et les motions vivent sur www.gov.mb.ca, dont le robots.txt nous interdit tout le site : il nomme ClaudeBot et anthropic-ai, les agents de ce site, parmi une quinzaine d'autres :
// on ne les lit pas, et le site ne prétend pas les avoir (voir l'en-tête de scrapers/mb-commun.js).
// Cinq secondes entre deux lectures, même si web2 n'en demande aucune.
const SCRAPERS = [
  ['Scrape : projets de loi (web2.gov.mb.ca)', ['scrapers/bills.js']],
  // Les notes explicatives officielles. Incrémental : seuls les projets dont la note manque
  // encore sont relus, donc un passage quotidien ne coûte que les nouveaux projets. Douce :
  // un échec ne doit pas bloquer la publication des projets de loi.
  ['Scrape : notes explicatives officielles', ['scrapers/notes.js'], { soft: true }],
  // « En bref » : une phrase claire par projet, tirée de la note explicative ci-dessus.
  // Incrémental : un projet qui a déjà sa phrase n’est pas refait, donc un passage quotidien ne
  // coûte que les nouveaux projets. Douce : sans clé ou si l’API est en panne, le site paraît
  // quand même, avec les titres officiels à la place des phrases qui manquent.
  ['« En bref » des projets qui n’en ont pas', ['scrapers/mb-enbref.js'], { soft: true }],
];

const failed = [];      // sources critiques → déclenchent l'alerte (run rouge)
const softFailed = [];  // sources « douces » (pétitions) → juste un log, run vert
for (const [label, args, opts = {}] of SCRAPERS) {
  try {
    runOrThrow(label, args);
  } catch (e) {
    (opts.soft ? softFailed : failed).push(label);
    console.error(`⚠ « ${label} » a échoué (${e.message}) — on garde ses données précédentes et on continue.`);
  }
}

// 1.5) Garde-fou anti-corruption : refuse de publier si les données fraîches
// semblent catastrophiquement cassées (une source qui change de format et vide
// un champ pour tout le monde — déjà vu : régions des députés passées à 0).
// Seuils très bas : on n'attrape que les effondrements évidents. Un scraper qui
// a ÉCHOUÉ garde ses données de la veille → il passe ce garde-fou (normal).
function sanityCheck() {
  const arr = (path, key) => {
    try { return JSON.parse(readFileSync(path, 'utf-8'))[key] || []; }
    catch { return []; }
  };
  // Un seul jeu de données existe au Manitoba : les projets de loi. Les contrôles sur les
  // député·e·s et les ministres sont retirés — leurs fichiers n'existent pas, le garde-fou
  // aurait trouvé 0 contre un minimum de 70 et bloqué chaque rafraîchissement.
  // Projets de loi : scrapers/bills.js ne garde que la législature la plus récente. Au premier
  // projet de la 44e (après le 17 nov. 2026), la liste passe de ~143 à 1, puis grandit : un
  // plancher fixe de 50 bloquerait TOUT le rafraîchissement pendant des semaines. Le plancher
  // suit donc la veille (git HEAD) : 1 le jour où la législature change, sinon min(50, veille).
  // Une législature qui recule, ou absente, reste suspecte.
  const bills = arr('data/bills.json', 'bills');
  let plancherBills = 50;
  try {
    const veille = JSON.parse(execFileSync('git', ['show', 'HEAD:data/bills.json'], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })).bills || [];
    const leg = bills[0]?.legislature, legVeille = veille[0]?.legislature;
    if (!leg || (legVeille && leg < legVeille)) plancherBills = Infinity;
    else if (legVeille && leg > legVeille) plancherBills = 1;
    else plancherBills = Math.max(1, Math.min(50, veille.length));
  } catch { /* pas de veille lisible : on garde 50 */ }
  const checks = [
    ['projets de loi', bills.length, plancherBills],
    // Les titres français sont officiels au Manitoba : s'ils s'effondrent, c'est que l'index
    // français a changé de forme ou d'encodage (déjà vu le 4 déc. 2026). On refuse de publier.
    ['titres français officiels', bills.filter((b) => b.titleFrOfficiel).length, Math.max(1, Math.floor(bills.length * 0.9))],
  ];
  const failures = checks.filter(([, n, min]) => n < min);
  if (failures.length) {
    console.error('\n✖ Garde-fou : données suspectes — AUCUNE injection, aucun commit.');
    for (const [label, n, min] of failures) console.error(`   - ${label} : ${n} (minimum attendu : ${min})`);
    throw new Error('garde-fou anti-corruption déclenché');
  }
  console.log('\n✓ Garde-fou OK : ' + checks.map(([l, n]) => `${l}=${n}`).join(', '));
}

// 2) Builds (data/*.json -> gabarit.html) — FATAL : on ne publie pas un site cassé.
let publishOk = true;
try {
  sanityCheck();
  const BUILDS = [
    ['Build : projets de loi -> gabarit.html', ['scrapers/build-frontend-data.js']],
    ...(doPetitions ? [['Build : pétitions -> gabarit.html (hebdo)', ['scrapers/build-petitions-data.js']]] : []),
    // Promesses électorales : données saisies à la main (data/promises.json),
    // pas scrapées. Le build tourne chaque jour pour que toute édition du JSON se retrouve dans
    // la page sans étape manuelle — mais SEULEMENT si le fichier existe. Ce dépôt n'en a pas :
    // les promesses des partis manitobains n'ont jamais été saisies. Sans cette garde, l'étape
    // plantait, elle est FATALE, et le rafraîchissement quotidien ne publiait plus rien du tout.
    ...(existsSync('data/promises.json')
      ? [['Build : promesses -> gabarit.html', ['scrapers/build-promises-data.js']]]
      : []),
    // « Quoi de neuf » dérivé des projets de loi et des votes déjà scrapés —
    // APRÈS eux, donc, pour refléter les données du jour.
    // Pages de section pré-rendues (SEO) : APRÈS toutes les injections ci-dessus.
    ['Build : les 7 pages, depuis gabarit.html', ['scripts/build-section-pages.js']],
  ];
  for (const [label, args] of BUILDS) runOrThrow(label, args);
} catch (e) {
  publishOk = false;
  console.error(`\n✖ Étape critique échouée (${e.message}) — rien ne sera publié.`);
}

console.log('\n──────── Résumé du rafraîchissement ────────');
console.log(`  scrapers critiques en échec : ${failed.length ? failed.join(' | ') : 'aucun'}`);
console.log(`  sources douces en échec     : ${softFailed.length ? softFailed.join(' | ') : 'aucune'} (garde les données de la veille, pas d'alerte)`);
console.log(`  garde-fou + build           : ${publishOk ? 'OK' : 'ÉCHEC'}`);

// Sorties pour GitHub Actions (ignorées en local, où $GITHUB_OUTPUT n'existe pas).
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `builds_ok=${publishOk}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `failed=${failed.join(' | ')}\n`);
}

// Fatal UNIQUEMENT si le garde-fou/build a cassé. Un scraper raté ne fait pas
// échouer ce process (sinon l'étape de commit serait sautée et on ne publierait
// pas les données fraîches des autres) : c'est le workflow qui transforme
// « failed » en échec de run APRÈS le commit, pour l'alerte.
process.exit(publishOk ? 0 : 1);
