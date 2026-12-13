/* ------------------------------------------------------------------ *
 * Mapping DOM selections back to character offsets inside a paragraph.
 *
 * The passage renders nested <mark>/<span> elements for annotations, so a
 * user selection can start and end inside different wrappers. We walk the
 * text nodes in document order and accumulate their lengths to convert a
 * (node, offset) range boundary into a plain offset into the paragraph.
 * ------------------------------------------------------------------ */

interface TextEntry {
  node: Text
  start: number
  end: number
}

export interface TextIndex {
  entries: TextEntry[]
  total: number
}

export function buildTextIndex(root: Node): TextIndex {
  const entries: TextEntry[] = []
  let total = 0
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const text = node as Text
    const length = text.data.length
    entries.push({ node: text, start: total, end: total + length })
    total += length
    node = walker.nextNode()
  }
  return { entries, total }
}

/** Character offset of a Range boundary, relative to the start of `root`. */
export function offsetWithin(
  index: TextIndex,
  node: Node,
  offset: number,
): number {
  if (node.nodeType === Node.TEXT_NODE) {
    const hit = index.entries.find((e) => e.node === node)
    return hit ? hit.start + offset : index.total
  }

  // Element boundary: `offset` indexes into its child nodes. Map to the first
  // text node inside (or at) that child.
  const child = node.childNodes[offset] ?? null
  if (!child) return index.total
  for (const entry of index.entries) {
    if (entry.node === child || child.contains(entry.node)) return entry.start
  }
  return index.total
}

export function elementOf(node: Node | null): HTMLElement | null {
  if (!node) return null
  if (node.nodeType === Node.ELEMENT_NODE) return node as HTMLElement
  return node.parentElement
}
