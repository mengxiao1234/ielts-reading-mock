import { useRef } from 'react'
import type { SelectionInfo } from '../types'
import { placeAbove } from '../lib/placement'
import { useDismiss } from '../hooks/useDismiss'
import { IconClear, IconHighlight, IconNote, IconUnderline } from './Icons'

interface SelectionToolbarProps {
  selection: SelectionInfo
  onHighlight: () => void
  onUnderline: () => void
  onNote: () => void
  onClear: () => void
  onDismiss: () => void
}

const SIZE = { width: 250, height: 38 }

/**
 * The marking toolbar that appears over selected passage text, mirroring the
 * highlight / notes tools of the computer-delivered test.
 */
export default function SelectionToolbar({
  selection,
  onHighlight,
  onUnderline,
  onNote,
  onClear,
  onDismiss,
}: SelectionToolbarProps) {
  const ref = useRef<HTMLDivElement>(null)
  const { top, left } = placeAbove(selection.rect, SIZE)
  useDismiss(ref, onDismiss)

  // Buttons must not steal focus, or the browser drops the text selection.
  const keepSelection = (event: React.MouseEvent) => event.preventDefault()

  return (
    <div
      ref={ref}
      className="selection-toolbar"
      style={{ top, left }}
      role="toolbar"
      aria-label="Marking tools"
      onMouseDown={keepSelection}
    >
      <button type="button" className="tool-btn" onClick={onHighlight} title="Highlight (yellow)">
        <IconHighlight size={15} />
        <span>Highlight</span>
      </button>
      <button type="button" className="tool-btn" onClick={onUnderline} title="Underline">
        <IconUnderline size={15} />
        <span>Underline</span>
      </button>
      <button type="button" className="tool-btn" onClick={onNote} title="Add a note">
        <IconNote size={15} />
        <span>Note</span>
      </button>
      <span className="tool-sep" aria-hidden="true" />
      <button
        type="button"
        className="tool-btn tool-btn-danger"
        onClick={onClear}
        title="Clear marks on this text"
      >
        <IconClear size={15} />
        <span>Clear</span>
      </button>
    </div>
  )
}
