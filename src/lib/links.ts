// Pure (no stores), so tests and pure libs can import it. Re-exported from table.ts.
/** A link cell: search keys of what it points at, space-separated (keys never contain spaces). */
export const splitLinks = (raw: string | undefined): string[] => (raw ?? '').split(/\s+/).filter(Boolean)
export const joinLinks = (keys: string[]): string => [...new Set(keys)].join(' ')
