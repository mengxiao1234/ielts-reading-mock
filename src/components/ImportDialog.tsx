import { useEffect, useMemo, useRef, useState } from 'react'
import type { StoredArticle } from '../types'
import {
  buildParagraphs,
  createImportedArticle,
  paragraphLabel,
  prepareImport,
  splitIntoParagraphs,
} from '../lib/library'
import { useDismiss } from '../hooks/useDismiss'
import { IconFileText, IconPlus, IconUpload } from './Icons'

interface ImportDialogProps {
  defaultDurationMin: number
  onCancel: () => void
  onImport: (article: StoredArticle) => void
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

/**
 * Imports an English passage by pasting text or choosing a .txt file, then
 * shows exactly how it will be split and numbered before it is added.
 */
export default function ImportDialog({
  defaultDurationMin,
  onCancel,
  onImport,
}: ImportDialogProps) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onCancel)

  const [raw, setRaw] = useState('')
  const [title, setTitle] = useState('')
  const [titleEdited, setTitleEdited] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)
  const [durationMin, setDurationMin] = useState(defaultDurationMin)
  const [error, setError] = useState<string | null>(null)

  const fallbackTitle = fileName ? fileName.replace(/\.txt$/i, '') : ''
  const draft = useMemo(() => prepareImport(raw, fallbackTitle), [raw, fallbackTitle])
  const paragraphs = useMemo(() => splitIntoParagraphs(draft.body), [draft.body])
  const effectiveTitle = (titleEdited ? title : draft.title || title).trim()

  // Keep the title field in step with what we detect, until the user types.
  useEffect(() => {
    if (!titleEdited) setTitle(draft.title)
  }, [draft.title, titleEdited])

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    try {
      const text = await file.text()
      setFileName(file.name)
      setTitleEdited(false)
      setRaw(text)
    } catch {
      setError('That file could not be read. Try pasting the text instead.')
    }
  }

  const canSave = paragraphs.length > 0 && effectiveTitle.length > 0

  const submit = () => {
    if (paragraphs.length === 0) {
      setError('Add the passage text first — no paragraphs were found.')
      return
    }
    if (!effectiveTitle) {
      setError('Give the article a title.')
      return
    }
    onImport(
      createImportedArticle({
        title: effectiveTitle,
        paragraphs: buildParagraphs(paragraphs),
        durationMin,
      }),
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={ref}
        className="modal modal-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
      >
        <div className="modal-head">
          <h2 id="import-title" className="modal-title">
            Import an article
          </h2>
          <p className="modal-text">
            Paste the English passage or choose a .txt file. Paragraphs are detected automatically
            and numbered A, B, C…
          </p>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Title</span>
              <input
                type="text"
                className="input"
                value={title}
                placeholder="e.g. The Science of Sleep"
                onChange={(event) => {
                  setTitleEdited(true)
                  setTitle(event.target.value)
                }}
              />
              {draft.titleTakenFromFirstLine && !titleEdited && (
                <span className="field-hint">
                  Taken from the first line of the text, which was removed from the body.
                </span>
              )}
            </label>

            <label className="field field-narrow">
              <span className="field-label">Time limit (minutes)</span>
              <input
                type="number"
                className="input"
                min={1}
                max={180}
                value={durationMin}
                onChange={(event) => setDurationMin(Number(event.target.value) || 1)}
              />
            </label>
          </div>

          <div className="form-grid">
            <label className="file-drop">
              <input
                type="file"
                accept=".txt,text/plain"
                className="sr-only"
                onChange={(event) => {
                  void handleFile(event.target.files?.[0])
                  event.target.value = ''
                }}
              />
              <IconUpload size={18} />
              <span className="file-drop-title">Choose a .txt file</span>
              <span className="file-drop-hint">{fileName ?? 'or paste the text below'}</span>
            </label>

            <label className="field">
              <span className="field-label">Passage text</span>
              <textarea
                className="textarea textarea-lg"
                value={raw}
                placeholder={'Paste the article here…\n\nSeparate paragraphs with a blank line.'}
                onChange={(event) => {
                  setRaw(event.target.value)
                  setFileName(null)
                }}
              />
            </label>
          </div>

          <div className="import-preview">
            <div className="import-preview-head">
              <IconFileText size={14} />
              <strong>
                {paragraphs.length} paragraph{paragraphs.length === 1 ? '' : 's'} detected
              </strong>
              {paragraphs.length > 0 && (
                <span className="badge badge-muted">
                  {paragraphLabel(0)}–{paragraphLabel(paragraphs.length - 1)}
                </span>
              )}
            </div>
            {paragraphs.length > 0 ? (
              <ul className="import-preview-list">
                {paragraphs.slice(0, 2).map((paragraph, index) => (
                  <li key={index}>
                    <span className="import-preview-label">{paragraphLabel(index)}</span>
                    <span className="import-preview-text">{truncate(paragraph, 130)}</span>
                  </li>
                ))}
                {paragraphs.length > 2 && (
                  <li className="import-preview-more">
                    …and {paragraphs.length - 2} more paragraph
                    {paragraphs.length - 2 === 1 ? '' : 's'}
                  </li>
                )}
              </ul>
            ) : (
              <p className="field-hint">
                Nothing to preview yet. Blank lines separate paragraphs; if there are none, each
                line becomes a paragraph.
              </p>
            )}
          </div>

          {error && <p className="form-error">{error}</p>}
        </div>

        <div className="modal-actions modal-actions-left">
          <span className="modal-note">
            Questions are not generated yet — a later stage adds them to this passage.
          </span>
          <button type="button" className="btn btn-soft" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!canSave}>
            <IconPlus size={14} />
            Add to library
          </button>
        </div>
      </div>
    </div>
  )
}
