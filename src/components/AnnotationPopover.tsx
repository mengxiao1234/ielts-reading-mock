import { useRef, useState } from 'react'
import type { Annotation, HighlightColor } from '../types'
import { placeAtPoint } from '../lib/placement'
import { useDismiss } from '../hooks/useDismiss'
import { IconClear, IconNote } from './Icons'

interface AnnotationPopoverProps {
  /** Every annotation stacked at the clicked point, outermost first. */
  annotations: Annotation[]
  x: number
  y: number
  onSetColor: (id: string, color: HighlightColor) => void
  onUpdateNote: (id: string, note: string) => void
  onRemove: (id: string) => void
  onClose: () => void
}

const SIZE = { width: 288, height: 300 }

const COLORS: { key: HighlightColor; label: string }[] = [
  { key: 'yellow', label: 'Yellow' },
  { key: 'green', label: 'Green' },
  { key: 'pink', label: 'Pink' },
  { key: 'blue', label: 'Blue' },
]

const TYPE_LABEL: Record<Annotation['type'], string> = {
  highlight: 'Highlight',
  underline: 'Underline',
  note: 'Note',
}

/**
 * Opens when the candidate clicks existing marks, so a mark can be recoloured,
 * re-edited or deleted without re-selecting the text.
 */
export default function AnnotationPopover({
  annotations,
  x,
  y,
  onSetColor,
  onUpdateNote,
  onRemove,
  onClose,
}: AnnotationPopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const { top, left } = placeAtPoint(x, y, SIZE)
  useDismiss(ref, onClose)

  return (
    <div ref={ref} className="popover annotation-popover" style={{ top, left }} role="dialog" aria-label="Edit mark">
      <div className="popover-head">Edit mark</div>
      <div className="popover-body">
        {annotations.map((ann) => (
          <div className="ann-row" key={ann.id}>
            <div className="ann-row-head">
              <span className={`ann-type ann-type-${ann.type}`}>
                {ann.type === 'note' && <IconNote size={12} />}
                {TYPE_LABEL[ann.type]}
              </span>
              <button
                type="button"
                className="icon-btn icon-btn-danger"
                onClick={() => onRemove(ann.id)}
                title="Delete this mark"
              >
                <IconClear size={14} />
                <span className="sr-only">Delete {TYPE_LABEL[ann.type]}</span>
              </button>
            </div>

            {ann.type === 'highlight' && (
              <div className="swatches" role="group" aria-label="Highlight colour">
                {COLORS.map((color) => (
                  <button
                    key={color.key}
                    type="button"
                    className={`swatch swatch-${color.key}${(ann.color ?? 'yellow') === color.key ? ' is-active' : ''}`}
                    onClick={() => onSetColor(ann.id, color.key)}
                    title={color.label}
                    aria-label={color.label}
                    aria-pressed={(ann.color ?? 'yellow') === color.key}
                  />
                ))}
              </div>
            )}

            {ann.type === 'note' && <NoteRow ann={ann} onSave={onUpdateNote} />}
          </div>
        ))}
      </div>
      <div className="popover-foot popover-foot-single">
        <button type="button" className="btn btn-soft" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}

function NoteRow({ ann, onSave }: { ann: Annotation; onSave: (id: string, note: string) => void }) {
  const [draft, setDraft] = useState(ann.note ?? '')
  const dirty = draft !== (ann.note ?? '')
  return (
    <div className="note-row">
      <textarea
        className="note-input note-input-sm"
        rows={3}
        value={draft}
        placeholder="Note…"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) onSave(ann.id, draft.trim())
        }}
      />
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={!dirty || !draft.trim()}
        onClick={() => onSave(ann.id, draft.trim())}
      >
        Save
      </button>
    </div>
  )
}
