import type { StoredArticle } from '../types'
import { sampleExam } from './sampleExam'

/**
 * The passage that ships with the app, expressed as a library article.
 *
 * Kept in `data/` rather than in `lib/library.ts` so that module stays free of
 * runtime imports (which lets the unit tests load it directly through Node's
 * type stripping).
 */
export function builtinArticle(): StoredArticle {
  return {
    id: sampleExam.id,
    title: sampleExam.passage.title,
    partLabel: sampleExam.passage.partLabel,
    subtitle: sampleExam.passage.subtitle,
    paragraphs: sampleExam.passage.paragraphs,
    groups: sampleExam.groups,
    durationSec: sampleExam.durationSec,
    source: 'builtin',
    createdAt: 0,
  }
}

/** Library contents used when nothing has been stored yet. */
export const INITIAL_LIBRARY: StoredArticle[] = [builtinArticle()]
