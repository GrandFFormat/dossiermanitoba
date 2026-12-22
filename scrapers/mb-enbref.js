// Robot — « En bref » : une phrase claire par projet (français + anglais), affichée à la place du
// titre officiel sur la carte du projet. Le titre officiel reste dessous, en petit.
//
// Copié de DossierSaskatchewan (scrapers/sk-enbref.js, 21 déc. 2026), lui-même pris de
// DossierAlberta puis de DossierNewfoundland, où Martin l’avait demandé ainsi :
// « 20 lignes d’IA c’est trop, personne va lire ça. Un récap du récap, en langage clair. »
// La liste détaillée reste dans la carte, au clic.
//
// Trois écarts avec les autres sites, voulus.
//
//  1. LA MATIÈRE EST OFFICIELLE. Ailleurs, le « En bref » résume un résumé écrit par l’IA. Ici il
//     résume la NOTE EXPLICATIVE DE L’ASSEMBLÉE, que scrapers/notes.js récolte dans le texte même
//     du projet (champs summary et summaryEn de data/bills.json). 261 projets sur 271 en ont une.
//
//  2. LES DEUX LANGUES SONT OFFICIELLES. Le Manitoba publie en français ET en anglais : 270 titres
//     sur 271 ont une version française officielle. On donne donc au modèle les DEUX notes, et la
//     phrase anglaise repose sur les mots anglais de l’Assemblée, pas sur une traduction de
//     traduction. L’étiquette est « Titre officiel : » des deux côtés, sans exception à gérer.
//
//  3. AUCUN PROJET SANS NOTE N’EST TRAITÉ. On n’invente pas une phrase à partir d’un seul titre.
//
// Écrit data/bills-enbref.json : { id: { en, fr } }. Un projet qui a déjà sa phrase n’est pas
// refait, donc un passage ne refacture jamais ce qui existe.
// Nécessite ANTHROPIC_API_KEY (api.env ou l’environnement, jamais écrite dans le code).
//
// Usage : node scrapers/mb-enbref.js [--dry-run] [--limit 10] [--ids 228-43-4,37-43-1]
// --ids prend la clé « numéro-législature-session », celle de l’adresse de la page du projet.
// Le numéro seul ne suffit PAS : il recommence à 1 à chaque session, et trois projets portent
// le n° 37 dans la 43e législature.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { apostropheFr, montantFr, sansVirguleAvantEt } from './mb-texte.js';

// Sonnet 5 : le réglage sans réflexion y fonctionne. Sonnet 5.5 l’a refusé (16 déc. 2026).
const MODEL = 'claude-sonnet-5';
const PARALLELE = 4;
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const IDS = opt('--ids')?.split(',').map((x) => x.trim()) || null;
const LIMIT = Number(opt('--limit')) || Infinity;
const SEC = args.includes('--dry-run');
const FICHIER = 'data/bills-enbref.json';
const MAX_EN = 160, MAX_FR = 180;

const CONSIGNE = `You write the "In short" line of a Manitoba bill for an independent, nonpartisan citizen website. It replaces the long official title on the bill's card, so a visitor knows what the bill does before reading anything else.

You are given the Assembly's own explanatory note in both official languages. Use the French note for the French sentence and the English note for the English one.

Rules:
- French first, in Canadian French: ONE sentence, ${MAX_FR} characters at most. Plain everyday words, the way you'd tell a neighbour. No legal jargon, no section numbers.
- Say what would change and for whom. Keep the one key number if there is one (an amount, an age, a date).
- Use the conditional ("permettrait", "obligerait", "créerait"): it is a proposal, not a law. Start with who is affected or what changes, not with "Ce projet de loi" or "Le projet". Only a bill with no single subject may start with "Ce texte" / "This bill": a budget implementation act, a statute-correction act, an omnibus act touching unrelated areas. Anywhere else, name who or what changes. NEVER write a sentence with no subject: "Appliquerait le budget" is not a sentence.
- Only facts from the official title and the explanatory note. Never invent, never judge, no loaded verbs ("attaquer", "protéger", "sévir") unless the official text uses them.
- In French the legislature is ALWAYS « Assemblée législative ». Never « Assemblée nationale », never « Chambre d'assemblée »: those are other provinces.
- Then the English sentence, ${MAX_EN} characters at most, same meaning, built from the English note. Use "would".
- French punctuation: never a semicolon. Never an em dash. Never a comma before « et ». Same in English: never a comma before "and", never an em dash.
- Amounts in French are written « 6 000 $ », with a space and the sign after. In English, "$6,000".

Answer with JSON only: {"fr": "...", "en": "..."}.`;

async function main() {
  const bills = JSON.parse(readFileSync('data/bills.json', 'utf8')).bills;
  const faitsAvant = existsSync(FICHIER) ? JSON.parse(readFileSync(FICHIER, 'utf8')) : {};

  // Seulement les projets dont l’Assemblée a publié la note explicative, dans les deux langues :
  // la phrase est un récap de cette note. Un projet sans note n’en reçoit pas.
  const aUneNote = (b) => Boolean(String(b.summary || '').trim() && String(b.summaryEn || '').trim());
  const cle = (b) => `${b.num}-${b.legislature}-${b.introSession}`;
  const aFaire = bills
    .filter((b) => (!IDS || IDS.includes(cle(b))) && !faitsAvant[b.id] && aUneNote(b))
    .slice(0, LIMIT === Infinity ? undefined : LIMIT);

  console.log(`Phrases « En bref » — ${bills.length} projets de loi`);
  console.log(`modèle ${MODEL}${SEC ? ' — ESSAI, rien ne sera dépensé' : ''}`);
  const sansNote = bills.filter((b) => !aUneNote(b));
  if (sansNote.length) console.log(`  sautés, pas de note explicative : ${sansNote.length} projets`);
  console.log(`\n${aFaire.length} phrases à écrire (FR + EN)`);
  if (SEC || !aFaire.length) {
    // ~830 jetons en entrée et ~170 en sortie par projet, au tarif Sonnet (3 $ / 15 $ le million).
    console.log(`  estimation : ${(aFaire.length * (830 * 3 + 170 * 15) / 1e6).toFixed(2)} $ US au plein tarif`);
    if (SEC) console.log('\nEssai : aucun appel au modèle, rien n’a été écrit.');
    return;
  }

  // La clé : l’environnement d’abord (le robot la reçoit en secret du dépôt), sinon api.env, qui
  // est ignoré par git. Jamais de clé dans le code.
  const cleApi = process.env.ANTHROPIC_API_KEY || cleDepuisFichier();
  if (!cleApi) throw new Error('ANTHROPIC_API_KEY manque : ni dans l’environnement, ni dans api.env.');
  const client = new Anthropic({ apiKey: cleApi });
  let faits = 0, rates = 0, entree = 0, sortie = 0;

  const un = async (b) => {
    try {
      const messages = [{ role: 'user', content: [
        `Bill ${b.num}`,
        `Titre officiel (français) : ${b.title}`,
        `Official title (English): ${b.titleEn || b.title}`,
        '',
        `Note explicative de l’Assemblée (français) :\n${b.summary}`,
        '',
        `Explanatory note from the Assembly (English):\n${b.summaryEn}`,
      ].join('\n') }];
      let j = null;
      for (let essai = 0; essai < 3; essai++) {
        const r = await client.messages.create({
          model: MODEL, max_tokens: 600, thinking: { type: 'disabled' }, system: CONSIGNE,
          output_config: { effort: 'low', format: { type: 'json_schema', schema: {
            type: 'object', additionalProperties: false, required: ['fr', 'en'],
            properties: { fr: { type: 'string' }, en: { type: 'string' } },
          } } },
          messages,
        });
        entree += r.usage.input_tokens; sortie += r.usage.output_tokens;
        const brut = r.content.find((x) => x.type === 'text')?.text || '{}';
        try { j = JSON.parse(brut); } catch { j = {}; }
        if (!j.en || !j.fr) { j = null; continue; }
        // Les trois règles que le modèle oublie une fois sur dix : apostrophe courbe, montants
        // espacés, pas de virgule devant « et ». Voir scrapers/mb-texte.js.
        j = { fr: sansVirguleAvantEt(montantFr(apostropheFr(j.fr.trim()))), en: sansVirguleAvantEt(j.en.trim()) };
        if (j.en.length <= MAX_EN && j.fr.length <= MAX_FR) break;
        messages.push({ role: 'assistant', content: brut },
          { role: 'user', content: `Trop long (français ${j.fr.length}/${MAX_FR}, anglais ${j.en.length}/${MAX_EN} signes). Réécris les deux plus court, une phrase complète chacune.` });
        j = null;
      }
      if (!j) throw new Error('aucune phrase valable après 3 essais');
      faitsAvant[b.id] = j;
      faits++;
      console.log(`  n° ${b.num}-${b.legislature}-${b.introSession} : ${j.fr}`);
    } catch (e) { rates++; console.warn(`  n° ${b.num}-${b.legislature}-${b.introSession} : sauté (${String(e.message).slice(0, 200)})`); }
  };

  const file = [...aFaire];
  await Promise.all(Array.from({ length: PARALLELE }, async () => { while (file.length) await un(file.shift()); }));
  writeFileSync(FICHIER, JSON.stringify(faitsAvant, null, 0));
  const cout = (entree * 3 + sortie * 15) / 1e6;
  console.log(`\n${faits} phrases écrites${rates ? `, ${rates} sautées` : ''}, ${cout.toFixed(2)} $ US réellement dépensés.`);
}

function cleDepuisFichier() {
  if (!existsSync('api.env')) return null;
  const m = readFileSync('api.env', 'utf8').match(/^ANTHROPIC_API_KEY\s*=\s*(.+)$/m);
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
}

if (/mb-enbref\.js$/.test(process.argv[1] || '')) main().catch((e) => { console.error(e); process.exit(1); });
