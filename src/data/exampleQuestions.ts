/**
 * The canonical example question set.
 *
 * It lives on its own so it can play two roles without drifting:
 *
 *  - the manual importer offers it to the candidate as *Load example*, which is
 *    the pasted string `EXAMPLE_QUESTIONS_JSON`;
 *  - the generation prompt embeds it as the output contract the model has to
 *    match, which is the indented `EXAMPLE_QUESTIONS_PRETTY`.
 *
 * Both strings come from this one payload, so the shape the model is shown and
 * the shape the validator accepts can never disagree. Questions 2 and 4 omit
 * `evidence` on purpose: that keeps the "missing locating sentence" warning
 * path visible to anyone reading the example.
 *
 * `explanation` is optional and shown only on the result screen after the paper
 * has been submitted; question 1 carries one so the field is documented by
 * example rather than only by prose.
 */

import type { QuestionGroup } from '../types'

export const EXAMPLE_QUESTIONS_PAYLOAD: unknown[] = [
  {
    rangeLabel: 'Questions 1\u20132',
    instruction:
      'Do the following statements agree with the information given in the passage? Write TRUE, FALSE or NOT GIVEN.',
    questions: [
      {
        number: 1,
        type: 'radio',
        prompt: 'Surface currents are powered mainly by wind.',
        options: [
          { value: 'TRUE', label: 'TRUE' },
          { value: 'FALSE', label: 'FALSE' },
          { value: 'NOT GIVEN', label: 'NOT GIVEN' },
        ],
        answer: 'TRUE',
        evidence: 'Surface currents are driven mainly by wind.',
        explanation:
          'The passage says surface currents are driven mainly by wind, so the statement agrees with it.',
      },
      {
        number: 2,
        type: 'radio',
        prompt: 'Deep currents are caused by the gravity of the moon.',
        options: [
          { value: 'TRUE', label: 'TRUE' },
          { value: 'FALSE', label: 'FALSE' },
          { value: 'NOT GIVEN', label: 'NOT GIVEN' },
        ],
        answer: 'FALSE',
      },
    ],
  },
  {
    rangeLabel: 'Questions 3\u20134',
    instruction:
      'Complete the sentences below. Choose NO MORE THAN TWO WORDS from the passage for each answer.',
    questions: [
      {
        number: 3,
        type: 'text',
        prompt: 'Surface currents are driven mainly by {{blank}}.',
        inputHint: 'NO MORE THAN TWO WORDS',
        answer: 'wind',
        evidence: 'Surface currents are driven mainly by wind.',
      },
      {
        number: 4,
        type: 'text',
        prompt: 'Deep currents are driven by differences in {{blank}}.',
        inputHint: 'NO MORE THAN TWO WORDS',
        answer: 'density',
      },
    ],
  },
]

/** Compact form, what the importer's textarea receives. */
export const EXAMPLE_QUESTIONS_JSON: string = JSON.stringify(EXAMPLE_QUESTIONS_PAYLOAD, null, 4)

/** Indented form, embedded verbatim in the generation prompt. */
export const EXAMPLE_QUESTIONS_PRETTY: string = EXAMPLE_QUESTIONS_JSON

/** The example decoded, for tests and for type-narrowed reuse. */
export function exampleQuestionGroups(): QuestionGroup[] {
  return EXAMPLE_QUESTIONS_PAYLOAD as QuestionGroup[]
}
