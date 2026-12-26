import { afterEach, expect, test } from 'bun:test'
import app from '../src/worker/index'
import type { Question } from '../src/lib/engine'
import { buildSession, challengeQuestion, codeContext, gradeQuestion, planFiles } from '../src/lib/engine'
import { analyzeProject } from '../src/lib/files'

const ENV = { GEMINI_API_KEY: 'test-key' }
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

// Routes the browser's /api/examiner calls to the Worker and the Worker's
// Gemini calls to canned JSON, so the full cloud path runs without a network.
function installCloud(plan: unknown, grade: unknown, challenge: unknown) {
  const geminiCalls: { system: string; prompt: string }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        systemInstruction?: { parts?: { text?: string }[] }
        contents?: { parts?: { text?: string }[] }[]
      }
      const prompt = body.contents?.[0]?.parts?.[0]?.text ?? ''
      geminiCalls.push({ system: body.systemInstruction?.parts?.[0]?.text ?? '', prompt })
      const payload = prompt.startsWith('Grade this viva answer')
        ? grade
        : prompt.startsWith('The student is challenging')
          ? challenge
          : plan
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return app.request(`https://example.test${url}`, init, ENV as never)
  }) as unknown as typeof fetch
  return geminiCalls
}

const project = analyzeProject('demo', [
  { path: 'app.py', content: 'def add(a, b):\n    total = a + b\n    return total\n' },
  { path: 'notes.py', content: 'def unused():\n    return None\n' },
])

test('cloud path: plan -> grade -> challenge runs end to end through the Worker', async () => {
  const geminiCalls = installCloud(
    {
      questions: [
        { kind: 'line', file: 'app.py', line: 2, tag: 'Line check', prompt: 'What does total hold on line 2?', answer: 'total holds a + b.' },
        {
          kind: 'twist',
          file: 'app.py',
          line: 2,
          prompt: 'Before: total = a + b. After: total = a - b. What happens?',
          answer: 'The result is a - b instead of a + b.',
          before: 'total = a + b',
          after: 'total = a - b',
        },
        { kind: 'line', file: 'app.py', line: 500, prompt: 'Bad line.', answer: 'Bad answer.' },
        { kind: 'line', file: 'ghost.py', line: 1, prompt: 'Bad file.', answer: 'Bad answer.' },
      ],
    },
    { score: 85, covered: ['total holds a + b'], missed: [], feedback: 'Correct. Line 2 adds a and b.' },
    { ruling: 'upheld', score: 5, covered: [], missed: [], explanation: 'Line 2 adds a and b, so subtracting is wrong.' },
  )

  const files = planFiles(project)
  expect(files.map((file) => file.path)).toEqual(['app.py', 'notes.py'])
  expect(files[0].code).toContain('   2 |     total = a + b')

  const built = await buildSession(project, 'easy', 'en')
  expect(built.cloudAvailable).toBe(true)
  // Cloud questions come first; the local engine tops a short session up to 6.
  expect(built.questions.length).toBeGreaterThanOrEqual(2)
  expect(built.questions[0].source).toBe('cloud')
  expect(built.questions[1].source).toBe('cloud')
  expect(built.questions[1].twist).toEqual({ line: 2, before: 'total = a + b', after: 'total = a - b' })
  expect(geminiCalls[0].system).toContain('No buttering')
  expect(geminiCalls[0].prompt).toContain('=== FILE: app.py')
  expect(geminiCalls[0].prompt).toContain('Only use files and line numbers that exist in the code below')

  const question = built.questions[0] as Question
  const answer = 'total holds the sum a + b'
  const graded = await gradeQuestion(question, answer, { lang: 'en', code: codeContext(project, question) })
  expect(graded.gradedBy).toBe('cloud')
  expect(graded.score).toBe(85)
  expect(graded.verdict).toBe('defended')
  expect(graded.feedback).toBe('Correct. Line 2 adds a and b.')
  expect(geminiCalls[1].prompt).toContain('File: app.py (python, lines 1-3)')
  expect(geminiCalls[1].prompt).toContain('total = a + b')

  const challenge = await challengeQuestion(question, answer, 'I think total holds a * b.', {
    previousScore: graded.score,
    lang: 'en',
    code: codeContext(project, question),
  })
  expect(challenge).not.toBeNull()
  expect(challenge?.ruling).toBe('upheld')
  expect(challenge?.score).toBe(85)
  expect(challenge?.verdict).toBe('defended')
  expect(challenge?.feedback.startsWith('Verdict upheld')).toBe(true)
  expect(geminiCalls[2].prompt).toContain('Score given before this challenge: 85')
})

test('cloud path: a failed cloud call falls back to local questions and keyword grading', async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      return new Response('nope', { status: 500 })
    }
    return app.request(`https://example.test${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"mode":"plan"}' }, ENV as never)
  }) as unknown as typeof fetch

  const built = await buildSession(project, 'easy', 'en')
  expect(built.cloudAvailable).toBe(false)
  expect(built.questions.length).toBeGreaterThan(0)
  expect(built.questions.every((question) => question.source === 'local')).toBe(true)

  const graded = await gradeQuestion(built.questions[0], 'it adds a and b and returns the total')
  expect(graded.gradedBy).toBe('local')
  expect(graded.feedback).toContain('Local fallback')

  const challenge = await challengeQuestion(built.questions[0], 'answer', 'my argument', { previousScore: graded.score })
  expect(challenge).toBeNull()
})
