// Meno priestoru s uloženými kópiami stránok a obrázkov (Cache API) – len na tomto jednom mieste.
// NÚDZOVÉ STIAHNUTIE OBSAHU: zvýš číslo na konci o jeden (v1 → v2) a nasaď. Všetky uložené kópie sa naraz prestanú
// používať. Celý postup: docs/prevadzka/stiahnut-obsah-hned.md. Iný Worker tohto mena nesmie použiť (ADR-0016, bod 5).
// The one place with the Cache API namespace name. Emergency takedown: bump the version and deploy – every stored copy
// is abandoned at once. No other Worker may use a namespace starting with „prometeum-tlac-“.
export const NAZOV_KESE = 'prometeum-tlac-v1';
