'use strict'

/**
 * File-backed replacement for `localStorage`.
 *
 * The renderer keeps using the exact same `window.localStorage` API and the exact
 * same JSON payloads it always has; only the destination changes. That keeps the
 * storage shape (and every `normalize*` / migration path in `src/lib`) untouched
 * while moving the truth into a file a human can copy, back up or inspect:
 *
 *   %APPDATA%\IELTS Reading Mock\storage.json
 *
 * Writes are write-through in memory and debounced (~120 ms) to disk, then
 * flushed synchronously when the window closes or the app quits, so closing the
 * app right after answering cannot lose the last click.
 */

const { app, ipcMain, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const FILE_NAME = 'storage.json'
const SCHEMA_VERSION = 1
const WRITE_DEBOUNCE_MS = 120
/** Refuse absurd values rather than trying to write a 100 MB string. */
const MAX_VALUE_LENGTH = 8 * 1024 * 1024

let filePath = ''
/** key -> raw JSON string, exactly what the renderer would have stored. */
let entries = new Map()
/** True until the renderer has written anything (or a file already existed). */
let fresh = true
let writeTimer = null
let lastError = null
let lastWriteAt = 0
let writeCount = 0

function storageFilePath() {
  if (!filePath) filePath = path.join(app.getPath('userData'), FILE_NAME)
  return filePath
}

function readFileIntoMemory() {
  const target = storageFilePath()
  fresh = !fs.existsSync(target)
  entries = new Map()
  lastError = null
  if (fresh) return

  let raw
  try {
    raw = fs.readFileSync(target, 'utf8')
  } catch (error) {
    lastError = `Could not read ${target}: ${error.message}`
    console.error('[storage]', lastError)
    fresh = true
    return
  }

  try {
    const decoded = JSON.parse(raw)
    const data = decoded && typeof decoded === 'object' ? decoded.data : null
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('missing "data" object')
    }
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'string') entries.set(key, value)
    }
    // A readable file with no keys is still "existing": only a missing file
    // means the app is really starting for the first time.
    fresh = entries.size === 0 && !decoded.savedAt
  } catch (error) {
    // Keep the damaged file for diagnosis instead of overwriting it.
    const quarantine = `${target}.corrupt-${Date.now()}`
    try {
      fs.renameSync(target, quarantine)
      console.error(`[storage] unreadable storage.json kept as ${quarantine}: ${error.message}`)
    } catch {
      console.error('[storage] unreadable storage.json could not be moved aside:', error.message)
    }
    entries = new Map()
    fresh = true
    lastError = `storage.json could not be parsed (${error.message}); a fresh file was started.`
  }
}

function serialize() {
  const data = {}
  for (const key of [...entries.keys()].sort()) data[key] = entries.get(key)
  return JSON.stringify(
    {
      schema: SCHEMA_VERSION,
      note: 'IELTS Reading Mock progress store. Values are the JSON strings the app writes to localStorage.',
      savedAt: new Date().toISOString(),
      keys: entries.size,
      data,
    },
    null,
    2,
  )
}

/** Write immediately, atomically (temp file + rename). */
function flushStorage() {
  if (writeTimer) {
    clearTimeout(writeTimer)
    writeTimer = null
  }
  const target = storageFilePath()
  const payload = serialize()
  const temporary = `${target}.tmp`
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(temporary, payload, 'utf8')
    fs.renameSync(temporary, target)
    fresh = false
    lastError = null
    lastWriteAt = Date.now()
    writeCount += 1
    return { path: target, keys: entries.size, bytes: Buffer.byteLength(payload), error: null }
  } catch (error) {
    lastError = `Could not write ${target}: ${error.message}`
    console.error('[storage]', lastError)
    return { path: target, keys: entries.size, bytes: 0, error: lastError }
  }
}

function scheduleWrite() {
  if (writeTimer) return
  writeTimer = setTimeout(() => {
    writeTimer = null
    flushStorage()
  }, WRITE_DEBOUNCE_MS)
  // Never keep the app alive just to flush.
  if (typeof writeTimer.unref === 'function') writeTimer.unref()
}

function describeStorage() {
  const target = storageFilePath()
  let bytes = 0
  try {
    bytes = fs.statSync(target).size
  } catch {
    bytes = 0
  }
  return {
    path: target,
    directory: path.dirname(target),
    fresh,
    keys: entries.size,
    bytes,
    savedAt: lastWriteAt,
    writes: writeCount,
    error: lastError,
  }
}

function coerceKey(key) {
  if (typeof key !== 'string' || key.length === 0) return null
  return key
}

/**
 * Every channel is synchronous on purpose: `localStorage` is synchronous, and
 * the renderer's storage reads happen during a React render. An async bridge
 * would return `undefined` for the first paint of every persisted value.
 */
function registerStorageIpc() {
  readFileIntoMemory()

  ipcMain.on('ielts:storage:get', (event, key) => {
    const safe = coerceKey(key)
    event.returnValue = safe === null ? null : entries.get(safe) ?? null
  })

  ipcMain.on('ielts:storage:set', (event, key, value) => {
    const safe = coerceKey(key)
    if (safe === null || typeof value !== 'string' || value.length > MAX_VALUE_LENGTH) {
      event.returnValue = false
      return
    }
    entries.set(safe, value)
    scheduleWrite()
    event.returnValue = true
  })

  ipcMain.on('ielts:storage:remove', (event, key) => {
    const safe = coerceKey(key)
    if (safe !== null) entries.delete(safe)
    scheduleWrite()
    event.returnValue = true
  })

  ipcMain.on('ielts:storage:clear', (event) => {
    entries.clear()
    scheduleWrite()
    event.returnValue = true
  })

  ipcMain.on('ielts:storage:keys', (event) => {
    event.returnValue = [...entries.keys()]
  })

  ipcMain.on('ielts:storage:flush', (event) => {
    event.returnValue = flushStorage()
  })

  ipcMain.on('ielts:storage:info', (event) => {
    event.returnValue = describeStorage()
  })

  ipcMain.on('ielts:storage:reveal', (event) => {
    const target = storageFilePath()
    if (fs.existsSync(target)) shell.showItemInFolder(target)
    else shell.openPath(path.dirname(target))
    event.returnValue = describeStorage()
  })

  /**
   * One-way migration of `localStorage` data written by an older build (the
   * pre-Electron browser version, or a desktop build from before this file
   * existed). Only used when the JSON file is missing, so it can never
   * resurrect data the candidate deleted on purpose.
   */
  ipcMain.on('ielts:storage:import', (event, incoming) => {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      event.returnValue = { imported: 0 }
      return
    }
    let imported = 0
    for (const [key, value] of Object.entries(incoming)) {
      if (typeof key !== 'string' || !key) continue
      if (typeof value !== 'string' || value.length > MAX_VALUE_LENGTH) continue
      if (entries.has(key)) continue
      entries.set(key, value)
      imported += 1
    }
    if (imported > 0) flushStorage()
    event.returnValue = { imported, ...describeStorage() }
  })
}

module.exports = {
  describeStorage,
  flushStorage,
  registerStorageIpc,
  storageFilePath,
}
