// Primitíva overovania nedôveryhodného vstupu: každé pole sa prečíta raz a výsledok sú nové zmrazené objekty.
// Validation primitives for untrusted input: every field is read once, results are copied into new frozen objects.
import type { Issue, IssueCode } from './issues.ts';
import { LIMITS, record } from './model.ts';
import { FORBIDDEN_TEXT, hasLongCombiningRun } from './unicode.ts';

/** Objekt zo vstupu, ktorý prešiel kontrolou tvaru. / An input object that passed the shape check. */
export type InputRecord = Readonly<Record<string, unknown>>;

/** Prerušenie overovania po prekročení limitu; zachytí ho parseDocument. / Stops validation; caught by parseDocument. */
export class StopValidation {}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
// Názov neznámeho poľa dáme do cesty len vtedy, ak je krátky a neškodný. / Only short, plain keys are echoed in paths.
const PLAIN_KEY = /^[A-Za-z0-9_$.-]{1,64}$/;

export class Validator {
  readonly issues: Issue[] = [];
  #nodes = 0;
  #characters = 0;

  get count(): number {
    return this.issues.length;
  }

  /** Zaznamená chybu a vráti undefined (`return v.report(…)`). / Records an issue and returns undefined. */
  report(path: string, code: IssueCode): undefined {
    this.issues.push(record({ path, code }));
    if (this.issues.length >= LIMITS.issues) this.#stop('document.tooManyIssues');
    return undefined;
  }

  /** Započíta uzol do celkového limitu. / Counts a node towards the document limit. */
  node(): void {
    this.#nodes += 1;
    if (this.#nodes > LIMITS.nodes) this.#stop('document.tooLarge');
  }

  /** Započíta znaky do celkového limitu. / Counts characters towards the document limit. */
  characters(length: number): void {
    this.#characters += length;
    if (this.#characters > LIMITS.characters) this.#stop('document.tooLarge');
  }

  #stop(code: IssueCode): never {
    this.issues.push(record({ path: '', code }));
    throw new StopValidation();
  }
}

/** Vráti hodnotu vlastného poľa (zdedené polia ignoruje). / Reads an own property only, never an inherited one. */
export function field(record: InputRecord, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * Prvok poľa – len vlastný. Diera v poli (`[a, , c]`) by inak prečítala `Object.prototype[1]` (prototype pollution),
 * preto je ako chýbajúca hodnota (undefined) a overenie ju odmietne.
 * An own array element only; a hole would read the prototype, so it counts as a missing value.
 */
export function element(array: readonly unknown[], index: number): unknown {
  return Object.hasOwn(array, index) ? array[index] : undefined;
}

/** Obyčajný objekt (ako z JSON.parse), nie pole ani inštancia triedy. / A plain object such as JSON.parse creates. */
export function asRecord(v: Validator, value: unknown, path: string): InputRecord | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return v.report(path, 'type.notObject');
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return v.report(path, 'type.notObject');
  return value as InputRecord;
}

/** Odmietne každé pole mimo zoznamu (aj symboly a __proto__). / Rejects every key outside the list, symbols included. */
export function checkFields(v: Validator, record: InputRecord, path: string, allowed: readonly string[]): void {
  for (const key of Reflect.ownKeys(record)) {
    if (typeof key === 'string' && allowed.includes(key)) continue;
    v.report(typeof key === 'string' && PLAIN_KEY.test(key) ? `${path}/${key}` : path, 'field.unknown');
  }
}

export function asArray(v: Validator, value: unknown, path: string): readonly unknown[] | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  if (!Array.isArray(value)) return v.report(path, 'type.notArray');
  return value;
}

export function asBoolean(v: Validator, value: unknown, path: string): boolean | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  if (typeof value !== 'boolean') return v.report(path, 'type.notBoolean');
  return value;
}

/**
 * Overí a normalizuje text (NFC). Dĺžku, zakázané znaky a rady kombinačných znakov kontroluje lineárne ešte
 * pred NFC, takže normalizácia nikdy nebeží na zákernom vstupe (nález S1). Text sa inak nemení.
 * Validates and NFC-normalises a string. Length, forbidden characters and combining-mark runs are checked in
 * linear time before NFC, so normalisation never runs on hostile input. Nothing else changes.
 */
export function asText(v: Validator, value: unknown, path: string, max: number): string | undefined {
  if (value === undefined) return v.report(path, 'field.missing');
  if (typeof value !== 'string') return v.report(path, 'type.notString');
  if (value.length > max) return v.report(path, 'text.tooLong');
  if (!value.isWellFormed() || FORBIDDEN_TEXT.test(value)) return v.report(path, 'text.forbiddenChar');
  if (hasLongCombiningRun(value)) return v.report(path, 'text.combiningRunTooLong');
  const text = value.normalize('NFC');
  if (text.length > max) return v.report(path, 'text.tooLong');
  v.characters(text.length);
  return text;
}

/** Id bloku alebo súboru: písmená a číslice ASCII, „_“ a „-“, začína písmenom či číslicou. / Block or file id syntax. */
export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length <= LIMITS.idLength && IDENTIFIER.test(value);
}
