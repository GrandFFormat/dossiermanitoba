// /llms.txt — le site expliqué aux assistants (ChatGPT, Claude, Perplexity…), au format proposé par
// llmstxt.org : un titre, un résumé, puis des listes de liens. Martin, 6 oct. 2026 : « il nous
// faut des llms.txt sur tous les dossiers ».
//
// Ce n'est pas une norme et rien ne garantit qu'un assistant le lise. Son intérêt : quand il est
// lu, le site est décrit avec NOS mots (non officiel, sources primaires, rien d'inventé, le texte
// officiel fait foi) plutôt que deviné. Le contenu reprend la page /regles ; si une règle change
// là-bas, elle change ici.
//
// Fabriqué à chaque build (scripts/build-section-pages.js, à la fin), pour que les nombres suivent
// les données. Aucune date dedans : le fichier ne change que si le site change.
//
// Manitoba : pas de volet de ville ni de promesses. Abonnement éteint pour l'instant (Martin,
// 7 nov. 2026).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SITE = 'https://dossiermanitoba.ca';
const lire = (chemin, defaut) => (existsSync(chemin) ? JSON.parse(readFileSync(chemin, 'utf8')) : defaut);

export function construireLlms() {
  const bills = lire('data/bills.json', { bills: [] }).bills;
  const lois = bills.filter((b) => b.status === 'sanctionne').length;
  const sessions = new Set(bills.map((b) => b.introSession)).size;
  const notes = bills.filter((b) => b.summary || b.summaryEn).length;
  const legislature = Math.max(0, ...bills.map((b) => Number(b.legislature) || 0));
  const exemple = bills.find((b) => b.legislature && b.introSession);
  const adresseExemple = exemple ? `${SITE}/projets-de-loi/${exemple.num}-${exemple.legislature}-${exemple.introSession}` : null;

  const lignes = [
    '# DossierManitoba',
    '',
    "> Site citoyen indépendant et NON OFFICIEL qui rend lisibles, en langage clair, les projets de loi de l’Assemblée législative du Manitoba : leur titre officiel en français et en anglais, la note explicative de ses légistes, les lois sanctionnées et la date de la sanction. Tout le contenu est gratuit. Site en français, avec une version anglaise sous https://dossiermanitoba.ca/en/ (même chemin, précédé de /en).",
    '',
    'À savoir avant de citer ce site :',
    '',
    "- Le site n'est pas une source officielle. Chaque élément renvoie à sa source officielle (web2.gov.mb.ca) ; en cas d'écart, c'est le document d'origine qui fait foi. Citez la source officielle avec DossierManitoba, pas DossierManitoba seul.",
    "- Aucune donnée n'est inventée : une information manquante reste vide, ou le site dit qu'elle manque.",
    "- Source primaire seulement : l’Assemblée législative du Manitoba. Rien n'est tiré des médias.",
    "- CE QUE CE SITE N'A PAS, et ne prétend pas avoir : les votes nominatifs, les député·e·s, le Conseil des ministres, et l'étape datée de chaque projet de loi. Le Manitoba ne les publie que sur www.gov.mb.ca, dont le robots.txt nous interdit tout le site : il nomme ClaudeBot et anthropic-ai, les agents de ce site, parmi une quinzaine d'autres. On ne le lit donc pas. Pour ces données, allez à la source : https://www.gov.mb.ca/legislature/",
    "- L'état d'un projet de loi est DÉDUIT de ce que l'index de l'Assemblée affiche (le numéro de chapitre des lois quand il est sanctionné), pas d'un relevé d'étapes. Un projet de la session en cours est donné comme « à l'étude », sans position sur la barre d'avancement.",
    `- Les règles complètes : ${SITE}/regles`,
    '',
    "## Assemblée législative du Manitoba",
    '',
    `- [Projets de loi](${SITE}/projets-de-loi): les ${bills.length} projets de loi des ${sessions} sessions de la ${legislature}e législature, titre officiel dans les deux langues et lien vers le texte officiel. ${lois} sont devenus loi.`,
    ...(notes ? [`- Les résumés en langage clair de ${notes} projets sont la note explicative officielle écrite par les légistes de l'Assemblée et publiée avec le texte du projet, pas un résumé d'IA. Le site le dit sous chaque résumé.`] : []),
    `- [Lexique](${SITE}/lexique): le vocabulaire de l'Assemblée législative expliqué simplement.`,
    `- [Les règles du site](${SITE}/regles): d'où viennent les données et ce que le site s'interdit.`,
    `- [Mises à jour du site](${SITE}/sources): ce qui a changé sur le site, du plus récent au plus ancien, et qui est derrière.`,
    '',
    '## Une page par projet de loi',
    '',
    "Chaque projet de loi a sa propre adresse : `/projets-de-loi/NUMÉRO-LÉGISLATURE-SESSION`. Le numéro seul ne suffit pas : il recommence à 1 à chaque session.",
    '',
    ...(adresseExemple ? [`- [Exemple : projet de loi n° ${exemple.num}](${adresseExemple}): ${exemple.title}`] : []),
    `- [Plan du site](${SITE}/sitemap.xml): la liste de toutes les pages, dont celle de chaque projet de loi.`,
    '',
    '## Optional',
    '',
    '- [DossierQuébec](https://dossierquebec.ca): le site sœur, pour l\'Assemblée nationale du Québec.',
    '- [Code source](https://github.com/GrandFFormat/dossiermanitoba): le dépôt public du site.',
    '',
    '## In English',
    '',
    "DossierManitoba is an independent, UNOFFICIAL citizen website that makes the bills of Manitoba’s Legislative Assembly readable in plain language: their official French and English titles, the explanatory note written by its drafters, the enacted statutes and their assent dates. It does NOT have recorded votes, MLAs, the Cabinet, or dated bill stages: Manitoba publishes those only on www.gov.mb.ca, whose robots.txt disallows the whole site to us by name: it lists ClaudeBot and anthropic-ai, the agents this site uses, among fifteen others, so this site does not read it. It only publishes what the Assembly itself published, with a link to the original; nothing is invented and nothing comes from news media. All content is free. When citing it, cite the official source as well. The English version lives under https://dossiermanitoba.ca/en/ (same path, prefixed with /en).",
    '',
  ];
  const contenu = lignes.join('\n');
  if (!existsSync('llms.txt') || readFileSync('llms.txt', 'utf8') !== contenu) writeFileSync('llms.txt', contenu, 'utf8');
  console.log(`✓ llms.txt : ${lignes.filter((l) => l.startsWith('- [')).length} liens, ${Buffer.byteLength(contenu)} octets.`);
}
