import { createHash } from 'node:crypto';
/** The same content gives the same text, whatever order its keys are in. */
export const canonical = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) =>
  x !== null && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x);
export const sha256 = (v: string): string => createHash('sha256').update(v).digest('hex');
export const hashOf = (v: unknown): string => sha256(canonical(v));
