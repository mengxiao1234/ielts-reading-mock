/**
 * Live-transport check: the real network path, without a third-party key.
 *
 * Starts a local OpenAI-compatible endpoint and drives `createChatCompletion`
 * plus the whole `generateQuestions` chain against it over real HTTP. That
 * exercises exactly what the offline mock replaces: URL building, the
 * Authorization header, the request body, response parsing, validation and
 * error mapping.
 *
 *   node scripts/live-check.mjs
 */
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 8787
const KEY = 'local-test-key'

const { EXAMPLE_QUESTIONS_JSON } = await import(
  pathToFileURL(join(ROOT, 'src/data/exampleQuestions.ts')).href
)
const { createChatCompletion, generateQuestions } = await import(
  pathToFileURL(join(ROOT, 'src/lib/generate.ts')).href
)
const { DEFAULT_LLM_SETTINGS } = await import(
  pathToFileURL(join(ROOT, 'src/lib/llmSettings.ts')).href
)

const calls = []
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const server = createServer((request, response) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    connection: 'close',
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204, cors)
    response.end()
    return
  }

  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    calls.push({ url: request.url, auth: request.headers.authorization, body })

    if (request.url === '/rejected/chat/completions') {
      response.writeHead(401, { ...cors, 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Invalid API key' } }))
      return
    }
    if (request.url === '/broken/chat/completions') {
      response.writeHead(200, { ...cors, 'content-type': 'application/json' })
      response.end(JSON.stringify({ choices: [{ message: { content: 'not json at all' } }] }))
      return
    }
    if (request.headers.authorization !== `Bearer ${KEY}`) {
      response.writeHead(401, { ...cors, 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'bad key' } }))
      return
    }

    response.writeHead(200, { ...cors, 'content-type': 'application/json' })
    response.end(
      JSON.stringify({
        choices: [{ message: { role: 'assistant', content: EXAMPLE_QUESTIONS_JSON } }],
        usage: { prompt_tokens: 1200, completion_tokens: 500 },
      }),
    )
  })
})

await new Promise((done) => server.listen(PORT, '127.0.0.1', done))

const settings = { ...DEFAULT_LLM_SETTINGS, baseUrl: `http://127.0.0.1:${PORT}` }
const article = {
  title: 'Ocean Currents',
  paragraphs: [
    { id: 'p1', label: 'A', text: 'Surface currents are driven mainly by wind.' },
    { id: 'p2', label: 'B', text: 'Deep currents are driven by differences in density.' },
  ],
}

// 1. A single call through the real transport.
const response = await createChatCompletion({
  url: `${settings.baseUrl}/chat/completions`,
  apiKey: KEY,
  model: settings.model,
  system: 'system prompt',
  prompt: 'user prompt',
})
check('the transport returns the message content', response.text === EXAMPLE_QUESTIONS_JSON)
check('the transport reports token usage', response.usage?.promptTokens === 1200,
  JSON.stringify(response.usage))

const first = calls[0]
check('the request hits the chat-completions path', first.url === '/chat/completions', first.url)
check('the request sends a bearer token', first.auth === `Bearer ${KEY}`, String(first.auth))
const sent = JSON.parse(first.body)
check('the request names the configured model', sent.model === settings.model, sent.model)
check('the request sends system + user messages', sent.messages?.length === 2,
  JSON.stringify((sent.messages ?? []).map((message) => message.role)))
check('the request is not streaming', sent.stream === false, String(sent.stream))

// 2. The whole chain against the same endpoint. The endpoint always answers
//    with the example set (2 multiple choice + 2 completion), so the mix has to
//    be that one for the conformance check to pass.
const exampleMix = { select: 0, radio: 2, text: 2 }
const generated = await generateQuestions({
  article,
  settings: { ...settings, typeCounts: exampleMix },
  apiKey: KEY,
  chat: createChatCompletion,
})
check('the full chain validates the live endpoint answer', generated.ok, JSON.stringify(generated.errors.slice(0, 2)))
check('the live answer is parsed into 2 groups', generated.summary.groups === 2, String(generated.summary.groups))
check('the live answer yields 4 questions', generated.summary.questions === 4, String(generated.summary.questions))
check('the live answer matched the requested mix', generated.mismatches.length === 0,
  JSON.stringify(generated.mismatches))
check('the live answer needed no retry', generated.attempts === 1, String(generated.attempts))
const chainPrompt = JSON.parse(calls[1].body).messages[1].content
check('the prompt carried the passage', chainPrompt.includes('Ocean Currents'))
check('the prompt carried the per-type counts',
  chainPrompt.includes('Question mix (must match exactly): radio=2, text=2.'),
  chainPrompt.split('\n').filter((line) => line.startsWith('Question mix')).join(''))

// 2b. A mix the endpoint's fixed answer cannot satisfy is rejected, and the
//     retry quotes the deviation back.
const mismatched = await generateQuestions({
  article,
  settings: { ...settings, typeCounts: { select: 3, radio: 2, text: 0 } },
  apiKey: KEY,
  chat: createChatCompletion,
})
check('a live answer that misses the mix is rejected', !mismatched.ok)
check('the mix deviation is reported per type',
  mismatched.mismatches.map((mismatch) => mismatch.type).join(',') === 'select,text',
  mismatched.mismatches.map((mismatch) => `${mismatch.type} ${mismatch.actual}/${mismatch.requested}`).join(', '))
check('the mismatch retry quoted the deviation',
  JSON.parse(calls[calls.length - 1].body).messages[1].content.includes('byType.select'))

// 3. A 401 is reported as a readable error, not an exception with no context.
await (async () => {
  try {
    await createChatCompletion({
      url: `http://127.0.0.1:${PORT}/rejected/chat/completions`,
      apiKey: KEY,
      model: settings.model,
      system: 'x',
      prompt: 'y',
    })
    check('a 401 is surfaced as an error', false, 'no error thrown')
  } catch (error) {
    check('a 401 is surfaced with a helpful message',
      /rejected the API key/.test(error.message) && /Invalid API key/.test(error.message),
      error.message)
  }
})()

// 4. Non-JSON model output is retried, then reported with the raw text.
const brokenSettings = { ...settings, baseUrl: `http://127.0.0.1:${PORT}/broken` }
const broken = await generateQuestions({
  article,
  settings: brokenSettings,
  apiKey: KEY,
  chat: createChatCompletion,
})
check('unparseable model output is retried once', broken.attempts === 2, String(broken.attempts))
check('unparseable output is reported with the raw text',
  !broken.ok && broken.raw === 'not json at all', String(broken.raw))
check('the retry quoted the validator complaint',
  JSON.parse(calls[calls.length - 1].body).messages[1].content.includes('REJECTED BY THE VALIDATOR'))

server.close()
console.log(`\nLIVE_RESULT=${failures.length === 0 ? 'PASS' : 'FAIL'}`)
if (failures.length > 0) process.exitCode = 1
