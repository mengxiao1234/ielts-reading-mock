import { useMemo, useRef, useState } from 'react'
import type { QuestionGroup, StoredArticle } from '../types'
import { EXAMPLE_QUESTIONS_JSON, importQuestionsFromJson, questionCount } from '../lib/library'
import { useDismiss } from '../hooks/useDismiss'
import { IconAlert, IconCheck, IconFileText, IconPlus } from './Icons'

interface ImportQuestionsDialogProps {
  article: StoredArticle
  onCancel: () => void
  onImport: (groups: QuestionGroup[]) => void
}

/**
 * Manual question import: paste a JSON question set, see exactly what is wrong
 * with it (down to the JSON path) before anything is written to the library.
 */
export default function ImportQuestionsDialog({
  article,
  onCancel,
  onImport,
}: ImportQuestionsDialogProps) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onCancel)

  const [text, setText] = useState('')
  const result = useMemo(() => importQuestionsFromJson(text), [text])

  const existing = questionCount(article)
  const replacing = existing > 0
  const touched = text.trim().length > 0

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={ref}
        className="modal modal-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-questions-title"
      >
        <div className="modal-head">
          <h2 id="import-questions-title" className="modal-title">
            Import questions
          </h2>
          <p className="modal-text">
            Paste a question set for “{article.title}”. Accepts a <code>QuestionGroup[]</code> array,
            an object with a <code>groups</code> array, or a single group object.
          </p>
        </div>

        <div className="modal-body">
          <div className="import-q-toolbar">
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => setText(EXAMPLE_QUESTIONS_JSON)}
            >
              <IconFileText size={13} />
              Load example
            </button>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => setText('')}
              disabled={!touched}
            >
              Clear
            </button>
            <span className="import-q-hint">
              Each question needs <code>number</code>, <code>type</code>, <code>prompt</code> and{' '}
              <code>answer</code>; <code>select</code> and <code>radio</code> also need{' '}
              <code>options</code>. <code>evidence</code> (the locating sentence) is optional.
            </span>
          </div>

          <label className="field">
            <span className="field-label">Questions JSON</span>
            <textarea
              className="textarea textarea-json"
              value={text}
              spellCheck={false}
              placeholder={'[\n  {\n    "instruction": "\u2026",\n    "questions": [ \u2026 ]\n  }\n]'}
              onChange={(event) => setText(event.target.value)}
            />
          </label>

          {touched && !result.ok && (
            <div className="import-q-errors" role="alert">
              <div className="import-q-errors-head">
                <IconAlert size={15} />
                {result.errors.length} problem{result.errors.length === 1 ? '' : 's'} found
              </div>
              <ul>
                {result.errors.slice(0, 8).map((issue, index) => (
                  <li key={index}>
                    {issue.path && <code className="import-q-path">{issue.path}</code>}
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
              {result.errors.length > 8 && (
                <p className="field-hint">…and {result.errors.length - 8} more.</p>
              )}
            </div>
          )}

          {touched && result.ok && (
            <div className="import-q-ok">
              <div className="import-q-ok-head">
                <IconCheck size={15} />
                Valid question set
              </div>
              <p className="import-q-summary">
                {result.summary.groups} group{result.summary.groups === 1 ? '' : 's'} ·{' '}
                {result.summary.questions} question{result.summary.questions === 1 ? '' : 's'} ·{' '}
                {result.summary.byType.select} matching · {result.summary.byType.radio} multiple
                choice · {result.summary.byType.text} completion
              </p>
              {result.warnings.length > 0 && (
                <ul className="import-q-warnings">
                  {result.warnings.slice(0, 6).map((issue, index) => (
                    <li key={index}>{issue.message}</li>
                  ))}
                  {result.warnings.length > 6 && (
                    <li>…and {result.warnings.length - 6} more.</li>
                  )}
                </ul>
              )}
              {replacing && (
                <p className="import-q-note">
                  This passage already has {existing} question{existing === 1 ? '' : 's'}. Importing
                  replaces them and clears saved answers and marks; highlights and notes are kept.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="modal-actions modal-actions-left">
          <span className="modal-note">Nothing is written to the library until you press the button.</span>
          <button type="button" className="btn btn-soft" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onImport(result.groups)}
            disabled={!result.ok}
          >
            <IconPlus size={14} />
            {replacing ? 'Replace questions' : 'Add questions'}
          </button>
        </div>
      </div>
    </div>
  )
}
