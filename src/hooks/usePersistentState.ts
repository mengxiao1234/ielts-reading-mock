import { useEffect, useState } from 'react'

/**
 * useState persisted to localStorage. Keeps answers, marks and annotations
 * alive across a page refresh, which is what a candidate expects from the
 * computer-delivered test.
 */
export function usePersistentState<T>(
  key: string,
  initial: T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Storage can be full or disabled; losing persistence must not break the test.
    }
  }, [key, value])

  return [value, setValue]
}
