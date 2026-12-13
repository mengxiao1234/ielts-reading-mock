import { useCallback, useMemo, useState } from 'react'
import type { StoredArticle, Submission, ViewId } from './types'
import { useLibrary } from './hooks/useLibrary'
import { createHistoryRecord, examFromArticle, questionCount } from './lib/library'
import MainMenu from './components/MainMenu'
import PrepView from './components/PrepView'
import ExamView from './components/ExamView'
import ReadView from './components/ReadView'
import GenerateView from './components/GenerateView'
import ResultView from './components/ResultView'
import HistoryView from './components/HistoryView'
import SettingsView from './components/SettingsView'
import ImportDialog from './components/ImportDialog'
import ImportQuestionsDialog from './components/ImportQuestionsDialog'
import ConfirmDialog from './components/ConfirmDialog'

/**
 * Application shell.
 *
 * The app opens on the main menu. START selects an article and moves to the
 * pre-game lobby (`PrepView`), which is the only route into the timed exam
 * interface (`ExamView`). Submitting there records the attempt and shows the
 * marked paper (`ResultView`). The article library, attempt history and
 * settings all come from `useLibrary`.
 */
export default function App() {
  const {
    articles,
    activeId,
    activeArticle,
    history,
    settings,
    llmSettings,
    selectArticle,
    addArticle,
    updateArticle,
    setArticleQuestions,
    removeArticle,
    clearAttempt,
    touchArticle,
    restoreBuiltin,
    addRecord,
    removeRecord,
    clearHistory,
    updateSettings,
    updateLlmSettings,
    resetAllProgress,
  } = useLibrary()

  const [view, setView] = useState<ViewId>('menu')
  const [showImport, setShowImport] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<StoredArticle | null>(null)
  /** Article whose question set is being imported from JSON. */
  const [questionsFor, setQuestionsFor] = useState<StoredArticle | null>(null)
  /** The paper that was just handed in, shown by the result screen. */
  const [submission, setSubmission] = useState<Submission | null>(null)

  const exam = useMemo(
    () => (activeArticle ? examFromArticle(activeArticle) : null),
    [activeArticle],
  )

  const goToMenu = useCallback(() => setView('menu'), [])

  /** START selects the article and opens the pre-game lobby, not the exam. */
  const openPrep = useCallback(
    (id: string) => {
      selectArticle(id)
      setView('prep')
    },
    [selectArticle],
  )

  const beginExam = useCallback(() => setView('exam'), [])

  /**
   * Hand the paper in: log the attempt, then show the marked paper.
   *
   * The record is written here rather than in the result view so the history
   * entry exists even if the candidate leaves the report immediately.
   */
  const handleSubmit = useCallback(
    (next: Submission) => {
      addRecord(
        createHistoryRecord({
          articleId: next.articleId,
          articleTitle: next.articleTitle,
          correct: next.result.correct,
          total: next.result.total,
          durationSec: next.durationSec,
          recordedAt: next.submittedAt,
        }),
      )
      setSubmission(next)
      setView('result')
    },
    [addRecord],
  )

  /**
   * Leave the report. The attempt is already in the history, so its saved
   * answers and marks are discarded here: a retry has to start on a clean paper.
   */
  const leaveResult = useCallback(
    (next: ViewId) => {
      if (submission) clearAttempt(submission.articleId)
      setSubmission(null)
      setView(next)
    },
    [clearAttempt, submission],
  )

  /** From the lobby's "no questions" guidance: go back and open the importer. */
  const goToImport = useCallback(() => {
    setView('menu')
    setShowImport(true)
  }, [])

  const openQuestions = useCallback(
    (id: string) => setQuestionsFor(articles.find((article) => article.id === id) ?? null),
    [articles],
  )

  if (view === 'prep' && activeArticle) {
    return (
      <>
        <PrepView
          article={activeArticle}
          settings={settings}
          history={history}
          onUpdateArticle={updateArticle}
          onBegin={beginExam}
          onBack={goToMenu}
          onImportArticle={goToImport}
          onImportQuestions={() => openQuestions(activeArticle.id)}
          onGenerate={() => setView('generate')}
          onReadOnly={() => setView('read')}
        />
        {questionsFor && (
          <ImportQuestionsDialog
            article={questionsFor}
            onCancel={() => setQuestionsFor(null)}
            onImport={(groups) => {
              setArticleQuestions(questionsFor.id, groups)
              setQuestionsFor(null)
            }}
          />
        )}
      </>
    )
  }

  if (view === 'read' && exam) {
    return (
      <ReadView
        exam={exam}
        settings={settings}
        onBackToPrep={() => setView('prep')}
        onExit={goToMenu}
      />
    )
  }

  if (view === 'generate' && activeArticle) {
    return (
      <>
        <GenerateView
          article={activeArticle}
          settings={llmSettings}
          onUpdateSettings={updateLlmSettings}
          onBack={() => setView('prep')}
          onExit={goToMenu}
          onImportQuestions={() => openQuestions(activeArticle.id)}
          onSave={(groups) => {
            // Same write-back the manual importer uses: the lobby's counts,
            // scope options and Begin Test all refresh from this one call.
            setArticleQuestions(activeArticle.id, groups)
            setView('prep')
          }}
        />
        {questionsFor && (
          <ImportQuestionsDialog
            article={questionsFor}
            onCancel={() => setQuestionsFor(null)}
            onImport={(groups) => {
              setArticleQuestions(questionsFor.id, groups)
              setQuestionsFor(null)
              setView('prep')
            }}
          />
        )}
      </>
    )
  }

  if (view === 'exam' && exam) {
    return (
      <ExamView
        exam={exam}
        settings={settings}
        onExit={goToMenu}
        onPracticed={touchArticle}
        onSubmit={handleSubmit}
      />
    )
  }

  if (view === 'result' && submission) {
    return (
      <ResultView
        submission={submission}
        onBackToPrep={() => leaveResult('prep')}
        onRetry={() => leaveResult('exam')}
        onExit={() => leaveResult('menu')}
      />
    )
  }

  if (view === 'history') {
    return (
      <HistoryView
        articles={articles}
        history={history}
        activeArticleId={activeId}
        onBack={goToMenu}
        onAddRecord={addRecord}
        onDeleteRecord={removeRecord}
      />
    )
  }

  if (view === 'settings') {
    return (
      <SettingsView
        settings={settings}
        articleCount={articles.length}
        recordCount={history.length}
        onUpdate={updateSettings}
        onRestoreBuiltin={restoreBuiltin}
        onResetAllProgress={resetAllProgress}
        onClearHistory={clearHistory}
        onBack={goToMenu}
      />
    )
  }

  return (
    <>
      <MainMenu
        articles={articles}
        activeId={activeId}
        history={history}
        onSelect={selectArticle}
        onStart={openPrep}
        onImport={() => setShowImport(true)}
        onDelete={(id) => setPendingDelete(articles.find((a) => a.id === id) ?? null)}
        onImportQuestions={openQuestions}
        onOpenHistory={() => setView('history')}
        onOpenSettings={() => setView('settings')}
      />

      {showImport && (
        <ImportDialog
          defaultDurationMin={settings.defaultDurationMin}
          onCancel={() => setShowImport(false)}
          onImport={(article) => {
            addArticle(article)
            setShowImport(false)
          }}
        />
      )}

      {questionsFor && (
        <ImportQuestionsDialog
          article={questionsFor}
          onCancel={() => setQuestionsFor(null)}
          onImport={(groups) => {
            setArticleQuestions(questionsFor.id, groups)
            setQuestionsFor(null)
          }}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Remove this article?"
          message={
            `“${pendingDelete.title}” (${pendingDelete.paragraphs.length} paragraphs, ` +
            `${questionCount(pendingDelete)} questions) will be removed from your library, ` +
            `together with its saved answers, marks and notes. Recorded attempts are kept.`
          }
          confirmLabel="Remove article"
          danger
          onConfirm={() => {
            removeArticle(pendingDelete.id)
            setPendingDelete(null)
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </>
  )
}
