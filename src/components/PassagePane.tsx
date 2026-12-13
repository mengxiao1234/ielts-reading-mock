import { useCallback, useRef, useState } from 'react'
import type {
  Annotation,
  HighlightColor,
  ParagraphLabelStyle,
  Passage,
  SelectionInfo,
} from '../types'
import { buildSegments } from '../lib/annotations'
import { buildTextIndex, elementOf, offsetWithin } from '../lib/domOffsets'
import SelectionToolbar from './SelectionToolbar'
import NoteComposer from './NoteComposer'
import AnnotationPopover from './AnnotationPopover'

export interface PassagePaneProps {
  passage: Passage
  annotations: Annotation[]
  labelStyle: ParagraphLabelStyle
  onLabelStyleChange: (style: ParagraphLabelStyle) => void
  fontScale: number
  onFontScaleChange: (scale: number) => void
  onToggleMark: (
    paraId: string,
    start: number,
    end: number,
    type: 'highlight' | 'underline',
    color?: HighlightColor,
  ) => void
  onSetNote: (paraId: string, start: number, end: number, note: string) => void
  onUpdateNote: (id: string, note: string) => void
  onSetColor: (id: string, color: HighlightColor) => void
  onRemoveAnnotation: (id: string) => void
  onClearRange: (paraId: string, start: number, end: number) => void
  onClearAll: () => void
}

const FONT_MIN = 0.85
const FONT_MAX = 1.7
const FONT_STEP = 0.1

interface Inspecting {
  annotations: Annotation[]
  x: number
  y: number
}

export default function PassagePane({
  passage,
  annotations,
  labelStyle,
  onLabelStyleChange,
  fontScale,
  onFontScaleChange,
  onToggleMark,
  onSetNote,
  onUpdateNote,
  onSetColor,
  onRemoveAnnotation,
  onClearRange,
  onClearAll,
}: PassagePaneProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<SelectionInfo | null>(null)
  const [composing, setComposing] = useState(false)
  const [inspecting, setInspecting] = useState<Inspecting | null>(null)

  /* ---------------- selection capture ---------------- */

  const captureSelection = useCallback(() => {
    const native = window.getSelection()
    const body = bodyRef.current
    if (!native || native.isCollapsed || native.rangeCount === 0 || !body) {
      setSelection(null)
      return
    }

    const range = native.getRangeAt(0)
    if (!body.contains(range.commonAncestorContainer)) {
      setSelection(null)
      return
    }

    // The selection must stay inside a single paragraph.
    const startPara = elementOf(range.startContainer)?.closest<HTMLElement>('[data-para-id]')
    const endPara = elementOf(range.endContainer)?.closest<HTMLElement>('[data-para-id]')
    if (!startPara || startPara !== endPara) {
      setSelection(null)
      return
    }

    const textEl = startPara.querySelector<HTMLElement>('[data-para-text]')
    const paraId = startPara.dataset.paraId
    if (!textEl || !paraId) {
      setSelection(null)
      return
    }

    const index = buildTextIndex(textEl)
    const start = offsetWithin(index, range.startContainer, range.startOffset)
    const end = offsetWithin(index, range.endContainer, range.endOffset)
    if (end <= start) {
      setSelection(null)
      return
    }

    const rect = range.getBoundingClientRect()
    setSelection({
      paraId,
      start,
      end,
      rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
    })
  }, [])

  const clearNativeSelection = () => {
    window.getSelection()?.removeAllRanges()
  }

  const closeAll = () => {
    setSelection(null)
    setComposing(false)
    setInspecting(null)
  }

  /* ---------------- marking actions ---------------- */

  const applyToggle = (type: 'highlight' | 'underline') => {
    if (!selection) return
    onToggleMark(selection.paraId, selection.start, selection.end, type, 'yellow')
    clearNativeSelection()
    closeAll()
  }

  const applyClear = () => {
    if (!selection) return
    onClearRange(selection.paraId, selection.start, selection.end)
    clearNativeSelection()
    closeAll()
  }

  const applyNote = (note: string) => {
    if (!selection) return
    onSetNote(selection.paraId, selection.start, selection.end, note)
    clearNativeSelection()
    closeAll()
  }

  const selectedText = selection
    ? (passage.paragraphs.find((p) => p.id === selection.paraId)?.text ?? '').slice(
        selection.start,
        selection.end,
      )
    : ''

  /* ---------------- clicking existing marks ---------------- */

  const handleBodyClick = (event: React.MouseEvent) => {
    const native = window.getSelection()
    if (native && !native.isCollapsed) return // the user just selected text

    const target = event.target as HTMLElement
    const textEl = target.closest<HTMLElement>('[data-para-text]')
    if (!textEl) {
      setInspecting(null)
      return
    }

    // Collect every annotation wrapper the click passed through, so stacked
    // marks (highlight + underline + note) are all editable.
    const ids: string[] = []
    let el: HTMLElement | null = target
    while (el) {
      const id = el.getAttribute('data-ann-id')
      if (id) ids.push(id)
      el = el.parentElement
    }
    if (ids.length === 0) {
      setInspecting(null)
      return
    }

    const found = ids
      .map((id) => annotations.find((a) => a.id === id))
      .filter((a): a is Annotation => Boolean(a))
    setInspecting({ annotations: found, x: event.clientX, y: event.clientY })
  }

  /* ---------------- rendering ---------------- */

  const renderParagraph = (text: string, paraId: string, label: string, index: number) => {
    const { segments, markers } = buildSegments(text, annotations.filter((a) => a.paraId === paraId))
    const nodes: React.ReactNode[] = []
    const emitted = new Set<string>()

    const pushMarkers = (offset: number) => {
      for (const marker of markers) {
        if (marker.offset !== offset || emitted.has(marker.ann.id)) continue
        emitted.add(marker.ann.id)
        nodes.push(
          <button
            key={`marker-${marker.ann.id}`}
            type="button"
            className="note-marker"
            data-ann-id={marker.ann.id}
            title={marker.ann.note ?? 'Note'}
            aria-label={`Note: ${marker.ann.note ?? ''}`}
          />,
        )
      }
    }

    for (const seg of segments) {
      pushMarkers(seg.start)
      let node: React.ReactNode = seg.text
      if (seg.note) {
        node = (
          <span className="ann-note" data-ann-id={seg.note.id}>
            {node}
          </span>
        )
      }
      if (seg.underline) {
        node = (
          <span className="ann-underline" data-ann-id={seg.underline.id}>
            {node}
          </span>
        )
      }
      if (seg.highlight) {
        node = (
          <mark
            className={`ann-hl hl-${seg.highlight.color ?? 'yellow'}`}
            data-ann-id={seg.highlight.id}
          >
            {node}
          </mark>
        )
      }
      nodes.push(<span key={seg.key}>{node}</span>)
    }
    // Notes whose range ends at the very end of the paragraph.
    for (const marker of markers) {
      if (emitted.has(marker.ann.id)) continue
      emitted.add(marker.ann.id)
      nodes.push(
        <button
          key={`marker-${marker.ann.id}`}
          type="button"
          className="note-marker"
          data-ann-id={marker.ann.id}
          title={marker.ann.note ?? 'Note'}
          aria-label={`Note: ${marker.ann.note ?? ''}`}
        />,
      )
    }

    return (
      <article className="para" key={paraId} data-para-id={paraId}>
        <div className="para-label" aria-hidden="true">
          {labelStyle === 'letter' ? label : index + 1}
        </div>
        <div className="para-text" data-para-text>
          {nodes}
        </div>
      </article>
    )
  }

  const changeFontScale = (delta: number) => {
    const next = Math.min(FONT_MAX, Math.max(FONT_MIN, Number((fontScale + delta).toFixed(2))))
    onFontScaleChange(next)
  }

  const bodyStyle = { '--passage-scale': fontScale } as unknown as React.CSSProperties

  return (
    <section className="pane pane-passage" aria-label="Reading passage">
      <div className="pane-head">
        <div className="pane-head-main">
          <span className="part-label">{passage.partLabel}</span>
          <h1 className="passage-title">{passage.title}</h1>
          {passage.subtitle && <p className="passage-sub">{passage.subtitle}</p>}
        </div>
        <div className="pane-tools">
          <div className="tool-group" role="group" aria-label="Paragraph labels">
            <button
              type="button"
              className={`seg-btn${labelStyle === 'letter' ? ' is-active' : ''}`}
              onClick={() => onLabelStyleChange('letter')}
              title="Label paragraphs with letters (IELTS style)"
            >
              A B C
            </button>
            <button
              type="button"
              className={`seg-btn${labelStyle === 'number' ? ' is-active' : ''}`}
              onClick={() => onLabelStyleChange('number')}
              title="Label paragraphs with numbers"
            >
              1 2 3
            </button>
          </div>
          <div className="tool-group" role="group" aria-label="Text size">
            <button
              type="button"
              className="seg-btn"
              onClick={() => changeFontScale(-FONT_STEP)}
              disabled={fontScale <= FONT_MIN}
              title="Smaller text"
            >
              A−
            </button>
            <button
              type="button"
              className="seg-btn"
              onClick={() => changeFontScale(FONT_STEP)}
              disabled={fontScale >= FONT_MAX}
              title="Larger text"
            >
              A+
            </button>
          </div>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => {
              if (annotations.length === 0) return
              if (window.confirm('Remove all highlights, underlines and notes?')) onClearAll()
            }}
            disabled={annotations.length === 0}
            title="Remove every mark in this passage"
          >
            Clear all marks
          </button>
        </div>
      </div>

      <div
        className="pane-scroll"
        onScroll={() => {
          setSelection(null)
          setInspecting(null)
        }}
      >
        <div
          className="passage-body"
          ref={bodyRef}
          style={bodyStyle}
          onMouseUp={captureSelection}
          onKeyUp={captureSelection}
          onClick={handleBodyClick}
        >
          {passage.paragraphs.map((para, index) =>
            renderParagraph(para.text, para.id, para.label, index),
          )}
        </div>
        <p className="passage-end">End of {passage.partLabel}</p>
      </div>

      {selection && !composing && (
        <SelectionToolbar
          selection={selection}
          onHighlight={() => applyToggle('highlight')}
          onUnderline={() => applyToggle('underline')}
          onNote={() => setComposing(true)}
          onClear={applyClear}
          onDismiss={() => setSelection(null)}
        />
      )}

      {selection && composing && (
        <NoteComposer
          selection={selection}
          quoted={selectedText}
          onSubmit={applyNote}
          onCancel={closeAll}
        />
      )}

      {inspecting && (
        <AnnotationPopover
          annotations={inspecting.annotations}
          x={inspecting.x}
          y={inspecting.y}
          onSetColor={onSetColor}
          onUpdateNote={onUpdateNote}
          onRemove={(id) => {
            onRemoveAnnotation(id)
            setInspecting(null)
          }}
          onClose={() => setInspecting(null)}
        />
      )}
    </section>
  )
}
