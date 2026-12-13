import { useEffect, useId, useRef, useState } from 'react'
import type { QuestionOption } from '../types'
import { useDismiss } from '../hooks/useDismiss'
import { IconChevronDown } from './Icons'

interface AnswerSelectProps {
  options: QuestionOption[]
  value: string
  ariaLabel: string
  onChange: (value: string) => void
}

/**
 * The answer control for `select` questions (List of Headings and friends).
 *
 * A native `<select>` renders its open list with the operating system's own
 * widget — grey system chrome, the wrong font, and a scrollbar that has nothing
 * to do with the rest of this interface. The computer-delivered test draws the
 * list itself, so this component does too: a trigger styled like the other
 * answer fields, and a white panel of options using the site's design tokens.
 *
 * It is a real combobox, not a click target: arrows move the highlight, Enter
 * picks, Escape closes, Home/End jump. Focus stays on the trigger the whole
 * time, so the highlight can never scroll the answer pane out from under the
 * candidate. A visually hidden native `<select>` stays in the markup as the
 * form-field fallback for anything that does not run this component.
 */
export default function AnswerSelect({ options, value, ariaLabel, onChange }: AnswerSelectProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, options.findIndex((option) => option.value === value)),
  )
  const wrapRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const close = () => setOpen(false)
  useDismiss(wrapRef, close, open)

  // Keep the highlight on the chosen option each time the list opens.
  useEffect(() => {
    if (!open) return
    const index = options.findIndex((option) => option.value === value)
    setActiveIndex(index >= 0 ? index : 0)
  }, [open, options, value])

  const selected = options.find((option) => option.value === value)
  const showPlaceholder = !selected || selected.value === ''
  const triggerLabel = showPlaceholder
    ? selected?.label || 'Select…'
    : `${selected.value} — ${selected.label}`

  const commit = (index: number) => {
    const option = options[index]
    if (!option) return
    onChange(option.value)
    setOpen(false)
  }

  const move = (delta: number) => {
    if (options.length === 0) return
    setActiveIndex((index) => (index + delta + options.length) % options.length)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        if (!open) setOpen(true)
        else move(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        if (!open) {
          setOpen(true)
          setActiveIndex(Math.max(0, options.length - 1))
        } else {
          move(-1)
        }
        break
      case 'Home':
        event.preventDefault()
        setActiveIndex(0)
        break
      case 'End':
        event.preventDefault()
        setActiveIndex(Math.max(0, options.length - 1))
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (open) commit(activeIndex)
        else setOpen(true)
        break
      case 'Escape':
        if (open) {
          event.preventDefault()
          setOpen(false)
        }
        break
      case 'Tab':
        setOpen(false)
        break
      default:
        break
    }
  }

  return (
    <div className={`answer-select-wrap${open ? ' is-open' : ''}`} ref={wrapRef} data-answer-select>
      {/* Kept for form semantics (and for tests that assert on a real select). */}
      <select
        className="answer-select-native"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.value ? `${option.value} — ${option.label}` : option.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="answer-select"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-option-${activeIndex}` : undefined}
        onClick={() => setOpen((previous) => !previous)}
        onKeyDown={handleKeyDown}
      >
        <span className={`answer-select-value${showPlaceholder ? ' is-placeholder' : ''}`}>
          {triggerLabel}
        </span>
        <span className="answer-select-chevron" aria-hidden="true">
          <IconChevronDown size={14} />
        </span>
      </button>

      {open && (
        <ul
          className="answer-options"
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          onKeyDown={handleKeyDown}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value
            return (
              <li
                key={option.value}
                id={`${listId}-option-${index}`}
                role="option"
                aria-selected={isSelected}
                className={[
                  'answer-option',
                  isSelected ? 'is-selected' : '',
                  index === activeIndex ? 'is-active' : '',
                  option.value === '' ? 'is-placeholder' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => commit(index)}
              >
                {option.value && <span className="answer-option-key">{option.value}</span>}
                <span className="answer-option-label">{option.label}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
