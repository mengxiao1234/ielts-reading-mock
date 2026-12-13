/**
 * Marking engine.
 *
 * Pure functions only: no DOM, no storage, no React. Everything here works on
 * the same `QuestionGroup[]` / `AnswerMap` the exam interface already uses, so
 * the result screen, the history record and the unit tests all agree on one
 * definition of "correct".
 *
 * Marking rules (deliberately IELTS-like, and deliberately strict about what is
 * *not* forgiven):
 *
 *  - `select` / `radio`: the answer is an option value, and the control can only
 *    ever emit one of those, so the comparison is exact.
 *  - `text` (completion): the candidate types the answer, so case, leading and
 *    trailing whitespace, and runs of inner whitespace are ignored. Nothing else
 *    is: a wrong word is wrong. No spell-correction, no synonyms — the real test
 *    does not accept them either, and inventing them here would make the score a
 *    lie.
 *  - Unanswered questions are wrong (`verdict: 'blank'`), which is why the report
 *    shows "not answered" separately from "incorrect".
 */

import type {
  AnswerMap,
  AnswerVerdict,
  GradedQuestion,
  GradedSection,
  GradingResult,
  Question,
  QuestionGroup,
  QuestionType,
  TypeScore,
} from '../types'
// The `.ts` extension keeps this module loadable by `node scripts/unit-test.mjs`
// through Node's native type stripping, the same way `lib/llmSettings` does it.
import { QUESTION_TYPES, QUESTION_TYPE_LABELS, accuracyOf } from './library.ts'

/**
 * Normalise a completion answer for comparison: trim, collapse inner runs of
 * whitespace, and ignore case.
 *
 * `\s+` also folds non-breaking spaces and tabs, which is what a paste from the
 * passage tends to produce.
 */
export function normalizeAnswerText(value: string | undefined | null): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Was this answer left empty? Whitespace-only counts as empty. */
export function isBlankAnswer(value: string | undefined | null): boolean {
  return String(value ?? '').trim() === ''
}

/**
 * Is `given` the correct answer to `question`?
 *
 * A question with no answer key can never be marked correct: that would silently
 * award a mark for a question the set does not define. The importer rejects
 * such sets, so this is only a belt-and-braces guard.
 */
export function isAnswerCorrect(question: Question, given: string): boolean {
  const expected = question.answer ?? ''
  if (isBlankAnswer(expected)) return false
  if (question.type === 'text') {
    const answer = normalizeAnswerText(given)
    return answer !== '' && answer === normalizeAnswerText(expected)
  }
  // Choice answers are option values: the control emits them verbatim.
  return given === expected
}

/** Mark one question. */
export function gradeQuestion(question: Question, given: string): GradedQuestion {
  const answer = String(given ?? '').trim()
  const verdict: AnswerVerdict = answer === ''
    ? 'blank'
    : isAnswerCorrect(question, given)
      ? 'correct'
      : 'incorrect'

  return {
    number: question.number,
    type: question.type,
    prompt: question.prompt,
    given: answer,
    answer: question.answer ?? '',
    evidence: question.evidence,
    explanation: question.explanation,
    verdict,
  }
}

function emptyByType(): Record<QuestionType, TypeScore> {
  return {
    select: { correct: 0, total: 0 },
    radio: { correct: 0, total: 0 },
    text: { correct: 0, total: 0 },
  }
}

/**
 * Mark a whole paper.
 *
 * Questions keep their original numbers and are reported in the order they were
 * rendered, so the report and the question navigator can be cross-read without
 * a translation table anywhere.
 */
export function gradeAttempt(groups: QuestionGroup[], answers: AnswerMap): GradingResult {
  const byType = emptyByType()
  /** Type -> marked questions, filled in render order. */
  const collected = new Map<QuestionType, GradedQuestion[]>()

  for (const group of groups) {
    for (const question of group.questions) {
      const graded = gradeQuestion(question, answers[question.number] ?? '')
      const bucket = collected.get(question.type) ?? []
      bucket.push(graded)
      collected.set(question.type, bucket)

      byType[question.type].total += 1
      if (graded.verdict === 'correct') byType[question.type].correct += 1
    }
  }

  const sections: GradedSection[] = []
  for (const type of QUESTION_TYPES) {
    const questions = collected.get(type)
    if (!questions || questions.length === 0) continue
    sections.push({
      type,
      label: QUESTION_TYPE_LABELS[type],
      questions,
      correct: byType[type].correct,
      total: byType[type].total,
    })
  }

  const correct = sections.reduce((sum, section) => sum + section.correct, 0)
  const total = sections.reduce((sum, section) => sum + section.total, 0)
  const blank = sections.reduce(
    (sum, section) => sum + section.questions.filter((q) => q.verdict === 'blank').length,
    0,
  )

  return {
    correct,
    total,
    answered: total - blank,
    blank,
    accuracy: accuracyOf(correct, total),
    sections,
    byType,
  }
}

/** Human label for a verdict, used by the report and by the tests. */
export function verdictLabel(verdict: AnswerVerdict): string {
  if (verdict === 'correct') return 'Correct'
  if (verdict === 'blank') return 'Not answered'
  return 'Incorrect'
}

/**
 * The explanation shown under a marked question.
 *
 * `Question.explanation` wins when the set has one. Otherwise the locating
 * sentence is framed, because "the passage says X, so the key is Y" is the
 * explanation a tutor would give. A question with neither says so plainly
 * instead of inventing a reason.
 */
export function explanationFor(question: GradedQuestion): string {
  if (question.explanation && question.explanation.trim() !== '') {
    return question.explanation.trim()
  }
  if (question.evidence && question.evidence.trim() !== '') {
    return `The passage says: “${question.evidence.trim()}” — which makes “${question.answer}” the answer.`
  }
  return 'No locating sentence was supplied for this question.'
}
