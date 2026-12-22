// Verejné rozhranie tlače (ADR-0016, varianty dňa ADR-0019). / Public API of the printer.
export { tlacPortal } from './tlac.ts';
export type { MoznostiTlace, VstupTlace, VykreslenieStranky, Vykreslenie404, VysledokTlace } from './tlac.ts';
export { vypniDni } from './dni.ts';
export type { VstupDnes } from './dni.ts';
export type { ChybaTlace } from './zostava.ts';
