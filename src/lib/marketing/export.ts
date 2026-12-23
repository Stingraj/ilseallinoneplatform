/** A search word as a PostgREST pattern: quoted, so commas and brackets cannot add conditions. */
export const likeOf = (text: string) => `"%${text.slice(0, 100).replace(/[\\"%_]/g, (c) => (c === '"' || c === '\\' ? `\\${c}` : `\\\\${c}`))}%"`;
