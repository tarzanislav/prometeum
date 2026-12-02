// Výstup jadra má objekty bez prototypu; assert.deepStrictEqual porovnáva aj prototyp, preto porovnávame kópiu.
// Core output objects have a null prototype; deepStrictEqual compares prototypes, so tests compare a plain copy.
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Overí, že každý objekt (okrem polí) nemá prototyp. / Asserts that every non-array object has a null prototype. */
export function hasOnlyNullPrototypes(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== null) return false;
  return Object.values(value).every(hasOnlyNullPrototypes);
}
