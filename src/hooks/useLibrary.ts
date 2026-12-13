import { useCallback, useMemo } from 'react'
import type { AppSettings, HistoryRecord, LlmSettings, StoredArticle } from '../types'
import {
  ACTIVE_ARTICLE_KEY,
  DEFAULT_SETTINGS,
  HISTORY_KEY,
  LIBRARY_KEY,
  SETTINGS_KEY,
  articleStorageKeys,
  normalizeHistory,
  normalizeLibrary,
  normalizeSettings,
  pruneQuestionScope,
  questionStateKeys,
} from '../lib/library'
import {
  DEFAULT_LLM_SETTINGS,
  LLM_SETTINGS_KEY,
  normalizeLlmSettings,
} from '../lib/llmSettings'
import { INITIAL_LIBRARY, builtinArticle } from '../data/builtinArticle'
import { usePersistentState } from './usePersistentState'

export interface LibraryApi {
  articles: StoredArticle[]
  /** Id of the article the START button will open. */
  activeId: string | null
  activeArticle: StoredArticle | null
  history: HistoryRecord[]
  settings: AppSettings
  /**
   * Endpoint / model / question mix for AI generation. Never holds the API key:
   * that lives in the generate view's own state and is not persisted anywhere.
   */
  llmSettings: LlmSettings
  selectArticle: (id: string) => void
  addArticle: (article: StoredArticle) => void
  /** Patch one article in place, e.g. its time limit or question scope. */
  updateArticle: (id: string, patch: Partial<StoredArticle>) => void
  /**
   * Replace an article's question set. Shared by the manual JSON importer and
   * the (future) AI generator.
   *
   * Answers and marks are keyed by question number, so they are cleared here:
   * the old numbering no longer refers to the same questions. Passage
   * annotations and UI preferences are left untouched.
   */
  setArticleQuestions: (id: string, groups: StoredArticle['groups']) => void
  /** Removes the article and its saved answers / marks / annotations. */
  removeArticle: (id: string) => void
  /**
   * Drop this article's answers and marks, keeping annotations and preferences.
   *
   * Used when a marked paper is left behind: the attempt is in the history and
   * on the report, so the next attempt on the same passage must start blank.
   */
  clearAttempt: (articleId: string) => void
  touchArticle: (id: string) => void
  restoreBuiltin: () => void
  addRecord: (record: HistoryRecord) => void
  removeRecord: (id: string) => void
  clearHistory: () => void
  updateSettings: (patch: Partial<AppSettings>) => void
  /** Patch the persisted (non-secret) generation configuration. */
  updateLlmSettings: (patch: Partial<LlmSettings>) => void
  resetProgress: (articleId: string) => void
  resetAllProgress: () => void
}

function clearArticleStorage(articleId: string): void {
  for (const key of articleStorageKeys(articleId)) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Storage can be disabled; nothing to clean up in that case.
    }
  }
}

/**
 * Owns the article library, attempt history and settings.
 *
 * Values are read back through the normalisers in `lib/library` so data left
 * behind by an older build (or hand-edited storage) can never crash a render.
 */
export function useLibrary(): LibraryApi {
  const [rawArticles, setArticles] = usePersistentState<StoredArticle[]>(
    LIBRARY_KEY,
    INITIAL_LIBRARY,
  )
  const [rawHistory, setHistory] = usePersistentState<HistoryRecord[]>(HISTORY_KEY, [])
  const [rawSettings, setSettings] = usePersistentState<AppSettings>(SETTINGS_KEY, DEFAULT_SETTINGS)
  const [storedActiveId, setStoredActiveId] = usePersistentState<string | null>(
    ACTIVE_ARTICLE_KEY,
    null,
  )
  const [rawLlmSettings, setLlmSettings] = usePersistentState<LlmSettings>(
    LLM_SETTINGS_KEY,
    DEFAULT_LLM_SETTINGS,
  )

  const articles = useMemo(() => normalizeLibrary(rawArticles), [rawArticles])
  const history = useMemo(() => normalizeHistory(rawHistory), [rawHistory])
  const settings = useMemo(() => normalizeSettings(rawSettings), [rawSettings])
  const llmSettings = useMemo(() => normalizeLlmSettings(rawLlmSettings), [rawLlmSettings])

  // Fall back to the first article when the stored selection is gone.
  const activeArticle = useMemo(() => {
    if (articles.length === 0) return null
    return articles.find((article) => article.id === storedActiveId) ?? articles[0]
  }, [articles, storedActiveId])

  const selectArticle = useCallback(
    (id: string) => setStoredActiveId(id),
    [setStoredActiveId],
  )

  const addArticle = useCallback(
    (article: StoredArticle) => {
      setArticles((prev) => [article, ...normalizeLibrary(prev).filter((a) => a.id !== article.id)])
      setStoredActiveId(article.id)
    },
    [setArticles, setStoredActiveId],
  )

  const removeArticle = useCallback(    (id: string) => {
      // Attempt history is kept: it is a log of what was practised, and the
      // record stores the title so it still reads correctly afterwards.
      setArticles((prev) => normalizeLibrary(prev).filter((article) => article.id !== id))
      clearArticleStorage(id)
    },
    [setArticles],
  )

  const touchArticle = useCallback(    (id: string) => {
      setArticles((prev) =>
        normalizeLibrary(prev).map((article) =>
          article.id === id ? { ...article, lastPracticedAt: Date.now() } : article,
        ),
      )
    },
    [setArticles],
  )

  const updateArticle = useCallback(
    (id: string, patch: Partial<StoredArticle>) => {
      setArticles((prev) =>
        normalizeLibrary(prev).map((article) =>
          // The id is never patchable: it is the storage prefix for progress.
          article.id === id ? { ...article, ...patch, id: article.id } : article,
        ),
      )
    },
    [setArticles],
  )

  const clearAttempt = useCallback((articleId: string) => {
    for (const key of questionStateKeys(articleId)) {
      try {
        window.localStorage.removeItem(key)
      } catch {
        // Storage can be disabled; the next mount then starts blank anyway.
      }
    }
  }, [])

  const setArticleQuestions = useCallback<LibraryApi['setArticleQuestions']>(
    (id, groups) => {
      setArticles((prev) =>
        normalizeLibrary(prev).map((article) => {
          if (article.id !== id) return article
          return {
            ...article,
            groups,
            // Drop selected types the new set no longer contains, otherwise
            // the lobby would keep a filter that has no row to untick and the
            // passage would look empty even though it now has questions.
            questionScope: pruneQuestionScope(groups, article.questionScope),
          }
        }),
      )
      for (const key of questionStateKeys(id)) {
        try {
          window.localStorage.removeItem(key)
        } catch {
          // Storage can be disabled; nothing to clean up in that case.
        }
      }
    },
    [setArticles],
  )

  const restoreBuiltin = useCallback(() => {
    const builtin = builtinArticle()
    setArticles((prev) => {
      const others = normalizeLibrary(prev).filter((article) => article.id !== builtin.id)
      return [builtin, ...others]
    })
    setStoredActiveId(builtin.id)
  }, [setArticles, setStoredActiveId])

  const addRecord = useCallback(
    (record: HistoryRecord) => {
      setHistory((prev) => [record, ...normalizeHistory(prev)])
      setArticles((prev) =>
        normalizeLibrary(prev).map((article) =>
          article.id === record.articleId ? { ...article, lastPracticedAt: record.recordedAt } : article,
        ),
      )
    },
    [setHistory, setArticles],
  )

  const removeRecord = useCallback(
    (id: string) => setHistory((prev) => normalizeHistory(prev).filter((record) => record.id !== id)),
    [setHistory],
  )

  const clearHistory = useCallback(() => setHistory([]), [setHistory])

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) =>
      setSettings((prev) => normalizeSettings({ ...normalizeSettings(prev), ...patch })),
    [setSettings],
  )

  const updateLlmSettings = useCallback(
    (patch: Partial<LlmSettings>) =>
      setLlmSettings((prev) => normalizeLlmSettings({ ...normalizeLlmSettings(prev), ...patch })),
    [setLlmSettings],
  )

  const resetProgress = useCallback((articleId: string) => clearArticleStorage(articleId), [])

  const resetAllProgress = useCallback(() => {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('ielts-reading:')) continue
      if (/:(answers|marked|annotations|labelStyle|fontScale|splitRatio)$/.test(key)) {
        try {
          window.localStorage.removeItem(key)
        } catch {
          // ignore
        }
      }
    }
  }, [])

  return useMemo(
    () => ({
      articles,
      activeId: activeArticle?.id ?? null,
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
      resetProgress,
      resetAllProgress,
    }),
    [
      articles,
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
      resetProgress,
      resetAllProgress,
    ],
  )
}
