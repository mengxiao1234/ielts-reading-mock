/**
 * Renderer side of the desktop shell.
 *
 * In the packaged app the preload script exposes `window.ieltsDesktop`. This
 * module turns that narrow bridge into the two things the app already knows how
 * to use:
 *
 *  1. a `localStorage`-shaped store backed by `storage.json` in the user data
 *     folder (`installDesktopStorage`, called once before React mounts);
 *  2. a `ChatFn` that sends generation requests through the main process
 *     (`desktopChat`), which is how the packaged build gets around CORS.
 *
 * In a plain browser both functions are inert: `desktopBridge()` returns null and
 * the app keeps using the real `localStorage` and the browser `fetch`.
 */

import type { ChatFn, ChatRequest, ChatResponse } from '../types'
import { GenerationError, describeChatError, readChatCompletion } from './generate'

/** One chat request forwarded to the main process. */
interface DesktopChatPayload {
  requestId: string
  url: string
  apiKey: string
  model: string
  system: string
  prompt: string
}

/** The main process's reply; it never throws across IPC. */
interface DesktopChatReply {
  ok?: boolean
  status?: number
  body?: string
  networkError?: string
  cancelled?: boolean
  elapsedMs?: number
}

/** Where the progress file lives, as reported by the main process. */
export interface DesktopStorageInfo {
  path: string
  directory?: string
  fresh: boolean
  keys: number
  bytes: number
  savedAt?: number
  writes?: number
  error?: string | null
}

export interface DesktopBridge {
  isDesktop?: boolean
  versions?: () => { app: string; electron: string }
  storage: {
    get: (key: string) => string | null
    set: (key: string, value: string) => boolean
    remove: (key: string) => boolean
    clear: () => boolean
    keys: () => string[]
    flush: () => { path: string; keys: number; bytes: number; error: string | null }
    info: () => DesktopStorageInfo
    reveal: () => DesktopStorageInfo
    importLegacy: (entries: Record<string, string>) => { imported: number } & DesktopStorageInfo
  }
  chat: {
    request: (payload: DesktopChatPayload) => Promise<DesktopChatReply>
    cancel: (requestId: string) => boolean
  }
}

/**
 * Keys the app owns. Used only for the one-time copy out of an older build's
 * `localStorage`, so unrelated storage never gets dragged into the data file.
 */
const LEGACY_KEY_PATTERN = /^(ielts-reading:|.+:(answers|marked|annotations|labelStyle|fontScale|splitRatio)$)/

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null
  const bridge = (window as unknown as { ieltsDesktop?: DesktopBridge }).ieltsDesktop
  if (!bridge || !bridge.storage || !bridge.chat) return null
  return bridge
}

/** True when the page is running inside the packaged desktop app. */
export function isDesktopApp(): boolean {
  return desktopBridge() !== null
}

/**
 * What the interface should call the place progress is kept.
 *
 * The same React code runs in a browser tab and inside the desktop shell, so
 * copy that says "this browser" would be wrong in one of them.
 */
export function storagePlaceLabel(): string {
  return isDesktopApp() ? 'this app' : 'this browser'
}

interface DesktopWindow extends Window {
  __ieltsDesktopStorageInstalled?: boolean
}

/**
 * Read whatever the previous (browser-based) build left in this profile's
 * `localStorage`. Only called when `storage.json` does not exist yet, so it can
 * never bring back data the candidate deleted later on purpose.
 */
function collectLegacyEntries(): Record<string, string> {
  const entries: Record<string, string> = {}
  try {
    const legacy = window.localStorage
    for (let index = 0; index < legacy.length; index += 1) {
      const key = legacy.key(index)
      if (!key || !LEGACY_KEY_PATTERN.test(key)) continue
      const value = legacy.getItem(key)
      if (typeof value === 'string') entries[key] = value
    }
  } catch {
    // Storage can be disabled; there is nothing to migrate in that case.
  }
  return entries
}

/**
 * A `Storage` implementation whose values live in the protocol store.
 *
 * Data keys are re-declared as own enumerable properties, exactly like the real
 * `localStorage` does, because `useLibrary.resetAllProgress()` enumerates
 * `Object.keys(window.localStorage)` to find per-article keys.
 */
function createDesktopStorage(backing: DesktopBridge['storage']): Storage {
  const values = new Map<string, string>()
  for (const key of backing.keys()) {
    const value = backing.get(key)
    if (typeof value === 'string') values.set(key, value)
  }

  const expose = (key: string, value: string | null) => {
    if (value === null) {
      // `delete` only works on configurable properties (they are).
      delete (storage as unknown as Record<string, unknown>)[key]
      return
    }
    Object.defineProperty(storage, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    })
  }

  const api = {
    get length(): number {
      return values.size
    },
    key: (index: number): string | null => Array.from(values.keys())[index] ?? null,
    getItem: (key: string): string | null => values.get(String(key)) ?? null,
    setItem: (key: string, value: string): void => {
      const safeKey = String(key)
      const safeValue = String(value)
      values.set(safeKey, safeValue)
      expose(safeKey, safeValue)
      backing.set(safeKey, safeValue)
    },
    removeItem: (key: string): void => {
      const safeKey = String(key)
      values.delete(safeKey)
      expose(safeKey, null)
      backing.remove(safeKey)
    },
    clear: (): void => {
      for (const key of [...values.keys()]) expose(key, null)
      values.clear()
      backing.clear()
    },
  }

  const storage = Object.create(api) as Storage
  for (const [key, value] of values) {
    Object.defineProperty(storage, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    })
  }
  return storage
}

export interface DesktopStorageReport {
  installed: boolean
  path: string | null
  migratedKeys: number
  error?: string
}

/**
 * Swap `window.localStorage` for the file-backed store. Must run before React
 * mounts: every persisted value is read inside a `useState` initialiser.
 */
export function installDesktopStorage(): DesktopStorageReport {
  const bridge = desktopBridge()
  if (!bridge) return { installed: false, path: null, migratedKeys: 0 }

  const marker = window as DesktopWindow
  if (marker.__ieltsDesktopStorageInstalled) {
    return { installed: true, path: bridge.storage.info().path, migratedKeys: 0 }
  }

  let info = bridge.storage.info()
  let migratedKeys = 0
  if (info.fresh) {
    // The very first run in the desktop shell: adopt an older build's data if
    // this profile has any, then write it straight to the file.
    const legacy = collectLegacyEntries()
    const count = Object.keys(legacy).length
    if (count > 0) {
      const result = bridge.storage.importLegacy(legacy)
      migratedKeys = result.imported ?? 0
      info = bridge.storage.info()
    }
  }

  try {
    Object.defineProperty(window, 'localStorage', {
      value: createDesktopStorage(bridge.storage),
      configurable: true,
    })
  } catch (error) {
    return {
      installed: false,
      path: info.path,
      migratedKeys,
      error: error instanceof Error ? error.message : String(error),
    }
  }

  marker.__ieltsDesktopStorageInstalled = true

  // The main process flushes on window close and on quit; this covers a reload
  // (F5 / Ctrl+R), which tears the renderer down without closing the window.
  const flush = () => {
    try {
      bridge.storage.flush()
    } catch {
      // A failed flush must never take the interface down with it.
    }
  }
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)

  return { installed: true, path: info.path, migratedKeys }
}

/** An error `isAbort()` in `lib/generate` recognises as a cancellation. */
function abortError(): Error {
  const error = new Error('The request was cancelled.')
  error.name = 'AbortError'
  return error
}

/**
 * `ChatFn` for the desktop build: the request crosses IPC and is sent by the
 * main process, so the renderer never makes a cross-origin call.
 */
export const desktopChat: ChatFn = async (request: ChatRequest): Promise<ChatResponse> => {
  const bridge = desktopBridge()
  if (!bridge) {
    throw new GenerationError(
      'The desktop bridge is not available, so the request could not be sent.',
    )
  }
  if (request.signal?.aborted) throw abortError()

  const requestId = `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const cancel = () => {
    try {
      bridge.chat.cancel(requestId)
    } catch {
      // Nothing to cancel if the request already finished.
    }
  }
  request.signal?.addEventListener('abort', cancel)

  try {
    const reply = await bridge.chat.request({
      requestId,
      url: request.url,
      apiKey: request.apiKey,
      model: request.model,
      system: request.system,
      prompt: request.prompt,
    })

    if (reply.cancelled || request.signal?.aborted) throw abortError()

    if (reply.networkError) {
      throw new GenerationError(
        `Could not reach ${request.url}. Check the Base URL, your connection and any proxy setting. (${reply.networkError})`,
      )
    }

    const status = typeof reply.status === 'number' ? reply.status : 0
    if (!reply.ok || status < 200 || status >= 300) {
      throw new GenerationError(describeChatError(status, reply.body ?? ''))
    }

    return readChatCompletion(reply.body ?? '')
  } finally {
    request.signal?.removeEventListener('abort', cancel)
  }
}
