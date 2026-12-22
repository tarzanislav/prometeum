// Ukážka „Dnes v Prometeu“ pre testy tlače: vymyslené záznamy a obrázok z ukazky/dnes a tlač okna dní nad ukážkou
// knižnice. / The invented daily sample and a print of the library sample with day variants.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseDnes, parseManifest } from '@prometeum/jadro';
import type { ManifestV2, PolozkaManifestu } from '@prometeum/jadro';
import { nacitajVstup } from '../../scripts/tlac.ts';
import { tlacPortal } from '../../src/index.ts';
import type { MoznostiTlace, VstupDnes, VstupTlace, VysledokTlace } from '../../src/index.ts';
import { DOMENA, register } from './portal.ts';

const UKAZKY = fileURLToPath(new URL('../../../../ukazky/', import.meta.url));

/** Deň, na ktorý sú ukážkové záznamy. / The day the sample records are written for. */
export const DEN_UKAZKY = '2026-12-04';

type Zaznamy = { zaznamy: Record<string, any>[]; rozpis: unknown[] };

/** Dáta a obrázok ukážky; `uprav` smie záznamy pred overením zmeniť. / The sample, optionally changed first. */
export async function dnesUkazky(uprav: (vstup: Zaznamy) => void = () => undefined): Promise<VstupDnes> {
  const vstup = JSON.parse(await readFile(`${UKAZKY}dnes/zaznamy.json`, 'utf8')) as Zaznamy;
  uprav(vstup);
  const vysledok = parseDnes(vstup);
  if (!vysledok.ok || vysledok.issues.length > 0) throw new Error(JSON.stringify(vysledok.issues));
  const silueta = new Uint8Array(await readFile(`${UKAZKY}dnes/subory/silueta.webp`));
  return { data: vysledok.data, obrazok: async (subor) => (subor === 'silueta' ? { typ: 'webp', bajty: silueta } : undefined) };
}

export const vstupKniznice = (): Promise<VstupTlace> => nacitajVstup(`${UKAZKY}kniznica`);

/** Vytlačí ukážku knižnice skutočným rendererom; `den` je prvý deň okna. / Prints the sample from the given day on. */
export async function vytlacOkno(den: string, dnes: VstupDnes | undefined, zmena: Partial<MoznostiTlace> = {}): Promise<Extract<VysledokTlace, { ok: true }>> {
  const vstup = await vstupKniznice();
  const vysledok = await tlacPortal(dnes ? { ...vstup, dnes } : vstup, { register: register(), domena: DOMENA, vytlacene: `${den}T00:00:00Z`, ...zmena });
  if (!vysledok.ok) throw new Error(JSON.stringify(vysledok.chyby));
  return vysledok;
}

/** Stránky variantu dňa, bez `den` základné. / The pages of a day variant, or the base pages. */
export function strankyDna(vysledok: Extract<VysledokTlace, { ok: true }>, den?: string): Map<string, string> {
  const portal = register().portals.find(({ slug }) => slug === vysledok.slug);
  const manifest = portal && parseManifest(vysledok.manifest, { portal, domena: DOMENA });
  if (!manifest?.ok) throw new Error('manifest');
  const polozky: Readonly<Record<string, PolozkaManifestu>> = (den === undefined ? manifest.manifest.subory : (manifest.manifest as ManifestV2).dni[den]) ?? {};
  return new Map(
    Object.entries(polozky)
      .filter(([, polozka]) => polozka.typ === 'html')
      .map(([cesta, polozka]) => [cesta, new TextDecoder().decode(vysledok.objekty.get(`${vysledok.slug}/o/${polozka.hash}.html`))]),
  );
}
