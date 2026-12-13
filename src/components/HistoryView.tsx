import { useMemo, useRef, useState } from 'react'
import type { HistoryRecord, StoredArticle } from '../types'
import { accuracyOf, averageAccuracy, bestAccuracy, createHistoryRecord, questionCount } from '../lib/library'
import { formatDateTime, formatDuration } from '../lib/format'
import { useDismiss } from '../hooks/useDismiss'
import ConfirmDialog from './ConfirmDialog'
import { IconArrowLeft, IconPlus, IconTrash, IconTrophy } from './Icons'

interface HistoryViewProps {
  articles: StoredArticle[]
  history: HistoryRecord[]
  /** Article currently selected in the library; the record form defaults to it. */
  activeArticleId: string | null
  onBack: () => void
  onAddRecord: (record: HistoryRecord) => void
  onDeleteRecord: (id: string) => void
}

/**
 * Attempt log.
 *
 * Every submitted paper lands here automatically (see `ResultView` /
 * `submitPaper`); the manual form stays for attempts made before marking
 * existed, and writes the same record shape through `createHistoryRecord()`.
 */
export default function HistoryView({
  articles,
  history,
  activeArticleId,
  onBack,
  onAddRecord,
  onDeleteRecord,
}: HistoryViewProps) {
  const [showForm, setShowForm] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<HistoryRecord | null>(null)

  const attempts = history.length
  const best = bestAccuracy(history)
  const average = averageAccuracy(history)

  return (
    <div className="view view-page view-enter">
      <header className="view-header">
        <button type="button" className="btn btn-soft" onClick={onBack}>
          <IconArrowLeft size={14} />
          Menu
        </button>
        <div className="view-header-main">
          <h1 className="view-title">History</h1>
          <p className="view-sub">Every attempt you have recorded, most recent first.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setShowForm(true)}
          disabled={articles.length === 0}
          title={articles.length === 0 ? 'Import an article first' : 'Record a result'}
        >
          <IconPlus size={14} />
          Record a result
        </button>
      </header>

      <div className="view-body">
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-value">{attempts}</span>
            <span className="stat-label">Attempts recorded</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{attempts > 0 ? `${best}%` : '—'}</span>
            <span className="stat-label">Best accuracy</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{attempts > 0 ? `${average}%` : '—'}</span>
            <span className="stat-label">Average accuracy</span>
          </div>
        </div>

        {attempts === 0 ? (
          <div className="empty-state">
            <span className="empty-state-icon" aria-hidden="true">
              <IconTrophy size={30} />
            </span>
            <h2 className="empty-state-title">No attempts recorded yet</h2>
            <p className="empty-state-text">
              Finish a practice paper with <em>Submit</em> and the marked result is written here
              automatically: score, accuracy and the time you took. You can also add a past attempt
              by hand.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowForm(true)}
              disabled={articles.length === 0}
            >
              <IconPlus size={14} />
              Record a result
            </button>
          </div>
        ) : (
          <ul className="record-list">
            {history.map((record) => (
              <li key={record.id} className="record-row">
                <div className="record-main">
                  <span className="record-title">{record.articleTitle}</span>
                  <span className="record-meta">
                    {formatDateTime(record.recordedAt)} · {formatDuration(record.durationSec)}
                  </span>
                </div>
                <div className="record-score">
                  <span className="record-fraction">
                    {record.correct} / {record.total}
                  </span>
                  <span
                    className={`record-accuracy${
                      record.accuracy >= 70 ? ' is-good' : record.accuracy >= 50 ? ' is-mid' : ' is-low'
                    }`}
                  >
                    {record.accuracy}%
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPendingDelete(record)}
                  title="Delete this record"
                >
                  <IconTrash size={15} />
                  <span className="sr-only">Delete the record for {record.articleTitle}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {showForm && (
        <RecordForm
          articles={articles}
          defaultArticleId={activeArticleId}
          onCancel={() => setShowForm(false)}
          onSave={(record) => {
            onAddRecord(record)
            setShowForm(false)
          }}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Delete this record?"
          message={`The attempt for “${pendingDelete.articleTitle}” from ${formatDateTime(
            pendingDelete.recordedAt,
          )} will be removed from your history.`}
          confirmLabel="Delete record"
          danger
          onConfirm={() => {
            onDeleteRecord(pendingDelete.id)
            setPendingDelete(null)
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  )
}

interface RecordFormProps {
  articles: StoredArticle[]
  defaultArticleId: string | null
  onCancel: () => void
  onSave: (record: HistoryRecord) => void
}

function RecordForm({ articles, defaultArticleId, onCancel, onSave }: RecordFormProps) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onCancel)

  // Default to the passage the candidate last selected, which is almost always
  // the attempt being recorded.
  const initial = articles.find((article) => article.id === defaultArticleId) ?? articles[0] ?? null
  const [articleId, setArticleId] = useState(initial?.id ?? '')
  const [correct, setCorrect] = useState('0')
  const [total, setTotal] = useState(() => {
    const count = initial ? questionCount(initial) : 0
    return String(count > 0 ? count : 13)
  })
  const [minutes, setMinutes] = useState('20')

  const selected = articles.find((article) => article.id === articleId) ?? articles[0] ?? null
  const totalNumber = Math.max(0, Math.round(Number(total) || 0))
  const correctNumber = Math.max(0, Math.round(Number(correct) || 0))
  const preview = useMemo(
    () => accuracyOf(Math.min(correctNumber, totalNumber), totalNumber),
    [correctNumber, totalNumber],
  )
  const valid = Boolean(selected) && totalNumber > 0 && correctNumber <= totalNumber

  const submit = () => {
    if (!selected || totalNumber <= 0) return
    onSave(
      createHistoryRecord({
        articleId: selected.id,
        articleTitle: selected.title,
        correct: Math.min(correctNumber, totalNumber),
        total: totalNumber,
        durationSec: Math.max(0, Number(minutes) || 0) * 60,
      }),
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-title"
      >
        <div className="modal-head">
          <h2 id="record-title" className="modal-title">
            Record a result
          </h2>
          <p className="modal-text">
            Submitting a paper records it automatically, so this form is for attempts made before
            marking existed — or made on paper. The stored record is the same shape the marking
            engine writes.
          </p>
        </div>

        <div className="modal-body">
          <label className="field">
            <span className="field-label">Article</span>
            <select
              className="select"
              value={articleId}
              onChange={(event) => {
                const nextId = event.target.value
                setArticleId(nextId)
                const next = articles.find((article) => article.id === nextId)
                const count = next ? questionCount(next) : 0
                if (count > 0) setTotal(String(count))
              }}
            >
              {articles.map((article) => (
                <option key={article.id} value={article.id}>
                  {article.title}
                </option>
              ))}
            </select>
          </label>

          <div className="form-grid">
            <label className="field">
              <span className="field-label">Correct answers</span>
              <input
                type="number"
                className="input"
                min={0}
                max={totalNumber}
                value={correct}
                onChange={(event) => setCorrect(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Total questions</span>
              <input
                type="number"
                className="input"
                min={1}
                value={total}
                onChange={(event) => setTotal(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Time used (minutes)</span>
              <input
                type="number"
                className="input"
                min={0}
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
              />
            </label>
          </div>

          <p className="form-summary">
            Accuracy if recorded now: <strong>{preview}%</strong>
            {correctNumber > totalNumber && (
              <span className="form-error-inline"> · correct answers cannot exceed the total</span>
            )}
          </p>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-soft" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!valid}>
            Save result
          </button>
        </div>
      </div>
    </div>
  )
}
