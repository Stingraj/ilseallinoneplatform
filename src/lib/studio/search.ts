/**
 * What somebody typed, as a pattern for PostgREST's or(): anything around it, wildcards taken literally, and in quotes,
 * so that commas, brackets and dots cannot end the filter and start another one.
 */
export function searchPattern(q: string): string {
  const literal = q.replace(/\*/g, ' ').replace(/[\\%_]/g, '\\$&');
  return `"${`%${literal}%`.replace(/[\\"]/g, '\\$&')}"`;
}
