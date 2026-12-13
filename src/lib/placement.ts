/* ------------------------------------------------------------------ *
 * Floating-layer placement.
 *
 * The selection toolbar and popovers are position:fixed. We size them from
 * an estimate rather than measuring, which keeps placement synchronous and
 * avoids a visible jump on first paint; CSS max-width is the safety net.
 * ------------------------------------------------------------------ */

export interface AnchorRect {
  top: number
  left: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

const MARGIN = 8

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max))
}

/** Centre a layer over a selection, above it when there is room, else below. */
export function placeAbove(anchor: AnchorRect, size: Size, gap = 8): { top: number; left: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const left = clamp(anchor.left + anchor.width / 2 - size.width / 2, MARGIN, vw - size.width - MARGIN)
  let top = anchor.top - size.height - gap
  if (top < MARGIN) top = anchor.top + anchor.height + gap
  top = clamp(top, MARGIN, vh - size.height - MARGIN)
  return { top, left }
}

/** Place a layer next to a click point, flipping when it would overflow. */
export function placeAtPoint(x: number, y: number, size: Size, gap = 6): { top: number; left: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let left = x + gap
  if (left + size.width > vw - MARGIN) left = Math.max(MARGIN, x - size.width - gap)
  let top = y + gap
  if (top + size.height > vh - MARGIN) top = Math.max(MARGIN, y - size.height - gap)
  return { top: clamp(top, MARGIN, vh - size.height - MARGIN), left }
}
