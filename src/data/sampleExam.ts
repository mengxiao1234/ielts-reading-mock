import type { Exam } from '../types'

/**
 * Built-in demo content.
 *
 * STAGE 1 NOTE — the 13 questions below are hand-written placeholders. They
 * exist so the computer-delivered interface can be exercised end to end.
 * Stage 8 added the marking engine (`lib/grading`), so these `answer` values are
 * now scored when the paper is submitted; nothing reveals them on the practice
 * screen, only on the result page after hand-in.
 */

const PASSAGE_PARAGRAPHS = [
  'For most of human history the ocean was imagined as a realm of silence. Jacques Cousteau\'s 1956 film The Silent World fixed that idea in the popular mind, and the phrase has proved remarkably durable. In reality the sea is one of the loudest places on the planet. Rain, breaking waves, shifting ice and the calls of marine animals combine into a continuous acoustic background, and below a certain depth sound carries with an efficiency that has no equivalent in air.',
  'The physics behind this is counter-intuitive. Light is absorbed by seawater within tens of metres, which is why the deep ocean is dark. Sound behaves quite differently. Its absorption depends on frequency, and low-frequency sound can travel for hundreds or even thousands of kilometres because seawater attenuates it only weakly. In the 1940s navy researchers discovered that a layer of water at roughly 600 to 1,200 metres depth traps acoustic energy. Pressure increases with depth and raises the speed of sound, while temperature falls and lowers it. Between these opposing gradients lies a minimum at which rays of sound are continually bent back towards the centre, so a signal can travel enormous distances without touching the surface or the seabed. The layer became known as the sound channel.',
  'Military interest drove the first systematic study of ocean acoustics. During the Cold War the United States installed arrays of hydrophones on the seabed, a network known as the Sound Surveillance System, or SOSUS, in order to detect submarines at ranges of thousands of kilometres. The system was declassified in 1991, and oceanographers realised that instruments built to find submarines could also be used to listen to the planet. Since then hydrophone arrays have recorded earthquakes, volcanic eruptions, icebergs calving off Antarctica and even the low rumble of distant storms.',
  'The ocean\'s most sophisticated listeners, however, are not human. Toothed whales and dolphins produce rapid clicks and use the returning echoes to build an acoustic picture of their surroundings, a faculty known as echolocation. Baleen whales take the opposite approach. They emit low-frequency calls, some of them below the range of human hearing, that can carry across entire ocean basins. Humpback whales sing structured songs which change gradually from year to year, and blue whale calls have been detected by instruments more than 3,000 kilometres away.',
  'This acoustic world is now being altered. Commercial shipping has roughly doubled in volume since 1970, and the low-frequency noise produced by propellers falls squarely within the range that baleen whales use to communicate. Because low-frequency sound travels so far, a single busy shipping lane can raise background noise across an entire ocean basin. Scientists describe the result as an acoustic fog: the sounds are still produced, but they no longer carry as far as they once did.',
  'The consequences are not yet fully understood, but the evidence is accumulating. Studies of North Atlantic right whales show that the animals raise the pitch and volume of their calls when background noise increases, a response that costs energy. In busy waters the distance over which a mother and calf can hear one another may shrink by as much as two-thirds. Other research has linked exposure to intense noise with elevated stress hormones and, in extreme cases, with disorientation that contributes to strandings.',
  'Quieting the ocean is harder than it sounds, because a ship\'s noise is largely a by-product of moving cargo rather than a deliberate design choice. Yet there are practical options. Slowing vessels by a few knots reduces radiated noise substantially, and redesigning propellers can reduce it further. In 2017 the port of Vancouver began offering reduced harbour fees to quieter ships, the first scheme of its kind in the world. Researchers have also proposed shipping corridors that steer traffic away from sensitive habitats.',
  'The next generation of instruments may change the picture again. Distributed acoustic sensing uses ordinary fibre-optic cables, including the thousands of kilometres already lying on the seabed, as arrays of thousands of virtual microphones. Because the cables are already in place, the technique is remarkably cheap, and it promises a continuous, basin-scale record of ocean sound. For a discipline that began by borrowing the navy\'s ears, that would be a remarkable inversion: the ocean would at last be listening to itself.',
]

const PARAGRAPH_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

const HEADINGS = [
  { value: 'i', label: 'The rising cost of ocean freight' },
  { value: 'ii', label: 'A layer of water that carries sound across oceans' },
  { value: 'iii', label: 'Evidence that noise harms marine mammals' },
  { value: 'iv', label: 'Hunting with echoes: how toothed whales navigate' },
  { value: 'v', label: 'From submarine detection to earth science' },
  { value: 'vi', label: 'Practical steps towards a quieter ocean' },
  { value: 'vii', label: 'A mistaken belief about a silent sea' },
  { value: 'viii', label: 'Growing noise from global trade' },
]

export const sampleExam: Exam = {
  id: 'demo-passage-1',
  title: 'Academic Reading — Passage 1',
  // 20 minutes: the recommended time for one passage. Change to 3600 for a
  // full three-passage mock once more passages are imported.
  durationSec: 20 * 60,
  passage: {
    partLabel: 'READING PASSAGE 1',
    title: 'Charting the Deep: How Sound Reveals the Ocean',
    subtitle: 'You should spend about 20 minutes on Questions 1–13, which are based on Reading Passage 1 below.',
    paragraphs: PASSAGE_PARAGRAPHS.map((text, i) => ({
      id: `p${i + 1}`,
      label: PARAGRAPH_LABELS[i],
      text,
    })),
  },
  groups: [
    {
      id: 'g1',
      rangeLabel: 'Questions 1–5',
      instruction:
        'Reading Passage 1 has eight paragraphs, A–H. Choose the correct heading for paragraphs B–F from the list of headings below. Write the correct number, i–viii, in boxes 1–5.',
      referenceList: {
        title: 'List of Headings',
        items: HEADINGS,
      },
      questions: [
        {
          id: 'q1',
          number: 1,
          type: 'select',
          prompt: 'Paragraph B',
          options: [{ value: '', label: 'Select…' }, ...HEADINGS],
          answer: 'ii',
        },
        {
          id: 'q2',
          number: 2,
          type: 'select',
          prompt: 'Paragraph C',
          options: [{ value: '', label: 'Select…' }, ...HEADINGS],
          answer: 'v',
        },
        {
          id: 'q3',
          number: 3,
          type: 'select',
          prompt: 'Paragraph D',
          options: [{ value: '', label: 'Select…' }, ...HEADINGS],
          answer: 'iv',
        },
        {
          id: 'q4',
          number: 4,
          type: 'select',
          prompt: 'Paragraph E',
          options: [{ value: '', label: 'Select…' }, ...HEADINGS],
          answer: 'viii',
        },
        {
          id: 'q5',
          number: 5,
          type: 'select',
          prompt: 'Paragraph F',
          options: [{ value: '', label: 'Select…' }, ...HEADINGS],
          answer: 'iii',
        },
      ],
    },
    {
      id: 'g2',
      rangeLabel: 'Questions 6–9',
      instruction:
        'Do the following statements agree with the information given in Reading Passage 1? In boxes 6–9 write TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, or NOT GIVEN if there is no information on this.',
      questions: [
        {
          id: 'q6',
          number: 6,
          type: 'radio',
          prompt: 'Sound travels further through seawater than light does.',
          options: [
            { value: 'TRUE', label: 'TRUE' },
            { value: 'FALSE', label: 'FALSE' },
            { value: 'NOT GIVEN', label: 'NOT GIVEN' },
          ],
          answer: 'TRUE',
        },
        {
          id: 'q7',
          number: 7,
          type: 'radio',
          prompt: 'The sound channel was discovered before the Second World War.',
          options: [
            { value: 'TRUE', label: 'TRUE' },
            { value: 'FALSE', label: 'FALSE' },
            { value: 'NOT GIVEN', label: 'NOT GIVEN' },
          ],
          answer: 'FALSE',
        },
        {
          id: 'q8',
          number: 8,
          type: 'radio',
          prompt: 'Blue whale calls have been recorded over distances greater than 3,000 kilometres.',
          options: [
            { value: 'TRUE', label: 'TRUE' },
            { value: 'FALSE', label: 'FALSE' },
            { value: 'NOT GIVEN', label: 'NOT GIVEN' },
          ],
          answer: 'TRUE',
        },
        {
          id: 'q9',
          number: 9,
          type: 'radio',
          prompt: 'Shipping noise has caused a decline in the number of North Atlantic right whales.',
          options: [
            { value: 'TRUE', label: 'TRUE' },
            { value: 'FALSE', label: 'FALSE' },
            { value: 'NOT GIVEN', label: 'NOT GIVEN' },
          ],
          answer: 'NOT GIVEN',
        },
      ],
    },
    {
      id: 'g3',
      rangeLabel: 'Questions 10–13',
      instruction:
        'Complete the sentences below. Choose NO MORE THAN TWO WORDS from the passage for each answer.',
      questions: [
        {
          id: 'q10',
          number: 10,
          type: 'text',
          prompt: 'The deep ocean is dark because seawater {{blank}} light within a short distance.',
          inputHint: 'NO MORE THAN TWO WORDS',
          answer: 'absorbs',
        },
        {
          id: 'q11',
          number: 11,
          type: 'text',
          prompt:
            'Navy researchers found that acoustic energy is trapped in a layer of water known as the {{blank}}.',
          inputHint: 'NO MORE THAN TWO WORDS',
          answer: 'sound channel',
        },
        {
          id: 'q12',
          number: 12,
          type: 'text',
          prompt: 'Humpback whale songs change {{blank}} from one year to the next.',
          inputHint: 'NO MORE THAN TWO WORDS',
          answer: 'gradually',
        },
        {
          id: 'q13',
          number: 13,
          type: 'text',
          prompt:
            'In 2017 the port of Vancouver introduced lower fees for ships that were {{blank}}.',
          inputHint: 'NO MORE THAN TWO WORDS',
          answer: 'quieter',
        },
      ],
    },
  ],
}

/** Flat list of every question, in navigator order. */
export const allQuestions = sampleExam.groups.flatMap((group) => group.questions)
