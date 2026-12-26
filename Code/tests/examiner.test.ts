import { afterEach, expect, test } from 'bun:test'
import app from '../src/worker/index'

const ENV = { GEMINI_API_KEY: 'test-key' }
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function mockGemini(payload: unknown, capture?: (body: string) => void) {
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    capture?.(String(init?.body ?? ''))
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }) as unknown as typeof fetch
}

function examiner(body: unknown, env: unknown = ENV) {
  return app.request(
    'https://example.test/api/examiner',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    env as never,
  )
}

test('examiner reports when the cloud is not configured, and rejects bad requests', async () => {
  const missing = await examiner({ mode: 'plan', files: [] }, {})
  expect(missing.status).toBe(503)
  expect((await missing.json()).error).toContain('GEMINI_API_KEY')

  const unknown = await examiner({ mode: 'dance' })
  expect(unknown.status).toBe(400)

  const malformed = await app.request(
    'https://example.test/api/examiner',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' },
    ENV as never,
  )
  expect(malformed.status).toBe(400)

  const oversized = await examiner({ mode: 'grade', question: 'x'.repeat(230 * 1024) })
  expect(oversized.status).toBe(413)
})

test('plan keeps only questions that point to real files and lines, and carries the no-buttery rules', async () => {
  let sent = ''
  mockGemini(
    {
      questions: [
        { kind: 'line', file: 'app.py', line: 2, tag: 'Line check', prompt: 'What is x on line 2?', answer: 'x is 1.' },
        { kind: 'line', file: 'app.py', line: 999, prompt: 'bad line', answer: 'bad' },
        { kind: 'line', file: 'missing.py', line: 1, prompt: 'bad file', answer: 'bad' },
        { kind: 'line', file: 'app.py', line: 1, prompt: '', answer: 'empty prompt' },
        {
          kind: 'twist',
          file: 'app.py',
          line: 1,
          prompt: 'Before x = 1. After x = 0. What happens?',
          answer: 'The result changes.',
          before: 'x = 1',
          after: 'x = 0',
        },
        { kind: 'twist', file: 'app.py', line: 2, prompt: 'Same before and after.', answer: 'x', before: 'same', after: 'same' },
      ],
    },
    (body) => {
      sent = body
    },
  )
  const res = await examiner({
    mode: 'plan',
    level: 'easy',
    lang: 'en',
    project: 'demo',
    files: [{ path: 'app.py', language: 'python', lines: 3, code: '   1 | x = 1\n   2 | print(x)\n   3 | ' }],
  })
  expect(res.status).toBe(200)
  const data = (await res.json()) as { questions: Record<string, unknown>[] }
  expect(data.questions.length).toBe(3)
  expect(data.questions[0].file).toBe('app.py')
  expect(data.questions[0].line).toBe(2)
  expect(data.questions[1].kind).toBe('twist')
  expect(data.questions[1].before).toBe('x = 1')
  expect(data.questions[1].after).toBe('x = 0')
  expect(data.questions[2].kind).toBe('line')
  expect(data.questions[2].before).toBeUndefined()
  expect(sent).toContain('No buttering')
  expect(sent).toContain('x = 1')
  expect(sent).toContain('EASY level')
})

test('grade clamps the score and sends the rules, the answer and the code to the model', async () => {
  let sent = ''
  mockGemini(
    { score: 138, covered: ['names the loop'], missed: ['edge case'], feedback: 'Partially correct. Line 4 fails on empty input.' },
    (body) => {
      sent = body
    },
  )
  const res = await examiner({
    mode: 'grade',
    question: 'What does line 4 do?',
    modelAnswer: 'It divides by the input.',
    studentAnswer: 'my answer',
    code: '   1 | x = 1',
    lang: 'bilingual',
  })
  expect(res.status).toBe(200)
  const data = (await res.json()) as { score: number; feedback: string; covered: string[] }
  expect(data.score).toBe(100)
  expect(data.feedback).toContain('Partially correct')
  expect(data.covered).toEqual(['names the loop'])
  expect(sent).toContain('No buttering')
  expect(sent).toContain('Roman Urdu')
  expect(sent).toContain('my answer')
  expect(sent).toContain('x = 1')
})

test('challenge keeps the old score when upheld and applies the new score when adjusted', async () => {
  mockGemini({ ruling: 'upheld', score: 95, covered: [], missed: [], explanation: 'Line 4 divides by zero when input is 0.' })
  let res = await examiner({
    mode: 'challenge',
    question: 'Q',
    modelAnswer: 'A',
    studentAnswer: 'S',
    argument: 'I am sure I am right.',
    previousScore: 30,
    code: '   1 | x = 1',
    lang: 'en',
  })
  let data = (await res.json()) as { ruling: string; score: number; feedback: string; note: string }
  expect(res.status).toBe(200)
  expect(data.ruling).toBe('upheld')
  expect(data.score).toBe(30)
  expect(data.feedback.startsWith('Verdict upheld')).toBe(true)
  expect(data.note).toContain('divides by zero')

  mockGemini({
    ruling: 'adjusted',
    score: 80,
    covered: ['correct point'],
    missed: [],
    explanation: 'Line 3 checks the divisor first, so the challenge is valid.',
  })
  res = await examiner({
    mode: 'challenge',
    question: 'Q',
    modelAnswer: 'A',
    studentAnswer: 'S',
    argument: 'Line 3 checks the divisor before line 4 divides.',
    previousScore: 30,
    code: '   1 | if x == 0: return\n   3 | y = 10 / x',
    lang: 'en',
  })
  data = (await res.json()) as { ruling: string; score: number; feedback: string; note: string }
  expect(data.ruling).toBe('adjusted')
  expect(data.score).toBe(80)
  expect(data.feedback.startsWith('Verdict adjusted')).toBe(true)
})

test('plan raises difficulty for FYP and writes probes in Roman Urdu for bilingual students', async () => {
  let sent = ''
  mockGemini(
    { questions: [{ kind: 'line', file: 'app.py', line: 1, prompt: 'Line 1 par x kya hai?', answer: 'x is 1.' }] },
    (body) => {
      sent = body
    },
  )
  const res = await examiner({
    mode: 'plan',
    level: 'easy',
    track: 'fyp',
    lang: 'bilingual',
    project: 'final year app',
    files: [{ path: 'app.py', language: 'python', lines: 1, code: '   1 | x = 1' }],
  })
  expect(res.status).toBe(200)
  expect(sent).toContain('EASY level')
  expect(sent).toContain('Final Year Project')
  expect(sent).toContain('raise the difficulty one notch')
  expect(sent).toContain('At Easy, stay at the simple Easy level')
  expect(sent).toContain('Roman Urdu')
  expect(sent).toContain('Do not write twist questions.')
})

test('grade returns four sub-scores, falling back to the main score when the model skips them', async () => {
  mockGemini({ score: 64, metrics: { grounding: 70, logic: 58, edgeCases: 140, clarity: 61 }, covered: [], missed: [], feedback: 'Partially correct.' })
  let res = await examiner({ mode: 'grade', question: 'Q', modelAnswer: 'A', studentAnswer: 'S', lang: 'en' })
  let data = (await res.json()) as { score: number; metrics: Record<string, number> }
  expect(data.score).toBe(64)
  expect(data.metrics).toEqual({ grounding: 70, logic: 58, edgeCases: 100, clarity: 61 })

  mockGemini({ score: 42, covered: [], missed: [], feedback: 'Incorrect.' })
  res = await examiner({ mode: 'grade', question: 'Q', modelAnswer: 'A', studentAnswer: 'S', lang: 'en' })
  data = (await res.json()) as { score: number; metrics: Record<string, number> }
  expect(data.metrics).toEqual({ grounding: 42, logic: 42, edgeCases: 42, clarity: 42 })
})

test('health reports the server key, and a valid personal key header is accepted when the server has none', async () => {
  let health = await app.request('https://example.test/api/health', undefined, ENV as never)
  expect((await health.json()).examiner).toBe(true)
  health = await app.request('https://example.test/api/health', undefined, {} as never)
  expect((await health.json()).examiner).toBe(false)

  mockGemini({ questions: [{ kind: 'line', file: 'app.py', line: 1, prompt: 'Q?', answer: 'A.' }] })
  const body = {
    mode: 'plan',
    level: 'easy',
    lang: 'en',
    project: 'demo',
    files: [{ path: 'app.py', language: 'python', lines: 1, code: '   1 | x = 1' }],
  }
  const post = (key: string) =>
    app.request(
      'https://example.test/api/examiner',
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-gemini-key': key }, body: JSON.stringify(body) },
      {} as never,
    )
  expect((await post('AIzaSyA1234567890abcdefghijklmnopqrstuv')).status).toBe(200)
  expect((await post('AQ.Ab8RN6J1kLmNoPqRsTuVwXyZ0123456789abcdefghijklmno')).status).toBe(200)
  expect((await post('not-a-key')).status).toBe(503)
})

test('challenge needs the student argument', async () => {
  mockGemini({ ruling: 'adjusted', score: 100 })
  const res = await examiner({
    mode: 'challenge',
    question: 'Q',
    modelAnswer: 'A',
    studentAnswer: 'S',
    argument: '   ',
    previousScore: 30,
  })
  expect(res.status).toBe(400)
})
