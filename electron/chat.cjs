'use strict'

/**
 * Chat-completions proxy.
 *
 * A renderer `fetch('https://api.deepseek.com/...')` from the packaged app is a
 * cross-origin request from `app://bundle`, and the provider does not answer the
 * CORS preflight for that origin — the request never leaves the machine. Doing
 * the same call in the main process removes CORS from the picture entirely while
 * keeping the API key out of disk: it only travels renderer → main per request.
 *
 * `net.fetch` is used rather than Node's `fetch` so the system proxy, the
 * Windows certificate store and corporate TLS policies all keep working.
 */

const { ipcMain, net } = require('electron')

/** Generous: real generation runs of 8 questions can take a minute or two. */
const REQUEST_TIMEOUT_MS = 180_000

/** requestId -> AbortController, so the Cancel button can stop the request. */
const inFlight = new Map()

function validateEndpoint(raw) {
  let url
  try {
    url = new URL(String(raw))
  } catch {
    return { error: 'The Base URL is not a valid URL.' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: `Only http:// and https:// endpoints can be called (got ${url.protocol}).` }
  }
  return { url }
}

function failure(message) {
  return { ok: false, networkError: message }
}

async function callChat(payload) {
  const endpoint = validateEndpoint(payload && payload.url)
  if (endpoint.error) return failure(endpoint.error)

  const model = typeof payload.model === 'string' ? payload.model.trim() : ''
  if (!model) return failure('No model name was supplied.')
  if (typeof payload.system !== 'string' || typeof payload.prompt !== 'string') {
    return failure('The prompt was not built correctly.')
  }

  const body = JSON.stringify({
    model,
    messages: [
      { role: 'system', content: payload.system },
      { role: 'user', content: payload.prompt },
    ],
    temperature: 0.4,
    stream: false,
  })

  const headers = { 'content-type': 'application/json' }
  if (typeof payload.apiKey === 'string' && payload.apiKey) {
    headers.authorization = `Bearer ${payload.apiKey}`
  }

  const controller = new AbortController()
  const requestId = String(payload.requestId || '')
  if (requestId) inFlight.set(requestId, controller)

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  const startedAt = Date.now()
  try {
    const response = await net.fetch(endpoint.url.toString(), {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    })
    const text = await response.text()
    return {
      ok: response.ok,
      status: response.status,
      body: text,
      elapsedMs: Date.now() - startedAt,
    }
  } catch (error) {
    if (timedOut) {
      return failure(`No answer after ${Math.round(REQUEST_TIMEOUT_MS / 1000)} seconds; the request timed out.`)
    }
    if (controller.signal.aborted) {
      return { ok: false, cancelled: true }
    }
    const reason = error && error.message ? error.message : String(error)
    return failure(reason)
  } finally {
    clearTimeout(timer)
    if (requestId) inFlight.delete(requestId)
  }
}

function registerChatIpc() {
  ipcMain.handle('ielts:chat:request', async (event, payload) => {
    try {
      return await callChat(payload || {})
    } catch (error) {
      // Never let a rejected handler surface as an opaque "Error invoking
      // remote method": report the reason and let the view show it.
      return failure(error && error.message ? error.message : String(error))
    }
  })

  ipcMain.on('ielts:chat:cancel', (event, requestId) => {
    const controller = inFlight.get(String(requestId || ''))
    if (controller) controller.abort()
    event.returnValue = Boolean(controller)
  })
}

module.exports = { registerChatIpc }
