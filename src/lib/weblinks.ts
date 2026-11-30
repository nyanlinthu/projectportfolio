// Web links inside free text (notes, stickies, shapes, pages): found here, drawn as chips by WebChip (Mention.tsx).
// `[name](https://…)` gives a chip its own name; a bare https:// address is named after what it is (Google Doc,
// Sheet, Slides…). Only http(s) addresses ever become links. Pure: npm test.

export type WebKind = 'doc' | 'sheet' | 'slides' | 'form' | 'drive' | 'claude' | 'figma' | 'notion' | 'github' | 'youtube' | 'web'
export interface WebPart { text: string; url?: string; label?: string }

const KINDS: { kind: WebKind; name: string; test: RegExp }[] = [
  { kind: 'doc', name: 'Google Doc', test: /^https:\/\/docs\.google\.com\/document\//i },
  { kind: 'sheet', name: 'Google Sheet', test: /^https:\/\/docs\.google\.com\/spreadsheets\//i },
  { kind: 'slides', name: 'Google Slides', test: /^https:\/\/docs\.google\.com\/presentation\//i },
  { kind: 'form', name: 'Google Form', test: /^https:\/\/(docs\.google\.com\/forms|forms\.gle)\//i },
  { kind: 'drive', name: 'Google Drive', test: /^https:\/\/drive\.google\.com\//i },
  { kind: 'claude', name: 'Claude artifact', test: /^https:\/\/claude\.ai\/(code\/)?artifact\//i },
  { kind: 'figma', name: 'Figma', test: /^https:\/\/(www\.)?figma\.com\//i },
  { kind: 'notion', name: 'Notion', test: /^https:\/\/(www\.)?notion\.(so|site)\//i },
  { kind: 'github', name: 'GitHub', test: /^https:\/\/(www\.)?github\.com\//i },
  { kind: 'youtube', name: 'YouTube', test: /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//i },
]

/** What an address points at, and a short name for it when nobody gave one. */
export function webKind(url: string): { kind: WebKind; name: string } {
  const k = KINDS.find((x) => x.test.test(url))
  if (k) return { kind: k.kind, name: k.name }
  try { return { kind: 'web', name: new URL(url).hostname.replace(/^www\./, '') } } catch { return { kind: 'web', name: url } }
}

// [label](https://…) first, then bare https://… up to whitespace; trailing punctuation stays text ("see https://x.com.")
const RE = /\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/gi

export function splitWeb(text: string): WebPart[] {
  const out: WebPart[] = []
  let at = 0
  for (const m of text.matchAll(RE)) {
    const i = m.index ?? 0
    if (i > at) out.push({ text: text.slice(at, i) })
    const url = m[2] ?? m[3]
    out.push({ text: m[0], url, label: m[1]?.trim() || undefined })
    at = i + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}

/** Every web link in a text, once each, in order. */
export const webLinks = (text: string): WebPart[] => {
  const seen = new Set<string>()
  return splitWeb(text).filter((p) => p.url && !seen.has(p.url) && seen.add(p.url))
}
