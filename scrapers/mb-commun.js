// Ce que les scrapers du Manitoba partagent (repris de ceux de l'Alberta, 4 déc. 2026).
//
// Règle n° 1 : jamais de donnée inventée, jamais de protection contournée. Le robot se présente
// pour ce qu'il est (USER_AGENT). Un 403, un 404 ou un défi anti-robot est une réponse : lire()
// lève une erreur, le scraper s'arrête sans écrire et les données de la veille restent.
//
// ───────────────────────────────────────────────────────────────────────────────────────────
// DEUX DOMAINES, DEUX RÉPONSES OPPOSÉES — c'est toute l'architecture de ce site.
//
//   web2.gov.mb.ca      Pas de robots.txt (il répond par une redirection vers une page 404).
//                       Aucune règle, donc rien d'interdit. C'est l'Assemblée qui y publie les
//                       projets de loi, leurs textes bilingues et les lois sanctionnées. ✅
//
//   www.gov.mb.ca       Son robots.txt nomme ClaudeBot, anthropic-ai, Claude-Web, GPTBot,
//   = manitoba.ca       ChatGPT-User, CCBot, PerplexityBot, Scrapy… et leur répond
//                       « Disallow: / ». Relu le 4 déc. 2026, inchangé depuis le 19 sept.
//                       On le traite comme un refus pour tout le site, et pas seulement pour
//                       le robot nommé. ⛔ JAMAIS LU.
//
// Ce que ce refus nous coûte, et qu'il faut dire au lecteur plutôt que de le combler : l'état
// daté des projets de loi de la session EN COURS (billstatus.pdf), le Hansard et ses votes
// nominatifs, les fiches de député·e·s, le Conseil des ministres, le calendrier des séances et
// les pétitions. Martin a tranché le 4 déc. 2026 : on bâtit sur web2 seulement.
//
// LE PIÈGE QUI A DÉJÀ MORDU (19 sept. 2026) : une page absente de web2 ne répond pas 404.
// Elle répond 302 vers https://www.manitoba.ca/404.html, qui répond 200 avec l'accueil du
// Manitoba. Un fetch ordinaire suit la redirection et rapporte une page pleine, en 200, venue
// du domaine interdit. C'est ainsi que b201f.php et b202e.php ont été « lus » le 19 sept. 2026 —
// depuis, l'Assemblée les a publiées. Un trou d'aujourd'hui se referme demain : on vérifie à
// chaque passage, on ne code jamais la liste des manquants.
// D'où les deux garde-fous ci-dessous, qui ne peuvent pas être oubliés par distraction :
//   1. redirect: 'manual' — une redirection n'est jamais suivie ; un 3xx veut dire « absent ».
//   2. une liste blanche d'hôtes — toute adresse hors de web2.gov.mb.ca est refusée dans le
//      code, avant la requête, même si un lien de la page nous y envoie.
// ───────────────────────────────────────────────────────────────────────────────────────────

import { load } from 'cheerio';

export const USER_AGENT =
  'dossier-manitoba-scraper/0.1 (projet citoyen independant; +https://github.com/GrandFFormat/dossiermanitoba)';
export const HOTE = 'https://web2.gov.mb.ca';
const DELAI_MS = 5_000;

/** Les seuls hôtes que ce site lit automatiquement. Tout le reste est refusé par le code. */
export const HOTES_PERMIS = new Set(['web2.gov.mb.ca']);

/**
 * Les hôtes dont le robots.txt nous refuse, nommés ici pour que le message d'erreur explique
 * POURQUOI on s'arrête, au lieu de laisser croire à une panne.
 */
const HOTES_REFUSES = new Map([
  ['www.gov.mb.ca', 'robots.txt : Disallow: / pour ClaudeBot et anthropic-ai'],
  ['gov.mb.ca', 'robots.txt : Disallow: / pour ClaudeBot et anthropic-ai'],
  ['www.manitoba.ca', 'même site que www.gov.mb.ca, même robots.txt'],
  ['manitoba.ca', 'même site que www.gov.mb.ca, même robots.txt'],
  ['news.gov.mb.ca', 'sous-domaine de gov.mb.ca, sans robots.txt à lui'],
]);

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
let derniere = 0;
let file = Promise.resolve();

// --- Le garde-fou robots.txt ----------------------------------------------------------------
// Lu une fois par origine, avant la première page. Une redirection n'est pas un robots.txt :
// web2 répond 302 vers la page 404 du domaine interdit, donc « aucune règle », pas « tout permis
// d'après une page d'accueil ».
const robots = new Map();   // origine → { interdits: [préfixes], delai }
async function reglesDe(origine) {
  if (robots.has(origine)) return robots.get(origine);
  const regles = { interdits: [], delai: DELAI_MS };
  const res = await fetch(`${origine}/robots.txt`, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'manual',
  });
  if (res.status >= 200 && res.status < 300) {
    let pourNous = false;
    for (const brut of (await res.text()).split(/\r?\n/)) {
      const ligne = brut.replace(/#.*/, '').trim();
      const [cle, ...reste] = ligne.split(':');
      const val = reste.join(':').trim();
      if (/^user-agent$/i.test(cle)) pourNous = val === '*' || /dossier/i.test(val);
      else if (pourNous && /^disallow$/i.test(cle) && val) regles.interdits.push(val);
      else if (pourNous && /^crawl-delay$/i.test(cle) && Number(val)) {
        regles.delai = Math.max(DELAI_MS, Number(val) * 1000);
      }
    }
  }
  robots.set(origine, regles);
  return regles;
}

function interdit(regles, chemin) {
  return regles.interdits.some((motif) => {
    const re = new RegExp('^' + motif.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    return re.test(chemin);
  });
}

/** Erreur levée quand la page demandée n'existe pas (404, ou la redirection qui en tient lieu). */
export class PageAbsente extends Error {
  constructor(url, detail) {
    super(`${url} : page absente (${detail})`);
    this.name = 'PageAbsente';
    this.absente = true;
  }
}

/** Une page dont le texte arrive abîmé. lire() la redemande une fois, puis abandonne. */
export class PageIllisible extends Error {}

/**
 * Les octets d'une page, en texte. Lève PageIllisible plutôt que de rendre des accents brisés.
 *
 * Le 28 déc. 2026, l'index français de la session 43-2 est revenu avec « dÃ©putÃ©s ». Le tableau
 * des député·e·s a été perdu, et les titres de l'autre tableau comptaient comme bons : le
 * garde-fou de refresh.js compte les titres, il ne les lit pas. On s'arrête donc ici.
 */
export function decoder(octets, contentType = '') {
  const debut = octets.subarray(0, 4000).toString('latin1');
  const trouve = (s) => (s.match(/charset=\s*["']?([\w-]+)/i) || [])[1];
  const entete = trouve(contentType);
  const declare = (entete || trouve(debut) || 'utf-8').toLowerCase();
  let html;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(octets);
  } catch {
    // L'en-tête HTTP promet de l'UTF-8 et les octets n'en sont pas : la réponse est abîmée.
    if (entete && /^utf-?8$/.test(declare)) throw new PageIllisible('annoncée en UTF-8, mais les octets n’en sont pas');
    html = new TextDecoder('windows-1252').decode(octets);
  }
  // « Ã© », « â€™ » : de l'UTF-8 lu en windows-1252, par nous ou déjà par le serveur.
  if (/Ã[\u0080-\u00BF]|â€/.test(html)) throw new PageIllisible('accents brisés (« Ã© » pour « é »)');
  return html;
}

/**
 * Lit une adresse de web2.gov.mb.ca, en file, au rythme demandé.
 *
 * @param {string} chemin   chemin absolu sur web2.gov.mb.ca, ou adresse complète
 * @param {{ binaire?: boolean }} options
 * @throws {PageAbsente}    la page n'existe pas (3xx ou 404) — au scraper de décider quoi faire
 * @throws {PageIllisible}  texte abîmé, même après une relecture
 * @throws {Error}          hôte refusé, robots.txt, défi anti-robot, panne
 */
export function lire(chemin, options = {}) {
  const url = new URL(chemin.startsWith('http') ? chemin : HOTE + chemin);

  // Garde-fou 1 : la liste blanche, AVANT toute requête.
  if (!HOTES_PERMIS.has(url.host)) {
    const raison = HOTES_REFUSES.get(url.host);
    throw new Error(
      raison
        ? `${url} : on ne lit pas ${url.host} — ${raison}. Voir l'en-tête de mb-commun.js.`
        : `${url} : ${url.host} n'est pas dans HOTES_PERMIS — on ne lit que web2.gov.mb.ca.`,
    );
  }

  const telecharger = async (relecture) => {
    const regles = await reglesDe(url.origin);
    if (interdit(regles, url.pathname + url.search)) {
      throw new Error(`${url} : interdit par le robots.txt de ${url.host} — on ne le lit pas`);
    }
    const attente = regles.delai - (Date.now() - derniere);
    if (attente > 0) await dormir(attente);

    let res;
    for (let essai = 1; ; essai++) {
      derniere = Date.now();
      try {
        // Garde-fou 2 : jamais de redirection suivie. Une page absente de web2 renvoie 302 vers
        // www.manitoba.ca/404.html, qui répond 200 : la suivre ferait entrer le domaine interdit
        // dans nos données, sous un code de succès.
        res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'manual' });
        break;
      } catch (e) {
        if (essai > 1) throw new Error(`${url} : ${e.message}`);
        await dormir(regles.delai);   // une seule reprise, pour une panne réseau passagère
      }
    }

    if (res.status >= 300 && res.status < 400) {
      throw new PageAbsente(url, `HTTP ${res.status} vers ${res.headers.get('location') || '?'}`);
    }
    if (res.status === 404) throw new PageAbsente(url, 'HTTP 404');

    const octets = Buffer.from(await res.arrayBuffer());
    const debut = octets.subarray(0, 4000).toString('latin1');
    const defi = Boolean(res.headers.get('cf-mitigated'))
      || /Just a moment\.\.\.|cf-chl|challenge-platform|Attention Required/i.test(debut);
    if (!res.ok || defi) {
      throw new Error(`${url} : HTTP ${res.status}${defi ? ' (défi anti-robot — on ne le contourne pas)' : ''}`);
    }

    if (options.binaire) return octets;

    // L'ENCODAGE, ET POURQUOI ON NE CROIT PAS LA PAGE SUR PAROLE.
    //
    // index.fr.php se contredit : l'en-tête HTTP annonce « charset=UTF-8 », la balise de la page
    // annonce « ISO-8859-1 », et les octets sont bel et bien de l'UTF-8 (« députés » = 64 c3 a9
    // 70 75 74 c3 a9 73). Croire la balise donne « dÃ©putÃ©s » — et c'est ainsi que le premier
    // passage a perdu un tableau entier de l'index français : le titre ne correspondait plus au
    // motif, le bloc était sauté, et 121 projets se retrouvaient sans titre français.
    //
    // La règle HTML dit que l'en-tête HTTP prime sur la balise. On la suit, et on ne regarde la
    // balise que si l'en-tête ne déclare rien.
    //
    // Et on ne décode JAMAIS en « latin1 » de Node : cet encodage mappe les octets 0x80–0x9F sur
    // des caractères de contrôle. Une page qui se dit ISO-8859-1 est presque toujours du
    // windows-1252, où ces mêmes octets portent ’ “ ” — œ. En latin1 ils disparaissent du texte.
    // D'où l'ordre : UTF-8 STRICT (qui échoue franchement si ce n'en est pas), puis windows-1252.
    //
    // Le repli ne vaut que si l'en-tête HTTP n'annonce pas l'UTF-8. Voir decoder().
    try {
      return decoder(octets, res.headers.get('content-type') || '');
    } catch (e) {
      if (!(e instanceof PageIllisible)) throw e;
      if (relecture) throw new PageIllisible(`${url} : ${e.message}, deux fois de suite`);
      console.log(`  ⚠ ${url} : ${e.message} — on la redemande une fois`);
      return telecharger(true);
    }
  };
  const tache = file.then(() => telecharger(false));
  file = tache.catch(() => {});
  return tache;
}

export const lirePage = async (chemin) => load(await lire(chemin));

/**
 * Vrai seulement si la page est bien une page de projet de loi de web2.
 *
 * Deuxième filet contre le piège de la redirection : même si un jour web2 servait l'accueil du
 * Manitoba en 200 sans redirection, l'absence de ce marqueur l'écarterait. On ne garde une page
 * que si elle porte la marque que l'Assemblée met autour du texte.
 */
export const estPageDeProjet = (html) => String(html ?? '').includes('<!-- Bill content -->');

/** Le corps d'une page de projet de loi, entre les marqueurs de l'Assemblée. */
export function corpsDeProjet(html) {
  if (!estPageDeProjet(html)) return null;
  return String(html).split('<!-- Bill content -->')[1].split('<!--end content-->')[0];
}

/** Texte lisible d'un bout de HTML : une seule espace, entités résolues. */
export function texte(html) {
  return String(html ?? '')
    // Les commentaires HTML D'ABORD. Sur la page française du projet 31 (43-3), toute la note
    // explicative ANGLAISE est enfermée dans un <!-- … --> au-dessus de la française : sans cette
    // ligne, les deux se suivaient dans le même résumé, et la carte française s'ouvrait en anglais.
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<sup>([\s\S]*?)<\/sup>/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&bull;/g, '•')
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    // Un titre de loi en italique laisse un blanc avant le point ou la virgule qui le suit :
    // « apportées à la <i>Loi</i>. » devenait « apportées à la Loi . ». On le reprend.
    // Le point-virgule, les deux-points, le point d'exclamation et le point d'interrogation
    // gardent le leur : en français, cette espace est correcte.
    .replace(/ +([.,])/g, '$1')
    .trim();
}

export const absolue = (href) => {
  const h = String(href ?? '').trim();
  if (!h) return null;
  if (h.startsWith('//')) return 'https:' + h;
  if (h.startsWith('http')) return h;
  return HOTE + (h.startsWith('/') ? '' : '/') + h;
};

const MOIS_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/**
 * Les dates de l'Assemblée du Manitoba, en anglais : « June 1, 2026 », « Nov. 18, 2025 ».
 * On ne lit les dates que sur les pages anglaises : la page française écrit « 1er juin 2026 »,
 * et deviner un format coûte plus cher que de lire la bonne page.
 */
export function dateAnglaise(s) {
  const m = String(s ?? '').match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (!m) return null;
  const mois = MOIS_EN[m[1].slice(0, 3).toLowerCase()];
  if (!mois) return null;
  const jour = +m[2];
  if (jour < 1 || jour > 31) return null;
  return `${m[3]}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

/**
 * La clé d'un projet de loi : législature, session ET numéro.
 *
 * Au Manitoba les numéros repartent à 1 à chaque session (le projet 2 de la 43-3 n'a rien à voir
 * avec le projet 2 de la 43-4). Toute jointure faite sur le numéro seul produirait des données
 * fausses mais plausibles — c'est le piège que le guide nomme comme le plus coûteux.
 */
export const cleProjet = (legislature, session, numero) => `${numero}-${legislature}-${session}`;
