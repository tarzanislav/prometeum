// Typografia pre slovenčinu a češtinu: nezlomiteľná medzera po jednopísmenových predložkách a spojkách,
// aby nezostali na konci riadka. Funguje aj cez hranice značiek a odkazov; text v značke kód sa nemení.
// Slovak and Czech typography: ties single-letter prepositions and conjunctions to the next word with a no-break
// space, across mark and link boundaries but never inside code. English is left unchanged; nothing else changes.
import type { Language } from './languages.ts';
import { record } from './blocks/model.ts';
import type { Inline, InlineContent, TextSpan } from './blocks/model.ts';

export const NO_BREAK_SPACE = '\u00A0';

const TIED_LANGUAGES: ReadonlySet<Language> = new Set<Language>(['sk', 'cs']);
// Predložky k, s, v, z, o, u a spojky a, i (rovnaké v slovenčine aj češtine), aj veľkými písmenami.
// Prepositions k, s, v, z, o, u and conjunctions a, i – shared by Slovak and Czech, in both cases.
const SINGLE_LETTER_WORDS = new Set('aiksouvzAIKSOUVZ');
// Pred slovom môže byť začiatok textu, medzera alebo otváracia zátvorka či úvodzovka.
// A word may start after the beginning of the text, whitespace or an opening bracket or quotation mark.
const OPENING = new Set('([{„‚“‘«‹"\'');
const WHITESPACE = /\s/;

/** Vráti vnútorný text s typografiou jazyka; vstup nemení. / Returns typeset inline content; the input is not mutated. */
export function typeset(language: Language, content: InlineContent): InlineContent {
  if (!TIED_LANGUAGES.has(language)) return content;
  // Zalomenie riadka delí text na nezávislé behy. / Line breaks split the text into independent runs.
  const runs: TextSpan[][] = [];
  let current: TextSpan[] = [];
  runs.push(current);
  const visit = (nodes: readonly Inline[]): void => {
    for (const node of nodes) {
      if (node.type === 'text') current.push(node);
      else if (node.type === 'break') runs.push((current = []));
      else visit(node.content);
    }
  };
  visit(content);
  const texts = runs.flatMap(tieRun);
  let index = 0;
  const retext = (span: TextSpan): TextSpan => {
    const text = texts[index];
    index += 1;
    return text === undefined || text === span.text ? span : record({ ...span, text });
  };
  return content.map((node): Inline => {
    if (node.type === 'text') return retext(node);
    if (node.type === 'break') return node;
    return record({ ...node, content: node.content.map((child) => (child.type === 'text' ? retext(child) : child)) });
  });
}

/** Typografia krátkeho textu (nezlomiteľné medzery v sk a cs). / Typography of a plain short text. */
export function typesetText(language: Language, text: string): string {
  const [node] = typeset(language, [record({ type: 'text' as const, text })]);
  return node !== undefined && node.type === 'text' ? node.text : text;
}

function startsWord(previous: string): boolean {
  return previous === '' || WHITESPACE.test(previous) || OPENING.has(previous);
}

/** Spracuje jeden beh úsekov a vráti ich nové texty. / Processes one run of spans and returns their new texts. */
function tieRun(run: readonly TextSpan[]): string[] {
  const joined = run.map((span) => span.text).join('');
  const inCode: boolean[] = [];
  for (const span of run) {
    const code = span.marks?.includes('code') === true;
    for (let k = 0; k < span.text.length; k += 1) inCode.push(code);
  }
  const units = joined.split('');
  let changed = false;
  // Písmeno, za ním práve jedna medzera a potom znak, ktorý nie je biely. / Letter, one space, then a non-space.
  for (let i = 0; i + 2 < joined.length; i += 1) {
    if (joined.charAt(i + 1) !== ' ' || inCode[i] === true || inCode[i + 1] === true) continue;
    if (!SINGLE_LETTER_WORDS.has(joined.charAt(i)) || !startsWord(joined.charAt(i - 1))) continue;
    if (WHITESPACE.test(joined.charAt(i + 2))) continue;
    units[i + 1] = NO_BREAK_SPACE;
    changed = true;
  }
  if (!changed) return run.map((span) => span.text);
  let offset = 0;
  return run.map((span) => {
    const text = units.slice(offset, offset + span.text.length).join('');
    offset += span.text.length;
    return text;
  });
}
