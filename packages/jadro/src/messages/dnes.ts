// Katalóg textov „Dnes v Prometeu“ (ADR-0019, bod 8): tie isté pravidlá ako messages.ts, samostatný modul – spoločný
// katalóg si verejný Worker berie celý a denné texty by ho zbytočne zväčšili.
// The daily message catalogs, kept apart because the public Worker bundles the shared catalogs as a whole.
import type { Language } from '../languages.ts';
import { fillMessage } from '../messages.ts';
import type { MessageParams } from '../messages.ts';
import { cs } from './dnes/cs.ts';
import { en } from './dnes/en.ts';
import { sk } from './dnes/sk.ts';

export type DailyMessageKey = keyof typeof sk;

/** Každý jazyk má presne tie isté kľúče ako slovenčina. / Every language has exactly the Slovak keys. */
export type DailyCatalog = { readonly [K in DailyMessageKey]: string };

export const DAILY_CATALOGS: Readonly<Record<Language, DailyCatalog>> = Object.freeze({
  sk: Object.freeze(sk),
  cs: Object.freeze(cs),
  en: Object.freeze(en),
});

/** Denný text v jazyku s doplnenými hodnotami. / A daily message with its placeholders filled in. */
export function dailyMessage(language: Language, key: DailyMessageKey, params: MessageParams = {}): string {
  return fillMessage(DAILY_CATALOGS[language][key], params, key, language);
}
