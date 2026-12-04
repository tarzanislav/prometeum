// Zmrazený záznam bez prototypu (ako `record()` v jadre, ADR-0011): znečistený Object.prototype doň nič nepridá.
// A frozen record without a prototype, so a polluted Object.prototype adds nothing to it.
export function zaznam<T extends object>(polia: T): Readonly<T> {
  return Object.freeze(Object.assign(Object.create(null) as T, polia));
}

/**
 * Hlboko zmrazí naše konštantné dáta a obyčajným objektom odstráni prototyp, aby exporty nešlo zmeniť ani
 * „doplniť“ cez znečistený Object.prototype. Už zmrazené objekty (napr. farby z `oklch()`) nechá tak.
 * Deep-freezes constant data and drops the prototype of plain objects; already frozen objects are kept.
 */
export function nemenne<T>(hodnota: T): T {
  if (typeof hodnota !== 'object' || hodnota === null || Object.isFrozen(hodnota)) return hodnota;
  if (Object.getPrototypeOf(hodnota) === Object.prototype) Object.setPrototypeOf(hodnota, null);
  for (const kluc of Reflect.ownKeys(hodnota)) nemenne((hodnota as Record<PropertyKey, unknown>)[kluc]);
  return Object.freeze(hodnota);
}
