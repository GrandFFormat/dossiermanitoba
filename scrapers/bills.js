// Scraper — Les projets de loi de l'Assemblée législative du Manitoba.
//
// Source unique : l'index que l'Assemblée publie pour chaque session, dans les deux langues.
//   anglais  https://web2.gov.mb.ca/bills/43-4/index.php
//   français https://web2.gov.mb.ca/bills/43-4/index.fr.php
//
// CE QUE CET INDEX DONNE, et c'est beaucoup :
//   • le numéro, le titre OFFICIEL dans les deux langues (le Manitoba légifère en français et en
//     anglais — rien à traduire, rien à deviner) ;
//   • le parrain et, pour un projet du gouvernement, son ministère ;
//   • le texte intégral en HTML dans chaque langue, et le PDF bilingue qui fait foi ;
//   • les amendements adoptés, en commission (bNNNcs.pdf) ou à l'étape du rapport (bNNNrs.pdf) ;
//   • le chapitre des lois quand le projet a été sanctionné (« SM 2026, c. 2 »).
//
// CE QU'IL NE DONNE PAS, et qu'on n'invente donc pas : les dates de première, deuxième et
// troisième lecture. Elles vivent dans billstatus.pdf, sur www.gov.mb.ca, dont le robots.txt
// nous refuse (voir l'en-tête de mb-commun.js). L'Assemblée en archive une copie sur web2 à la
// FIN de chaque session : les sessions terminées pourront donc avoir leurs étapes datées, la
// session en cours jamais. En attendant, `dates` reste vide et `note` dit au lecteur pourquoi.
//
// L'état d'un projet est DÉDUIT de ce que l'index montre, et le site l'affiche comme déduit :
//   chapitre de loi présent          → devenu loi (date de sanction lue sur la page de la loi)
//   session terminée, sans chapitre  → n'a pas abouti
//   session en cours, sans chapitre  → en cours, étape inconnue
//
// Écrit data/bills.json, au format de DossierQuébec.

import { writeFileSync, readFileSync } from 'node:fs';
import { lire, texte, absolue, dateAnglaise, HOTE, cleProjet, PageAbsente } from './mb-commun.js';

const OUT_PATH = 'data/bills.json';
const LEGISLATURE = 43;

/** Les sessions à lire, de la plus ancienne à la plus récente. Trouvées, jamais codées en dur. */
async function sessionsDe(leg) {
  const trouvees = [];
  for (let ses = 1; ses <= 12; ses++) {
    try {
      await lire(`/bills/${leg}-${ses}/index.php`);
      trouvees.push(ses);
    } catch (e) {
      if (e instanceof PageAbsente) break;   // la première absente clôt la législature
      throw e;
    }
  }
  if (!trouvees.length) throw new Error(`aucune session trouvée pour la ${leg}e législature`);
  return trouvees;
}

/**
 * Les lignes d'un index, par tableau. On lit le libellé du tableau plutôt que son rang : l'ordre
 * pourrait changer, le libellé est écrit dans la page.
 */
function lireIndex(html) {
  const lignes = [];
  const ignores = [];
  const blocs = html.split(/<table class="index">/).slice(1);
  for (const brut of blocs) {
    const bloc = brut.split('</table>')[0];
    const entete = texte((bloc.match(/<td class="centerbig"[^>]*>([\s\S]*?)<\/td>/) || [])[1] || '');
    const categorie = /private members|députés|deputes/i.test(entete) ? 'depute'
      : /private bills|intérêt privé/i.test(entete) ? 'prive'
      : /government|gouvernement/i.test(entete) ? 'gouvernement' : null;
    // Un tableau dont on ne reconnaît pas le titre doit SE VOIR. Au premier passage, l'index
    // français était décodé dans le mauvais encodage : « députés » devenait « dÃ©putÃ©s », ce
    // tableau était sauté sans bruit, et 121 projets perdaient leur titre français.
    if (!categorie) {
      if (/<td class="right sm">\s*\d+\s*</.test(bloc)) ignores.push(entete.slice(0, 60) || '(titre vide)');
      continue;
    }
    for (const rangee of bloc.split(/<tr[^>]*>/).slice(1)) {
      const cellules = rangee.split(/<td[^>]*>/).slice(1);
      if (cellules.length < 3) continue;
      const numTexte = texte(cellules[0]);
      if (!/^\d+$/.test(numTexte)) continue;
      const liens = [...rangee.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      lignes.push({
        categorie,
        num: Number(numTexte),
        parrain: texte(cellules[1]) || null,
        titre: texte(cellules[2]).replace(/\s*•.*$/, '').trim(),
        page: liens.find((l) => /^b\d+[ef]\.php$/.test(l)) || null,
        pdf: liens.find((l) => /^pdf\/b\d+\.pdf$/.test(l)) || null,
        amendements: liens.filter((l) => /^b\d+(cs|rs)\.pdf$/.test(l)),
        chapitre: (texte(rangee).match(/SM\s+\d{4},\s*c\.\s*\d+/) || [])[0] || null,
        pageLoi: liens.find((l) => /^\/laws\/statutes\//.test(l)) || null,
        formel: /FORMAL BILL|PROJET DE LOI DE FORME/i.test(rangee),
      });
    }
  }
  return { lignes, ignores };
}

/** « Hon. Mr. Wiebe Minister of Justice » → { nom, ministere } */
function lireParrain(brut) {
  const t = String(brut ?? '').trim();
  if (!t) return { nom: null, ministere: null };
  const m = t.match(/^(.*?)\s+((?:Minister|Ministre|Premier|Première ministre)\b.*)$/i);
  if (m && m[1]) return { nom: m[1].trim(), ministere: m[2].trim() };
  return { nom: t, ministere: null };
}

/**
 * La date de sanction, lue sur la page officielle de la loi (« (Assented to June 1, 2026) »).
 * Une seule lecture par projet sanctionné, et seulement pour ceux-là.
 */
async function dateDeSanction(cheminLoi) {
  if (!cheminLoi) return null;
  try {
    const html = await lire(cheminLoi);
    return dateAnglaise((texte(html).match(/Assented to[^)]*/i) || [])[0] || '');
  } catch (e) {
    if (e instanceof PageAbsente) return null;
    throw e;
  }
}

const TYPES = {
  gouvernement: { fr: 'Projet de loi du gouvernement', en: 'Government bill' },
  depute: { fr: 'Projet de loi de député·e', en: "Private member's bill" },
  prive: { fr: "Projet de loi d'intérêt privé", en: 'Private bill' },
};

const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const enClair = (iso) => { if (!iso) return null; const [a, m, j] = iso.split('-'); return `${+j === 1 ? '1er' : +j} ${MOIS_FR[+m - 1]} ${a}`; };
const enClairEn = (iso) => { if (!iso) return null; const [a, m, j] = iso.split('-'); return `${MOIS_EN[+m - 1]} ${+j}, ${a}`; };

/**
 * L'état du projet et la phrase qui l'explique. Chaque phrase dit d'où vient l'information — et,
 * quand l'étape est inconnue, le dit, au lieu de laisser un blanc qui se lirait comme « rien ne
 * s'est passé ».
 */
function statutEtNote(ligne, sanction, sessionEnCours) {
  const amende = ligne.amendements.length > 0;
  const plus = amende ? " Des amendements ont été adoptés avant l'adoption finale." : '';
  const plusEn = amende ? ' Amendments were adopted before final passage.' : '';

  if (ligne.chapitre) {
    const quand = sanction ? ` le ${enClair(sanction)}` : '';
    const quandEn = sanction ? ` on ${enClairEn(sanction)}` : '';
    return ['sanctionne',
      `Devenu loi${quand} (${ligne.chapitre}).${plus}`,
      `Became law${quandEn} (${ligne.chapitre}).${plusEn}`];
  }
  if (ligne.formel) {
    // L'Assemblée le classe elle-même « FORMAL BILL » dans son index. On ne dit que ce qu'on
    // observe : aucun texte publié, aucun numéro de chapitre. Statut à part, pour qu'il ne soit
    // compté ni parmi les projets en cours ni parmi ceux qui n'ont pas abouti.
    return ['formel',
      "Projet de loi de forme, déposé à l'ouverture de la session. L'Assemblée le classe « FORMAL BILL » : son texte n'est pas publié et il n'a pas reçu la sanction royale.",
      'Formal bill, introduced at the opening of the session. The Assembly lists it as a "FORMAL BILL": its text is not published and it has not received Royal Assent.'];
  }
  if (!sessionEnCours) {
    return ['laisse_de_cote',
      `N'a pas abouti : la session a pris fin sans que ce projet soit sanctionné.${plus}`,
      `Did not pass: the session ended without this bill receiving Royal Assent.${plusEn}`];
  }
  return ['encours',
    `Déposé pendant la session en cours.${plus} L'étape exacte n'est pas affichée ici : l'Assemblée `
      + "ne publie l'état daté des projets de loi que sur www.gov.mb.ca, dont le robots.txt nous interdit tout le site : il nomme ClaudeBot et anthropic-ai, les agents de ce site, parmi une quinzaine d'autres.",
    `Introduced during the current session.${plusEn} The exact stage is not shown here: the Assembly `
      + 'publishes dated bill status only on www.gov.mb.ca, whose robots.txt disallows the whole site to us by name: it lists ClaudeBot and anthropic-ai, the agents this site uses, among fifteen others.'];
}

// Ce que ce robot NE produit PAS et ne doit donc jamais effacer : les notes explicatives
// officielles, lues par scrapers/notes.js. Elles coûtent une requête par projet ; les reperdre
// à chaque rafraîchissement, c'est les relire pour rien et afficher un site plus pauvre entre-temps.
const A_CONSERVER = ['summary', 'summaryEn', 'summaryAiGenerated', 'summarySource',
  'summarySourceEn',
  // La marque « ce projet n'a pas de note explicative dans sa page » : sans elle, notes.js
  // relirait ces pages tous les jours sans jamais rien y trouver.
  'sansNote'];

/** Les champs conservés du fichier précédent, par id de projet. */
function dejaLu() {
  try {
    const garde = new Map();
    for (const b of JSON.parse(readFileSync(OUT_PATH, 'utf-8')).bills) {
      const g = {};
      for (const c of A_CONSERVER) if (b[c] !== undefined && b[c] !== null) g[c] = b[c];
      if (Object.keys(g).length) garde.set(b.id, g);
    }
    return garde;
  } catch {
    return new Map();   // premier passage, ou fichier illisible : rien à conserver.
  }
}

async function main() {
  const garde = dejaLu();
  const sessions = await sessionsDe(LEGISLATURE);
  const enCours = sessions[sessions.length - 1];
  console.log(`${LEGISLATURE}e législature : sessions ${sessions.join(', ')} (en cours : ${enCours})`);

  const bills = [];
  const ecarts = [];

  for (const ses of sessions) {
    const vEn = lireIndex(await lire(`/bills/${LEGISLATURE}-${ses}/index.php`));
    const vFr = lireIndex(await lire(`/bills/${LEGISLATURE}-${ses}/index.fr.php`));
    const en = vEn.lignes;
    const fr = vFr.lignes;
    for (const [langue, v] of [['anglais', vEn], ['français', vFr]]) {
      for (const titre of v.ignores) {
        ecarts.push(`session ${ses}, index ${langue} : tableau non reconnu, « ${titre} » — ses projets sont PERDUS`);
      }
    }
    const parNum = new Map(fr.map((l) => [l.num, l]));

    // Contrôle : les deux langues doivent décrire les mêmes projets. Un écart se dit, il ne se
    // corrige pas en silence.
    if (en.length !== fr.length) {
      ecarts.push(`session ${ses} : ${en.length} projets en anglais, ${fr.length} en français`);
    }

    for (const l of en) {
      const versionFr = parNum.get(l.num);
      const { nom, ministere } = lireParrain(l.parrain);
      const sanction = await dateDeSanction(l.pageLoi);
      const [status, note, noteEn] = statutEtNote(l, sanction, ses === enCours);

      bills.push({
        id: LEGISLATURE * 100000 + ses * 1000 + l.num,
        num: l.num,
        legislature: LEGISLATURE,
        introSession: ses,
        type: TYPES[l.categorie].fr,
        typeEn: TYPES[l.categorie].en,
        title: versionFr?.titre || l.titre,
        titleEn: l.titre,
        // Le Manitoba légifère dans les deux langues : les deux titres sont officiels.
        titleFrOfficiel: Boolean(versionFr?.titre),
        titleFrTraduit: false,
        status,
        // L'avancement chiffré de DQ (1 à 5) demande des étapes datées que l'Assemblée ne publie
        // pas ici. On ne devine pas une position sur la barre : null, et la page l'explique.
        step: status === 'sanctionne' ? 5 : null,
        etapesConnues: status === 'sanctionne',
        note,
        noteEn,
        presentedOn: null,
        lastActivity: sanction ?? null,
        dates: sanction ? { sanction } : {},
        loi: l.chapitre,
        loiUrl: l.pageLoi ? absolue(l.pageLoi) : null,
        amende: l.amendements.length > 0,
        amendementsUrl: l.amendements.map((a) => `${HOTE}/bills/${LEGISLATURE}-${ses}/${a}`),
        projetArgent: null,
        url: versionFr?.page ? `${HOTE}/bills/${LEGISLATURE}-${ses}/${versionFr.page}` : null,
        urlEn: l.page ? `${HOTE}/bills/${LEGISLATURE}-${ses}/${l.page}` : null,
        sponsor: nom,
        sponsorId: null,
        ministere,
        texteHtmlFr: null,
        texteHtmlEn: null,
        presentationPdfUrl: l.pdf ? `${HOTE}/bills/${LEGISLATURE}-${ses}/${l.pdf}` : null,
        formel: l.formel,
      });
    }
    console.log(`  session ${ses} : ${en.length} projets`);
  }

  for (const b of bills) Object.assign(b, garde.get(b.id) || {});
  const reportes = bills.filter((b) => garde.has(b.id)).length;

  bills.sort((a, b) => b.id - a.id);

  writeFileSync(OUT_PATH, JSON.stringify({
    source: `${HOTE}/bills/${LEGISLATURE}-${enCours}/index.php`,
    legislature: LEGISLATURE,
    sessionEnCours: enCours,
    scrapedAt: new Date().toISOString(),
    avis: "Seuls les documents publiés par l'Assemblée législative du Manitoba font foi. Les titres français et anglais sont officiels : le Manitoba légifère dans les deux langues. L'état de chaque projet est déduit de ce que l'index de l'Assemblée affiche — le chapitre des lois quand il est sanctionné — et non d'un relevé d'étapes : celui-ci n'est publié que sur www.gov.mb.ca, dont le robots.txt nous interdit tout le site : il nomme ClaudeBot et anthropic-ai, les agents de ce site, parmi une quinzaine d'autres.",
    count: bills.length,
    bills,
  }, null, 2) + '\n');

  const compte = (s) => bills.filter((b) => b.status === s).length;
  console.log(`\n${bills.length} projets écrits dans ${OUT_PATH}`);
  console.log(`  devenus loi ${compte('sanctionne')} · en cours ${compte('encours')} · n'ont pas abouti ${compte('laisse_de_cote')} · de forme ${compte('formel')}`);
  console.log(`  notes explicatives conservées du passage précédent : ${reportes}`);
  const manque = (f, quoi) => {
    const liste = bills.filter(f);
    if (liste.length) {
      const cles = liste.slice(0, 12).map((b) => cleProjet(b.legislature, b.introSession, b.num)).join(', ');
      console.log(`  ⚠ ${liste.length} sans ${quoi} : ${cles}${liste.length > 12 ? '…' : ''}`);
    }
  };
  manque((b) => !b.titleFrOfficiel && !b.formel, 'titre français officiel');
  manque((b) => !b.urlEn && !b.formel, 'texte anglais');
  manque((b) => !b.url && !b.formel, 'texte français');
  manque((b) => b.loi && !b.dates.sanction, 'date de sanction lue');
  for (const e of ecarts) console.log(`  ⚠ ${e}`);
}

main().catch((e) => { console.error(`ÉCHEC : ${e.message}`); process.exit(1); });
