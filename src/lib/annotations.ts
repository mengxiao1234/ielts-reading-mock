import type { Annotation, AnnotationType, HighlightColor } from '../types'

/* ------------------------------------------------------------------ *
 * Annotation ranges -> renderable segments
 *
 * Annotations are stored as plain character offsets into a paragraph's
 * text. To render them we cut the paragraph at every annotation boundary
 * and record which annotations cover each resulting slice, so overlapping
 * highlight + underline + note combinations nest predictably.
 * ------------------------------------------------------------------ */

export interface Segment {
  key: string
  text: string
  start: number
  end: number
  highlight?: Annotation
  underline?: Annotation
  note?: Annotation
}

export interface NoteMarker {
  offset: number
  ann: Annotation
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

export function overlaps(a: Annotation, start: number, end: number): boolean {
  return a.start < end && a.end > start
}

/** Clamp an annotation to the paragraph length; returns null when it collapses. */
function clip(a: Annotation, length: number): Annotation | null {
  const start = Math.max(0, Math.min(a.start, length))
  const end = Math.max(0, Math.min(a.end, length))
  if (end <= start) return null
  return start === a.start && end === a.end ? a : { ...a, start, end }
}

export function buildSegments(
  text: string,
  annotations: Annotation[],
): { segments: Segment[]; markers: NoteMarker[] } {
  const length = text.length
  const relevant = annotations
    .map((a) => clip(a, length))
    .filter((a): a is Annotation => a !== null)

  if (relevant.length === 0) {
    return {
      segments: [{ key: 's0', text, start: 0, end: length }],
      markers: [],
    }
  }

  const bounds = new Set<number>([0, length])
  for (const a of relevant) {
    bounds.add(a.start)
    bounds.add(a.end)
  }
  const points = Array.from(bounds).sort((x, y) => x - y)

  const segments: Segment[] = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i]
    const end = points[i + 1]
    if (end <= start) continue

    const covering = relevant.filter((a) => a.start <= start && a.end >= end)
    if (covering.length === 0) {
      segments.push({ key: `s${start}`, text: text.slice(start, end), start, end })
      continue
    }

    // Widest highlight wins so an outer highlight stays visible under a
    // narrower one.
    const highlight = covering
      .filter((a) => a.type === 'highlight')
      .sort((a, b) => b.end - b.start - (a.end - a.start))[0]

    segments.push({
      key: `s${start}`,
      text: text.slice(start, end),
      start,
      end,
      highlight,
      underline: covering.find((a) => a.type === 'underline'),
      note: covering.find((a) => a.type === 'note'),
    })
  }

  const markers: NoteMarker[] = relevant
    .filter((a) => a.type === 'note')
    .map((a) => ({ offset: a.end, ann: a }))

  return { segments, markers }
}

export function findIntersecting(
  annotations: Annotation[],
  paraId: string,
  start: number,
  end: number,
  types?: AnnotationType[],
): Annotation[] {
  return annotations.filter(
    (a) =>
      a.paraId === paraId &&
      overlaps(a, start, end) &&
      (!types || types.includes(a.type)),
  )
}

export interface NewAnnotationInput {
  paraId: string
  start: number
  end: number
  type: AnnotationType
  color?: HighlightColor
  note?: string
}
