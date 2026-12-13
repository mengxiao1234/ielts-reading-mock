import { useRef, useState } from 'react'
import type { SelectionInfo } from '../types'
import { placeAbove } from '../lib/placement'
import { useDismiss } from '../hooks/useDismiss'
import { IconCheck } from './Icons'

interface NoteComposerProps {
  selection: SelectionInfo
  /** Text the note is attached to, shown as context. */
  quoted: string
  onSubmit: (note: string) => void
  onCancel: () => void
}

const SIZE = { width: 300, height: 250 }

/** Composes a new note for the current selection. */
export default function NoteComposer({
  selection,
  quoted,
  onSubmit,
  onCancel,
}: NoteComposerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const { top, left } = placeAbove(selection.rect, SIZE)
  useDismiss(ref, onCancel)

  const submit = () => {
    const trimmed = text.trim()
    if (trimmed) onSubmit(trimmed)
  }

  return (
    <div ref={ref} className="popover note-composer" style={{ top, left }} role="dialog" aria-label="Add a note">
      <div className="popover-head">Add note</div>
      <blockquote className="note-quote">{quoted}</blockquote>
      <textarea
        className="note-input"
        autoFocus
        rows={4}
        placeholder="Type your note…"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) submit()
          if (event.key === 'Escape') onCancel()
        }}
      />
      <div className="popover-foot">
        <button type="button" className="btn btn-soft" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={submit} disabled={!text.trim()}>
          <IconCheck size={14} />
          Save note
        </button>
      </div>
    </div>
  )
}
