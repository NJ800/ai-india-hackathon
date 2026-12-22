/**
 * "1 restaurant", "2 restaurants", "0 dishes". Pass the plural form for
 * irregular words. Client-safe (no server imports).
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
