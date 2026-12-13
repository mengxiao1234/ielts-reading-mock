import { useEffect } from 'react'
import type { HistoryRecord, StoredArticle } from '../types'
import { averageAccuracy, bestAccuracy, questionCount } from '../lib/library'
import { formatRelativeTime } from '../lib/format'
import { storagePlaceLabel } from '../lib/desktop'
import { IconHistory, IconPlus, IconPlay, IconSettings, IconTrash, IconTrophy } from './Icons'

interface MainMenuProps {
  articles: StoredArticle[]
  activeId: string | null
  history: HistoryRecord[]
  onSelect: (id: string) => void
  onStart: (id: string) => void
  onImport: () => void
  onDelete: (id: string) => void
  /** Open the manual JSON question importer for one article. */
  onImportQuestions: (id: string) => void
  onOpenHistory: () => void
  onOpenSettings: () => void
}

/**
 * Start screen. Deliberately built like a game's main menu: one large START
 * action over a deep-navy field, with the article library and the secondary
 * destinations arranged around it.
 */
export default function MainMenu({
  articles,
  activeId,
  history,
  onSelect,
  onStart,
  onImport,
  onDelete,
  onImportQuestions,
  onOpenHistory,
  onOpenSettings,
}: MainMenuProps) {
  const active = articles.find((article) => article.id === activeId) ?? articles[0] ?? null

  // Enter starts the selected passage, as long as focus is not in a field.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !active) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return
      }
      event.preventDefault()
      onStart(active.id)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [active, onStart])

  const attempts = history.length
  const best = bestAccuracy(history)
  const average = averageAccuracy(history)

  return (
    <div className="view view-menu view-enter">
      <div className="menu-inner">
        <header className="menu-hero">
          <span className="menu-mark">IELTS</span>
          <h1 className="menu-title">IELTS Reading Practice</h1>
          <p className="menu-subtitle">
            Computer-delivered reading · build your own passage library
          </p>
        </header>

        <div className="menu-start-wrap">
          <button
            type="button"
            className="action-primary menu-start"
            onClick={() => active && onStart(active.id)}
            disabled={!active}
          >
            <span className="action-primary-icon" aria-hidden="true">
              <IconPlay size={22} />
            </span>
            <span className="action-primary-text">
              <span className="action-primary-label">START</span>
              <span className="action-primary-sub">{active ? active.title : 'No article selected'}</span>
            </span>
          </button>
          <p className="menu-start-hint">
            {active
              ? `${active.paragraphs.length} paragraphs · ${
                  questionCount(active) || 'no'
                } questions · ${Math.round(active.durationSec / 60)} minutes`
              : 'Import a passage to begin'}
          </p>
        </div>

        <div className="menu-cols">
          <section className="menu-panel" aria-label="Article library">
            <div className="menu-panel-head">
              <h2 className="menu-panel-title">
                Article library <span className="menu-count">{articles.length}</span>
              </h2>
              <button type="button" className="btn btn-toggle" onClick={onImport}>
                <IconPlus size={14} />
                Import article
              </button>
            </div>

            {articles.length === 0 ? (
              <p className="menu-empty">
                Your library is empty. Import an English passage to start practising.
              </p>
            ) : (
              <ul className="article-list">
                {articles.map((article) => {
                  const isActive = article.id === active?.id
                  const questions = questionCount(article)
                  // Imported passages, and anything still without a question
                  // set, get a shortcut to the JSON importer.
                  const needsQuestions = article.source === 'imported' || questions === 0
                  return (
                    <li key={article.id}>
                      <div className={`article-row${isActive ? ' is-active' : ''}`}>
                        <button
                          type="button"
                          className="article-pick"
                          onClick={() => onSelect(article.id)}
                          onDoubleClick={() => onStart(article.id)}
                          aria-pressed={isActive}
                          title="Select this passage (double-click to start)"
                        >
                          <span className="article-radio" aria-hidden="true" />
                          <span className="article-main">
                            <span className="article-title">{article.title}</span>
                            <span className="article-meta">
                              <span className="article-meta-item">
                                {article.paragraphs.length} paragraphs
                              </span>
                              <span className="article-meta-item">
                                {questions > 0 ? `${questions} questions` : 'no questions yet'}
                              </span>
                              <span className="article-meta-item">
                                {article.lastPracticedAt
                                  ? `practised ${formatRelativeTime(article.lastPracticedAt)}`
                                  : 'not practised yet'}
                              </span>
                            </span>
                          </span>
                          {article.source === 'builtin' && (
                            <span className="badge badge-muted">sample</span>
                          )}
                        </button>
                        {needsQuestions && (
                          <button
                            type="button"
                            className="icon-btn article-questions"
                            onClick={() => onImportQuestions(article.id)}
                            title={`Import questions for “${article.title}”`}
                          >
                            <IconPlus size={15} />
                            <span className="sr-only">
                              Import questions for {article.title}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn article-delete"
                          onClick={() => onDelete(article.id)}
                          title={`Remove “${article.title}” from the library`}
                        >
                          <IconTrash size={15} />
                          <span className="sr-only">Remove {article.title}</span>
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="menu-panel menu-panel-side" aria-label="Other destinations">
            <h2 className="menu-panel-title">Practice log</h2>

            <button type="button" className="menu-tile" onClick={onOpenHistory}>
              <span className="menu-tile-icon" aria-hidden="true">
                <IconTrophy size={18} />
              </span>
              <span className="menu-tile-text">
                <span className="menu-tile-title">History</span>
                <span className="menu-tile-sub">
                  {attempts > 0
                    ? `${attempts} recorded attempt${attempts === 1 ? '' : 's'}`
                    : 'No attempts recorded yet'}
                </span>
              </span>
            </button>

            <button type="button" className="menu-tile" onClick={onOpenSettings}>
              <span className="menu-tile-icon" aria-hidden="true">
                <IconSettings size={18} />
              </span>
              <span className="menu-tile-text">
                <span className="menu-tile-title">Settings</span>
                <span className="menu-tile-sub">Defaults, saved data and the sample passage</span>
              </span>
            </button>

            <dl className="menu-stats">
              <div>
                <dt>Attempts</dt>
                <dd>{attempts}</dd>
              </div>
              <div>
                <dt>Best accuracy</dt>
                <dd>{attempts > 0 ? `${best}%` : '—'}</dd>
              </div>
              <div>
                <dt>Average</dt>
                <dd>{attempts > 0 ? `${average}%` : '—'}</dd>
              </div>
            </dl>

            <p className="menu-note">
              <IconHistory size={13} />
              Answers, marks and notes are saved in {storagePlaceLabel()} per article.
            </p>
          </section>
        </div>

        <footer className="menu-footer">
          Press <kbd>Enter</kbd> to start · everything is stored locally
        </footer>
      </div>
    </div>
  )
}
