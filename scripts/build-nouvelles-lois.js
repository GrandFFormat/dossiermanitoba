// LES NOUVELLES LOIS, MOIS PAR MOIS — /nouvelles-lois (onglet « Loi + »). Repris de DossierQuébec et
// DossierBC (14 déc. 2026, Martin : « fais pareil sur les autres sites dossier »).
//
// data/nouvelles-lois.json est tenu À LA MAIN, à partir du texte ADOPTÉ de chaque loi (champ `source`),
// jamais du projet tel que présenté s'il a été amendé. Une loi sanctionnée n'est pas toujours en vigueur :
// chaque loi porte ses `etapes`, une date par morceau. `date: null` = « par proclamation » ou « par
// règlement » : on n'affirme jamais qu'une proclamation a eu lieu sans l'avoir lue. Ces étapes ne font
// donc jamais dire « pas encore en vigueur » à une boîte qui n'a qu'elles. Le statut se calcule ICI, à
// chaque build.
import { readFileSync } from 'node:fs';

const CONFIG = {"fuseau":"America/Winnipeg","source":{"fr":"le gouvernement du Manitoba (web2.gov.mb.ca)","en":"the Government of Manitoba (web2.gov.mb.ca)"}};

const MOIS = { fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const STATUTS = {
  vert: ['En vigueur', 'In force'], jaune: ['En vigueur en partie', 'Partly in force'],
  gris: ['Pas encore en vigueur', 'Not yet in force'], gouvernement: ['Date fixée par le gouvernement', 'Date set by the government'],
};
const h = (x) => String(x ?? '').replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0').replace(/ (?=[:;»$?!])/g, '\u00a0').replace(/« /g, '«\u00a0').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const deux = (fr, en) => `<span class="fr-txt" lang="fr">${fr}</span><span class="en-txt" lang="en">${en}</span>`;
const date = (iso, l) => {
  const [a, m, j] = iso.split('-').map(Number);
  return l === 'fr' ? `${j === 1 ? '1er' : j} ${MOIS.fr[m - 1]} ${a}` : `${MOIS.en[m - 1]} ${j}, ${a}`;
};
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.fuseau }).format(new Date());
const chap = (l, lang) => (typeof l.chapitre === 'object' && l.chapitre ? l.chapitre[lang] : l.chapitre) || '';

function quand(e, jour) {
  const dit = (l) => {
    const d = e.date && date(e.date, l);
    const debut = !e.date ? (l === 'fr' ? 'Date à venir' : 'Date to come')
      : e.date <= jour ? (l === 'fr' ? `Depuis le ${d}` : `Since ${d}`)
      : (l === 'fr' ? `Le ${d}` : `On ${d}`);
    return `<b>${debut}</b>${e[l] ? `${l === 'fr' ? ' ' : ''}: ${h(e[l])}` : ''}`;
  };
  return `<li class="${e.date && e.date <= jour ? 'nl-fait' : 'nl-avenir'}">${deux(dit('fr'), dit('en'))}</li>`;
}
function statut(l, jour) {
  const faites = l.etapes.filter((e) => e.date && e.date <= jour).length;
  if (faites === l.etapes.length) return 'vert';
  if (faites) return 'jaune';
  return l.etapes.every((e) => !e.date) ? 'gouvernement' : 'gris';
}

function carte(l, b, jour) {
  const s = statut(l, jour);
  const slug = b ? `${b.num}-${b.legislature}-${b.introSession}` : null;
  const lien = (url, fr, en) => `<a href="${url}" target="_blank" rel="noopener">${deux(`${h(fr)} ↗`, `${h(en)} ↗`)}</a>`;
  const fr = chap(l, 'fr'), en = chap(l, 'en');
  return `      <article class="nl-carte nl-${s}" id="loi-${String(l.num).toLowerCase()}">
        <p class="nl-meta"><span class="nl-statut">${deux(...STATUTS[s])}</span>${l.prive ? `<span class="nl-prive">${deux('Loi d’intérêt privé', 'Private Act')}</span>` : ''}</p>
        <h3>${deux(h(l.fr.titre), h(l.en.titre))}</h3>
        <p>${deux(h(l.fr.texte), h(l.en.texte))}</p>
        <ul class="nl-quand">${l.etapes.map((e) => quand(e, jour)).join('')}</ul>
        <p class="nl-liens">${slug ? `<a class="nl-fiche" href="/projets-de-loi/${slug}">${deux(`Projet de loi ${h(l.num)} →`, `Bill ${h(l.num)} →`)}</a>` : ''}${l.source ? lien(l.source, 'Le texte officiel', 'The official text') : ''}${(l.sources || []).map((x) => lien(x.url, x.fr, x.en)).join('')}</p>
        <p class="nl-sanction">${deux(`Sanctionnée le ${date(l.sanction, 'fr')}${fr ? ` · ${h(fr)}` : ''}`, `Royal Assent on ${date(l.sanction, 'en')}${en ? ` · ${h(en)}` : ''}`)}</p>
      </article>`;
}
// LES SUJETS. Sept groupes, faits à la main en lisant le titre de chaque projet : chacun
// est rangé d'après LA LOI QU'IL MODIFIE, pas d'après ce qu'on devine de son intention.
// Ce classement est le nôtre, pas celui de l'Assemblée, et la page le dit. Un numéro absent
// de la liste sort sans sujet et garde le gris : on n'invente pas un groupe pour le remplir.
const SUJETS = {
  justice: { nums: [3, 6, 200, 204], fr: 'Justice et sécurité', en: 'Justice and safety' },
  logement: { nums: [5, 209], fr: 'Logement et bâtiment', en: 'Housing and buildings' },
  route: { nums: [205, 210, 216, 217, 218, 225], fr: 'Route et transport', en: 'Roads and transport' },
  sante: { nums: [7, 208, 213, 219, 220], fr: 'Santé et travail', en: 'Health and work' },
  argent: { nums: [201, 211, 214, 215, 222, 223], fr: 'Argent public et démocratie', en: 'Public money and democracy' },
  dates: { nums: [206, 207, 224, 226, 227, 228], fr: 'Journées commémoratives', en: 'Commemorative days' },
  terre: { nums: [2, 4, 212, 221], fr: 'Terre, énergie et recherche', en: 'Land, energy and research' },
};
function sujet(num) {
  const n = Number(num);
  for (const [cle, v] of Object.entries(SUJETS)) if (v.nums.includes(n)) return { cle, ...v };
  return null;
}

// Les résumés en langage clair ne sont pas dans data/site/bills.json : ils vivent à part,
// dans data/bills-resumes-{fr,en}.json, indexés par id de projet, et sont déjà du HTML de
// liste fabriqué par nous. On les reprend tels quels. Pas de résumé = rien ne sort.
// Les deux langues passent par des <div> : un <ul> dans un <span> n'est pas du HTML valide.
const deuxBloc = (fr, en) => `<div class="fr-txt" lang="fr">${fr}</div><div class="en-txt" lang="en">${en}</div>`;
const RESUMES = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
const RES_FR = RESUMES('data/bills-resumes-fr.json'), RES_EN = RESUMES('data/bills-resumes-en.json');
function puces(id) {
  const a = String(RES_FR[id] || '').trim(), b = String(RES_EN[id] || '').trim();
  if (!a && !b) return '';
  return deuxBloc(a, b);
}

// LES PROJETS À L'ÉTUDE — un dépliant FERMÉ, posé juste au-dessus du premier mois (Martin,
// 15 déc. 2026). Ouvert, 33 boîtes faisaient onze rangées avant « Octobre 2026 », et sur un
// téléphone autant d'écrans : la page sert d'abord à voir ce qui a changé. Un projet déposé dont on ignore l'étape n'a pas de mois de sanction et n'a rien
// changé : il ne peut pas vivre dans la liste par mois. Il vit au-dessus, en boîte grise à
// contour POINTILLÉ — le gris plein, plus bas, veut déjà dire « pas encore en vigueur »,
// et deux gris identiques pour deux choses différentes sur la même page serait un piège.
// Le bloc disparaît tout seul quand aucun projet n'est dans ce cas.
function aLEtude(bills) {
  const liste = (bills || [])
    .filter((b) => b.status === 'encours' && (b.step === null || b.step === undefined))
    .sort((a, b) => String(a.num).localeCompare(String(b.num), 'en', { numeric: true }));
  if (!liste.length) return '';
  const n = liste.length;
  return `    <details class="nl-etude">
      <summary class="nl-etude-h">${deux(`${n} projets à l'étude — rien n'a encore changé`, `${n} bills under study — nothing has changed yet`)}</summary>
      <p class="nl-etude-note">${deux(
        "Déposés à l'Assemblée, pas encore adoptés. L'étape exacte de chacun est inconnue : l'Assemblée ne publie l'état daté des projets que sur un site fermé à nos outils. Les lois qui suivent, elles, sont sanctionnées.",
        'Introduced in the Assembly, not yet passed. The exact stage of each one is unknown: the Assembly publishes dated bill status only on a site closed to our tools. The laws below have received Royal Assent.')}</p>
      <p class="nl-etude-note nl-etude-note2">${deux(
        'Les couleurs regroupent les projets par sujet, selon la loi que chacun modifie. Ce classement est le nôtre, pas celui de l’Assemblée.',
        'The colours group the bills by subject, based on the act each one amends. This grouping is ours, not the Assembly’s.')}</p>
      <div class="nl-etude-liste">
${liste.map((b) => {
      const fiche = `/projets-de-loi/${b.num}-${b.legislature}-${b.introSession}`;
      const su = sujet(b.num);
      return `        <details class="nl-etude-carte${su ? ` th-${su.cle}` : ''}" name="nl-etude-projet">
          <summary>
            <span class="nl-etude-num">${deux(`Projet de loi ${h(b.num)}`, `Bill ${h(b.num)}`)}${
              su ? `<span class="nl-etude-sujet">${deux(h(su.fr), h(su.en))}</span>` : ''}</span>
            ${(() => {
              // « En bref » (22 déc. 2026) : la phrase claire prend la place du titre dans la
              // boîte, comme sur la carte du projet. Le titre officiel est au-dessus, en petit (23 déc. 2026).
              // Un projet sans phrase, faute de note explicative, garde son titre seul : on
              // n’invente rien à partir d’un titre.
              // Le Manitoba est bilingue officiel : les deux titres sont des titres officiels,
              // sauf un projet sur 271 qui n’existe qu’en anglais (titreFrOfficiel faux).
              const fr = b.enBref && b.enBref.fr, en = b.enBref && b.enBref.en;
              if (!fr && !en) return `<span class="nl-etude-nom">${deux(h(b.title), h(b.titleEn || b.title))}</span>`;
              return `<span class="nl-etude-titre-off">${deux(
                    `${h(b.title)}${b.titreFrOfficiel === false ? ' <span class="sur-titre-langue">(titre officiel, en anglais)</span>' : ''}`,
                    `${h(b.titleEn || b.title)}`)}</span>`
                + `<span class="nl-etude-nom">${deux(h(fr || b.title), h(en || b.titleEn || b.title))}</span>`;
            })()}
          </summary>
          <div class="nl-etude-corps">
            ${puces(b.id)}
            <p class="nl-etude-src">${deux(
              `Source : ${h(b.summarySource || "note explicative officielle de l'Assemblée")}.`,
              `Source: ${h(b.summarySourceEn || b.summarySource || 'official explanatory note from the Assembly')}.`)}</p>
            <p class="nl-etude-lien"><a href="${fiche}">${deux('Voir la fiche complète →', 'See the full page →')}</a></p>
          </div>
        </details>`;
    }).join('\n')}
      </div>
    </details>
`;
}

// Rend le HTML posé par le repère <!--PRERENDU:nouvellesLois--> de gabarit.html.
export function nouvellesLois(bills) {
  const { lois, verifieLe } = JSON.parse(readFileSync('data/nouvelles-lois.json', 'utf8'));
  const jour = aujourdhui();
  const triees = [...lois].sort((a, b) => (a.sanction < b.sanction ? 1 : a.sanction > b.sanction ? -1 : String(b.num).localeCompare(String(a.num), 'en', { numeric: true })));
  // Le projet de loi de chaque loi : même numéro ET même année de sanction. Un numéro revient d'une
  // session à l'autre ; l'année se lit dans la note du projet, jamais écrite en dur (22 déc. 2026).
  const cleLoi = (num, annee) => `${annee}|${String(num).toLowerCase()}`;
  const anneeDe = (b) => ((b.note || '').match(/\b20\d\d\b/) || [''])[0];
  const sanctionnes = bills.filter((b) => b.status === 'sanctionne' && anneeDe(b));
  const parNum = new Map(sanctionnes.map((b) => [cleLoi(b.num, anneeDe(b)), b]));
  const connues = new Set(lois.map((l) => cleLoi(l.num, l.sanction.slice(0, 4))));
  // Une loi sanctionnée absente du fichier : on avertit, à partir de la première année qu'il couvre.
  const depuis = lois.map((l) => l.sanction.slice(0, 4)).sort()[0] ?? jour.slice(0, 4);
  for (const b of sanctionnes) if (anneeDe(b) >= depuis && !connues.has(cleLoi(b.num, anneeDe(b)))) console.warn(`⚠ nouvelles lois : le projet de loi ${b.num} (${b.note}) manque dans data/nouvelles-lois.json`);

  const mois = [...new Set(triees.map((l) => l.sanction.slice(0, 7)))];
  const nom = (m, l) => MOIS[l][Number(m.slice(5)) - 1];
  const ancre = (m) => `${MOIS.en[Number(m.slice(5)) - 1].toLowerCase()}-${m.slice(0, 4)}`;
  const maj = (x) => x[0].toUpperCase() + x.slice(1);
  const compte = { vert: 0, jaune: 0, gouvernement: 0, gris: 0 };
  for (const l of triees) compte[statut(l, jour)]++;
  return `<p class="nl-compte">${Object.entries(compte).filter(([, n]) => n).map(([s, n]) => `<span class="nl-${s}"><b>${n}</b> ${deux(STATUTS[s][0].toLowerCase(), STATUTS[s][1].toLowerCase())}</span>`).join('')}</p>
    <nav class="nl-mois" aria-label="Mois / Months">${mois.map((m) => `<a href="#${ancre(m)}">${deux(`${maj(nom(m, 'fr'))} ${m.slice(0, 4)}`, `${nom(m, 'en')} ${m.slice(0, 4)}`)} <small>${triees.filter((l) => l.sanction.startsWith(m)).length}</small></a>`).join('')}</nav>
${aLEtude(bills)}${mois.map((m) => `    <h2 class="nl-titre" id="${ancre(m)}">${deux(`${maj(nom(m, 'fr'))} ${m.slice(0, 4)}`, `${nom(m, 'en')} ${m.slice(0, 4)}`)}</h2>
    <div class="nl-liste">
${triees.filter((l) => l.sanction.startsWith(m)).map((l) => carte(l, parNum.get(cleLoi(l.num, l.sanction.slice(0, 4))), jour)).join('\n')}
    </div>`).join('\n')}
    <p class="regles-suite">${deux(
    `Sources : le texte adopté de chaque loi, publié par ${CONFIG.source.fr}, lu le ${date(verifieLe, 'fr')}. « Date à venir » : la loi laisse au gouvernement le soin de fixer la date, par proclamation ou par règlement. Nous ne l’affirmons qu’après l’avoir lue dans une source officielle. Les résumés sont rédigés par une IA. Le texte officiel fait toujours foi.`,
    `Sources: the text of each Act as passed, published by ${CONFIG.source.en}, read on ${date(verifieLe, 'en')}. “Date to come”: the Act lets the government set the date, by proclamation or by regulation. We only state it once we have read it in an official source. Summaries are written by an AI. The official text always prevails.`)}</p>`;
}
