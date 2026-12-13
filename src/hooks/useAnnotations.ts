import { useCallback, useMemo } from 'react'
import type { Annotation, AnnotationType, HighlightColor } from '../types'
import { newId, overlaps } from '../lib/annotations'
import { usePersistentState } from './usePersistentState'

export interface AnnotationApi {
  annotations: Annotation[]
  /** Annotations of one paragraph, ready for rendering. */
  forParagraph: (paraId: string) => Annotation[]
  /** Add a highlight / underline / note range. */
  add: (input: {
    paraId: string
    start: number
    end: number
    type: AnnotationType
    color?: HighlightColor
    note?: string
  }) => void
  remove: (id: string) => void
  /** Toggle a highlight or underline over a range; toggling off removes overlaps. */
  toggle: (
    paraId: string,
    start: number,
    end: number,
    type: Extract<AnnotationType, 'highlight' | 'underline'>,
    color?: HighlightColor,
  ) => void
  /** Create or update a note covering a range. */
  putNote: (paraId: string, start: number, end: number, note: string) => void
  /** Replace a note's body without moving its range. */
  updateNote: (id: string, note: string) => void
  setColor: (id: string, color: HighlightColor) => void
  /** Remove every annotation overlapping a range (the "Clear" tool). */
  clearRange: (paraId: string, start: number, end: number) => void
  /** Remove every annotation in the passage. */
  clearAll: () => void
}

export function useAnnotations(storageKey: string): AnnotationApi {
  const [annotations, setAnnotations] = usePersistentState<Annotation[]>(storageKey, [])

  const forParagraph = useCallback(
    (paraId: string) => annotations.filter((a) => a.paraId === paraId),
    [annotations],
  )

  const add = useCallback<AnnotationApi['add']>(
    (input) => {
      setAnnotations((prev) => [
        ...prev,
        { ...input, id: newId(), createdAt: Date.now() },
      ])
    },
    [setAnnotations],
  )

  const remove = useCallback(
    (id: string) => setAnnotations((prev) => prev.filter((a) => a.id !== id)),
    [setAnnotations],
  )

  const toggle = useCallback<AnnotationApi['toggle']>(
    (paraId, start, end, type, color) => {
      setAnnotations((prev) => {
        const hits = prev.filter(
          (a) => a.paraId === paraId && a.type === type && overlaps(a, start, end),
        )
        if (hits.length > 0) {
          const hitIds = new Set(hits.map((a) => a.id))
          return prev.filter((a) => !hitIds.has(a.id))
        }
        return [
          ...prev,
          { id: newId(), paraId, start, end, type, color, createdAt: Date.now() },
        ]
      })
    },
    [setAnnotations],
  )

  const putNote = useCallback<AnnotationApi['putNote']>(
    (paraId, start, end, note) => {
      setAnnotations((prev) => {
        const existing = prev.find(
          (a) => a.paraId === paraId && a.type === 'note' && overlaps(a, start, end),
        )
        if (existing) {
          return prev.map((a) =>
            a.id === existing.id ? { ...a, start, end, note } : a,
          )
        }
        return [
          ...prev,
          { id: newId(), paraId, start, end, type: 'note', note, createdAt: Date.now() },
        ]
      })
    },
    [setAnnotations],
  )

  const updateNote = useCallback(
    (id: string, note: string) =>
      setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, note } : a))),
    [setAnnotations],
  )

  const setColor = useCallback(
    (id: string, color: HighlightColor) =>
      setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, color } : a))),
    [setAnnotations],
  )

  const clearRange = useCallback<AnnotationApi['clearRange']>(
    (paraId, start, end) =>
      setAnnotations((prev) =>
        prev.filter((a) => !(a.paraId === paraId && overlaps(a, start, end))),
      ),
    [setAnnotations],
  )

  const clearAll = useCallback(() => setAnnotations([]), [setAnnotations])

  return useMemo(
    () => ({
      annotations,
      forParagraph,
      add,
      remove,
      toggle,
      putNote,
      updateNote,
      setColor,
      clearRange,
      clearAll,
    }),
    [
      annotations,
      forParagraph,
      add,
      remove,
      toggle,
      putNote,
      updateNote,
      setColor,
      clearRange,
      clearAll,
    ],
  )
}
