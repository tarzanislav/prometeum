// Zmrazený záznam bez prototypu (ako `record()` v jadre, ADR-0011): znečistený Object.prototype doň nič nepridá.
// A frozen record without a prototype, so a polluted Object.prototype adds nothing to it.
export function zaznam<T extends object>(polia: T): Readonly<T> {
  return Object.freeze(Object.assign(Object.create(null) as T, polia));
}

/** Hlboko zmrazí vlastné konštantné dáta (zoznamy volieb, vzorové témy). / Deep-freezes our own constant data. */
export function hlbokoZmraz<T>(hodnota: T): T {
  if (typeof hodnota === 'object' && hodnota !== null && !Object.isFrozen(hodnota)) {
    for (const kluc of Reflect.ownKeys(hodnota)) hlbokoZmraz((hodnota as Record<PropertyKey, unknown>)[kluc]);
    Object.freeze(hodnota);
  }
  return hodnota;
}
