// Sérialisation JSON des BigInt — filet de sécurité pour res.json().
// JSON.stringify lève une erreur sur un `bigint` : on le renvoie en nombre quand il
// tient dans un entier sûr (cas des prix FCFA), sinon en chaîne pour ne rien perdre.
declare global {
  interface BigInt {
    toJSON(): number | string;
  }
}

export function bigIntToJson(value: bigint): number | string {
  return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
    ? Number(value)
    : value.toString();
}

if (typeof (BigInt.prototype as { toJSON?: unknown }).toJSON !== 'function') {
  Object.defineProperty(BigInt.prototype, 'toJSON', {
    value: function toJSON(this: bigint) { return bigIntToJson(this.valueOf()); },
    writable: true,
    configurable: true,
  });
}

export {};
