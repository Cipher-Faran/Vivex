import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

// The Worker in front of the static site. It serves the built assets in
// single-page-application mode and runs the cloud examiner through Gemini so
// the API key stays on the server. Every difficulty level uses these routes
// for question planning, grading and grade challenges; the browser falls back
// to its local engine when the cloud is not configured or fails.
type Env = {
  ASSETS: Fetcher
  GEMINI_API_KEY?: string
  GROQ_API_KEY?: string
}

// Gemini models are tried in this order. Google retires old models, so on a
// "model not found" reply the code asks the API which models the key can use
// and switches to one of those instead of failing.
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-helium', 'gemini-2.5-flash']
// Groq exposes OpenAI-compatible chat models. The first working one is kept.
const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
const EXAMINER_BODY_LIMIT = 220 * 1024
// AI Studio issues older "AIza…" keys and newer "AQ.…" auth keys; Groq keys
// start with "gsk_". Accept all three.
const KEY_PATTERN = /^(?:AIza[0-9A-Za-z_-]{16,}|AQ\.[0-9A-Za-z_.-]{20,}|gsk_[0-9A-Za-z_-]{20,})$/
const isGroqKey = (key: string) => key.startsWith('gsk_')

let geminiPicked = ''
let groqPicked = ''

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const number = (value: unknown, fallback = 0) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}
const clampScore = (value: unknown) => Math.max(0, Math.min(100, Math.round(number(value))))
const stringList = (value: unknown) =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 8)
    : []

// Shared by every cloud call. These rules are for the model only; the student
// is never shown a "strict examiner" notice. The examiner is deliberately
// strict because this is a viva-preparation tool, not a chatbot that tells the
// student what they want to hear.
const EXAMINER_RULES = [
  'You are the external viva examiner for Vivex, a serious viva-preparation app for university students.',
  'Your job is to find out whether the student truly understands their own code.',
  'Hard rules:',
  '- No buttering. Never praise, flatter or thank the student. No "great answer", "good try" or similar. Do not soften a wrong answer.',
  '- Judge only against the supplied code and facts. Cite exact file names, line numbers, identifiers and values.',
  '- Do not agree just because the student argues, sounds confident, writes a lot or repeats a claim. Keep a verdict when the facts support it. Change it only when the student shows a concrete factual error, and say which fact changed your mind.',
  '- When the student is wrong, say "Incorrect" or "Partially correct" plainly and name the exact mistake with evidence from the code.',
  '- Never invent code, line numbers, output or behaviour that the supplied code does not support.',
  "- A correct answer in different words gets full credit. A memorised textbook answer that does not connect to the student's code does not.",
  '- A bilingual student may answer in Roman Urdu mixed with English technical terms. Understand the answer, but do not lower the bar for technical accuracy.',
  '- Script rule: never write Hindi or Devanagari. In bilingual mode use Roman Urdu in Latin letters for normal text, and Urdu (Nastaliq) script only inside the "tts" field.',
].join('\n')

// The voice needs real Urdu script: an Urdu voice spells Roman Urdu letter by
// letter. Every spoken line carries a second field in Urdu script, with the
// technical words kept in English (they are read fine).
const TTS_RULE =
  'Every spoken line also needs a "tts" field: write the same sentence in Urdu (Nastaliq) script so a Pakistani neural voice reads it with correct pronunciation. Keep code identifiers, variable names, line numbers and English technical terms in Latin letters inside the Urdu sentence (example: "Line 7 پر دیکھیں، یہاں SQL injection ہو سکتی ہے"). Never use Hindi or Devanagari letters in any field.'

const TTS_RULE_EN =
  'Every spoken line also needs a "tts" field with the same sentence in plain English for the voice. No Urdu letters, no Urdu words and no Hindi in that field.'

const LANG_GUIDE: Record<'en' | 'bilingual', string> = {
  en: 'Language: English only. Write every prompt, tag and model answer in clear English. The student may speak Roman Urdu; understand it, but ask and answer in English only. Never write Roman Urdu words and never write Hindi.',
  bilingual:
    'Language: the student selected Bilingual (Roman Urdu + English). Write every prompt in natural Roman Urdu mixed with English technical terms, the way Pakistani students speak (for example: "Line 7 par ye query kaise bani hai aur isay SQL injection se kaise bachao ge?"). Never write Hindi and never use Devanagari letters. Keep tags, model answers and code identifiers in clear English so the student can revise from them.',
}

// Easy and Medium are marked fairly, like a teacher in a normal viva. Hard
// keeps the strict trap grading.
const LEVEL_GRADING: Record<'easy' | 'medium' | 'hard', string> = {
  easy:
    'Level: EASY. Be kind and fair, like a teacher checking basics. Give full credit when the student shows the right idea in simple words, even if the answer is short, informal or uses no technical keyword. Name a small missing detail in "missed" but do not cut the score for it. Cut points only when the idea is wrong.',
  medium:
    'Level: MEDIUM. Be fair, like a teacher in a normal viva, not a compiler. Give full credit when the core idea and its reason are correct, even in different words, with informal Roman Urdu, or with fewer technical keywords. Note a missing detail in "missed" but do not cut the score for it. Cut points only when the main idea is wrong or missing.',
  hard: 'Level: HARD. Be strict. Every key technical idea and the exact code fact must be correct. Missing identifiers, wrong line numbers or a wrong edge case lose points.',
}

const FEEDBACK_LANG: Record<'en' | 'bilingual', string> = {
  en: 'Write feedback in 1-2 direct sentences in clear English. If the answer is wrong, start with "Incorrect" or "Partially correct" and cite the specific line or identifier. Do not praise the student.',
  bilingual:
    'Write feedback in 1-2 direct sentences in simple Roman Urdu mixed with English technical terms. If the answer is wrong, start with "Incorrect" or "Partially correct" and cite the specific line or identifier. Do not praise the student.',
}

const LEVEL_GUIDE: Record<'easy' | 'medium' | 'hard', string> = {
  easy: 'EASY level, for a student who is new to this code but not a child: simple, never trivial. Ask about one small idea in the code in plain everyday words: what a piece of the code does, why the code needs it, or what happens in a normal example. Do not ask about line numbers, list indexes, magic numbers, double underscores or the spelling of a call; nothing that needs counting characters. One idea per question, at most 25 words. No deep reasoning, security, complexity or edge cases. The model answer explains the idea in 1-2 simple sentences with no line numbers.',
  medium:
    'MEDIUM level. Harder than Easy. Ask about function flow from input to return, time or space complexity and why, and code twists: change one thing on one line (swap an operator, flip a condition, shift a bound by one, change a constant or return value; show Before and After) and ask what changes or breaks. Medium twists are simple single-line changes.',
  hard: 'HARD level. Ask tough trap questions: edge cases that crash, off-by-one and boundary bugs, security flaws (injection, overflow, raw input, eval), failure behaviour, and subtle "what if" changes. Hard twists use harder breaks: replace a safe call with an unsafe one, remove a validation check, change a data type, or turn a parameterized query into an f-string. Every question must be answerable by reading the supplied code.',
}

const TRACK_GUIDE: Record<'project' | 'fyp', string> = {
  project: 'Track: university course project. Match the level above.',
  fyp: 'Track: Final Year Project (FYP), defended in front of a panel. For Medium and Hard, raise the difficulty one notch above a course project at the same level and probe weak spots. At Easy, stay at the simple Easy level above: keep every question short and answerable from one line.',
}

function twistGuide(level: 'easy' | 'medium' | 'hard', track: 'project' | 'fyp'): string {
  if (level === 'medium' || level === 'hard') {
    return track === 'fyp' ? 'Include at least 3 kind "twist" questions.' : 'Include at least 2 kind "twist" questions.'
  }
  // Easy stays easy on both tracks: no twist questions.
  return 'Do not write twist questions.'
}

// When the Worker has no server key, it can use a personal key supplied by the
// student in the x-gemini-key header. The key is checked against the known key
// formats (Gemini or Groq) and never logged or stored.
function cleanHeaderKey(headerKey: string | undefined): string {
  const personal = (headerKey ?? '').replace(/^['"]+|['"]+$/g, '').replace(/\s+/g, '')
  return KEY_PATTERN.test(personal) ? personal : ''
}

function resolveKey(env: Env, headerKey: string | undefined): string {
  const own = env.GEMINI_API_KEY?.trim() || env.GROQ_API_KEY?.trim() || ''
  if (own) return own
  return cleanHeaderKey(headerKey)
}

function errorReason(detail: string): string {
  try {
    return String((JSON.parse(detail) as { error?: { message?: string } }).error?.message ?? '')
  } catch {
    return ''
  }
}

function parseJsonReply(raw: string, label: string): Record<string, unknown> {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error(`${label} returned no JSON.`)
  try {
    const parsed: unknown = JSON.parse(raw.slice(start, end + 1))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad shape')
    return parsed as Record<string, unknown>
  } catch {
    throw new Error(`${label} returned invalid JSON.`)
  }
}

// True when the reply only means "this model name is not usable for this key".
function modelUnavailable(status: number, reason: string): boolean {
  if (status === 404) return true
  return status === 400 && /not found|not supported|no longer available|unavailable|deprecated|does not exist|decommission/i.test(reason)
}

async function geminiModels(key: string, kind: 'text' | 'tts'): Promise<string[]> {
  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': key },
    })
    if (!response.ok) return []
    const data = (await response.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[]
    }
    const out: string[] = []
    for (const model of data.models ?? []) {
      const id = (model.name ?? '').replace(/^models\//, '')
      if (!id) continue
      const methods = model.supportedGenerationMethods ?? []
      if (!methods.includes('generateContent')) continue
      const isTts = /tts/i.test(id)
      if (kind === 'tts' ? !isTts : isTts || /embedding|imagen|veo|live|native-audio|image/i.test(id)) continue
      out.push(id)
    }
    return out
  } catch {
    return []
  }
}

async function groqModels(key: string): Promise<string[]> {
  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${key}` },
    })
    if (!response.ok) return []
    const data = (await response.json()) as { data?: { id?: string }[] }
    return (data.data ?? [])
      .map((model) => model.id ?? '')
      .filter((id) => id && !/whisper|tts|guard|safeguard/i.test(id))
  } catch {
    return []
  }
}

async function askGemini(
  key: string,
  prompt: string,
  options: { temperature?: number; maxTokens?: number } = {},
): Promise<Record<string, unknown>> {
  let queue = [...(geminiPicked ? [geminiPicked] : []), ...GEMINI_MODELS]
  const tried: string[] = []
  let discovered = false
  let lastError: Error | null = null

  for (let i = 0; i < queue.length; i += 1) {
    const model = queue[i]
    if (tried.includes(model)) continue
    tried.push(model)
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      // The x-goog-api-key header works for both AIza and AQ. keys.
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: EXAMINER_RULES }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.35,
          responseMimeType: 'application/json',
          maxOutputTokens: options.maxTokens ?? 2048,
        },
      }),
    })
    if (!response.ok) {
      const reason = errorReason(await response.text().catch(() => ''))
      const status = response.status
      const error = new Error(`Gemini returned ${status}${reason ? `: ${reason.slice(0, 180)}` : ''}.`)
      if (!modelUnavailable(status, reason)) throw error
      lastError = error
      if (!discovered) {
        discovered = true
        const available = await geminiModels(key, 'text')
        const extra = available.filter((id) => !tried.includes(id))
        if (extra.length) {
          queue = [...extra, ...queue]
          i = -1
        }
      }
      continue
    }
    const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    const raw = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
    const parsed = parseJsonReply(raw, 'Gemini')
    geminiPicked = model
    return parsed
  }
  throw lastError ?? new Error('Gemini did not answer. No usable model was found for this key.')
}

async function askGroq(
  key: string,
  prompt: string,
  options: { temperature?: number; maxTokens?: number } = {},
): Promise<Record<string, unknown>> {
  let queue = [...(groqPicked ? [groqPicked] : []), ...GROQ_MODELS]
  const tried: string[] = []
  let discovered = false
  let lastError: Error | null = null

  for (let i = 0; i < queue.length; i += 1) {
    const model = queue[i]
    if (tried.includes(model)) continue
    tried.push(model)
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: EXAMINER_RULES },
          { role: 'user', content: prompt },
        ],
        temperature: options.temperature ?? 0.35,
        max_completion_tokens: options.maxTokens ?? 2048,
        response_format: { type: 'json_object' },
      }),
    })
    if (!response.ok) {
      const reason = errorReason(await response.text().catch(() => ''))
      const status = response.status
      const error = new Error(`Groq returned ${status}${reason ? `: ${reason.slice(0, 180)}` : ''}.`)
      if (!modelUnavailable(status, reason)) throw error
      lastError = error
      if (!discovered) {
        discovered = true
        const available = await groqModels(key)
        const extra = available.filter((id) => !tried.includes(id))
        if (extra.length) {
          queue = [...extra, ...queue]
          i = -1
        }
      }
      continue
    }
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
    const raw = data.choices?.[0]?.message?.content ?? ''
    const parsed = parseJsonReply(raw, 'Groq')
    groqPicked = model
    return parsed
  }
  throw lastError ?? new Error('Groq did not answer. No usable model was found for this key.')
}

// One entry point for both providers: the key prefix picks the backend.
async function askModel(
  key: string,
  prompt: string,
  options: { temperature?: number; maxTokens?: number } = {},
): Promise<Record<string, unknown>> {
  return isGroqKey(key) ? askGroq(key, prompt, options) : askGemini(key, prompt, options)
}

const PLAN_KINDS = ['line', 'flow', 'complexity', 'twist', 'risk'] as const
type PlanKind = (typeof PLAN_KINDS)[number]
type Level = 'easy' | 'medium' | 'hard'
type Track = 'project' | 'fyp'

const KIND_TAG: Record<PlanKind, string> = {
  line: 'Line check',
  flow: 'Function flow',
  complexity: 'Complexity',
  twist: 'Code twist',
  risk: 'Risk trap',
}

type PlanFile = { path: string; language: string; lines: number; code: string }
type PlanQuestion = {
  kind: PlanKind
  file: string
  line: number
  tag: string
  prompt: string
  tts?: string
  answer: string
  before?: string
  after?: string
}

async function planSession(key: string, body: Record<string, unknown>) {
  const project = text(body.project).slice(0, 120) || 'student project'
  const level: Level = body.level === 'medium' || body.level === 'hard' ? body.level : 'easy'
  const track: Track = body.track === 'fyp' ? 'fyp' : 'project'
  const lang: 'en' | 'bilingual' = body.lang === 'bilingual' ? 'bilingual' : 'en'
  const rawFiles = Array.isArray(body.files) ? body.files : []
  const files: PlanFile[] = []
  let total = 0

  for (const raw of rawFiles.slice(0, 80)) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const path = text(item.path).slice(0, 180)
    const code = typeof item.code === 'string' ? item.code.slice(0, 60_000) : ''
    if (!path || !code.trim()) continue
    if (total + code.length > 150_000) break
    total += code.length
    files.push({
      path,
      language: text(item.language).slice(0, 30) || 'code',
      lines: Math.max(1, Math.trunc(number(item.lines, 1))),
      code,
    })
  }
  if (files.length === 0) return { status: 400 as const, error: 'Send at least one code file with line numbers.' }

  const block = files
    .map(
      (file) =>
        `=== FILE: ${file.path} (${file.language}, ${file.lines} lines shown; the numbers on the left are the real line numbers) ===\n${file.code}`,
    )
    .join('\n\n')

  const reply = await askModel(
    key,
    [
      `Project: ${project}`,
      TRACK_GUIDE[track],
      LEVEL_GUIDE[level],
      twistGuide(level, track),
      LANG_GUIDE[lang],
      'Read the full code below yourself. Pick 10 questions across different files and different lines. Only use files and line numbers that exist in the code below.',
      'Do not repeat a lower level. Medium must not ask Easy-style simple line checks, and Hard must not ask Medium-style flow or complexity questions. All 10 questions must be different from each other.',
      lang === 'bilingual' ? TTS_RULE : TTS_RULE_EN,
      'Return one JSON object exactly in this shape:',
      `{"questions":[{"kind":"line|flow|complexity|twist|risk","file":"exact/path/from/code","line":12,"tag":"short label","prompt":"the question for the screen, 1-3 sentences, self-contained","tts":"${lang === 'bilingual' ? 'the same question in Urdu script for the voice' : 'the same question in plain English for the voice'}","answer":"model answer, 2-5 sentences, citing exact identifiers and line numbers","before":"only for twist: the original line","after":"only for twist: an edited line"}]}`,
      'For kind "twist": "before" is the original line, "after" is a changed version that breaks or changes behaviour, and "prompt" states both the Before and After and asks what happens now and why.',
      'Make the changes on a copy only: the student\'s real file is never edited.',
      'Every "line" must be an integer line number that exists in that file. No commentary outside the JSON.',
      '',
      block,
    ].join('\n'),
    { temperature: level === 'hard' ? 0.4 : 0.3, maxTokens: 8192 },
  )

  const byPath = new Map(files.map((file) => [file.path, file]))
  const rawQuestions = Array.isArray(reply.questions) ? reply.questions : []
  const questions: PlanQuestion[] = []
  const seen = new Set<string>()

  for (const raw of rawQuestions) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const file = byPath.get(text(item.file))
    if (!file) continue
    const line = Math.trunc(number(item.line, NaN))
    if (!Number.isFinite(line) || line < 1 || line > file.lines) continue
    const rawKind = text(item.kind) as PlanKind
    let kind: PlanKind = PLAN_KINDS.includes(rawKind) ? rawKind : 'line'
    const prompt = text(item.prompt).slice(0, 1000)
    const answer = text(item.answer).slice(0, 2200)
    if (!prompt || !answer) continue
    const dedupe = `${file.path}:${line}:${kind}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)

    const question: PlanQuestion = {
      kind,
      file: file.path,
      line,
      tag: text(item.tag).slice(0, 60) || KIND_TAG[kind],
      prompt,
      answer,
    }
    // Spoken line in Urdu script, only when the model really sent Urdu letters.
    const rawTts = text(item.tts).slice(0, 1200)
    question.tts = /[\u0600-\u06FF]/.test(rawTts) ? rawTts : prompt
    if (kind === 'twist') {
      const before = text(item.before).slice(0, 300)
      const after = text(item.after).slice(0, 300)
      if (before && after && before !== after) {
        question.before = before
        question.after = after
      } else {
        kind = 'line'
        question.kind = 'line'
        if (!text(item.tag)) question.tag = KIND_TAG.line
      }
    }
    questions.push(question)
    if (questions.length >= 10) break
  }

  if (questions.length === 0) return { status: 502 as const, error: 'Cloud examiner returned no usable questions.' }
  return { status: 200 as const, questions }
}

async function gradeAnswer(key: string, body: Record<string, unknown>) {
  const question = text(body.question).slice(0, 1200)
  const modelAnswer = text(body.modelAnswer).slice(0, 2600)
  const studentAnswer = text(body.studentAnswer).slice(0, 5000)
  const code = text(body.code).slice(0, 7000)
  const lang: 'en' | 'bilingual' = body.lang === 'bilingual' ? 'bilingual' : 'en'
  const level: 'easy' | 'medium' | 'hard' = body.level === 'medium' || body.level === 'hard' ? body.level : 'easy'
  if (!question || !modelAnswer || !studentAnswer) {
    return { status: 400 as const, error: 'Missing question, model answer or student answer.' }
  }

  const reply = await askModel(
    key,
    [
      'Grade this viva answer. Read the code yourself and check the claims against it.',
      `Question: ${question}`,
      `Model answer: ${modelAnswer}`,
      `Student answer: ${studentAnswer}`,
      code ? `Code context (line numbers on the left):\n${code}` : 'No code context was supplied.',
      '',
      LEVEL_GRADING[level],
      'Scoring bands: 70-100 = the key ideas are correct and tied to the code; 40-69 = some key ideas right, at least one important point missing or wrong; 0-39 = mostly wrong, generic, evasive or memorised without understanding.',
      'Confident wording, length and politeness earn nothing. Wrong facts lose points even if the answer looks polished.',
      FEEDBACK_LANG[lang],
      lang === 'bilingual' ? TTS_RULE : 'Also write a "tts" field with the same feedback in clear English for the voice.',
      'Also score four sub-skills from 0 to 100: grounding (ties the answer to the exact code), logic (technical correctness), edgeCases (boundaries and failure cases), clarity (short and clear).',
      'Return JSON only: {"score": number, "metrics": {"grounding": number, "logic": number, "edgeCases": number, "clarity": number}, "covered": string[], "missed": string[], "feedback": string, "tts": string}',
    ].join('\n'),
    { temperature: 0.15, maxTokens: 2048 },
  )

  const score = clampScore(reply.score)
  const rawMetrics =
    reply.metrics && typeof reply.metrics === 'object' && !Array.isArray(reply.metrics)
      ? (reply.metrics as Record<string, unknown>)
      : {}
  const metric = (name: string) => (rawMetrics[name] === undefined ? score : clampScore(rawMetrics[name]))

  return {
    status: 200 as const,
    score,
    metrics: {
      grounding: metric('grounding'),
      logic: metric('logic'),
      edgeCases: metric('edgeCases'),
      clarity: metric('clarity'),
    },
    covered: stringList(reply.covered),
    missed: stringList(reply.missed),
    feedback: text(reply.feedback).slice(0, 600),
    feedbackTts: lang === 'bilingual' ? text(reply.tts).slice(0, 900) : text(reply.feedback).slice(0, 900),
  }
}

async function challengeGrade(key: string, body: Record<string, unknown>) {
  const question = text(body.question).slice(0, 1200)
  const modelAnswer = text(body.modelAnswer).slice(0, 2600)
  const studentAnswer = text(body.studentAnswer).slice(0, 5000)
  const argument = text(body.argument).slice(0, 3000)
  const code = text(body.code).slice(0, 7000)
  const previous = clampScore(body.previousScore)
  const lang: 'en' | 'bilingual' = body.lang === 'bilingual' ? 'bilingual' : 'en'
  if (!question || !modelAnswer || !studentAnswer || !argument) {
    return { status: 400 as const, error: 'Missing question, answers or argument.' }
  }

  const reply = await askModel(
    key,
    [
      'The student is challenging a viva grade. Re-check the code and both answers yourself, then rule on the challenge.',
      `Question: ${question}`,
      `Model answer: ${modelAnswer}`,
      `Student's original answer: ${studentAnswer}`,
      `Student's argument: ${argument}`,
      `Score given before this challenge: ${previous}`,
      code ? `Code context (line numbers on the left):\n${code}` : 'No code context was supplied.',
      '',
      'Rules for the ruling:',
      '- Do not change the score because the student is upset, confident, insistent, rude or repeats the claim.',
      '- Change it only if the argument proves a concrete factual error in the grading or the model answer. Cite the exact line or fact.',
      '- If the challenge is valid, set ruling "adjusted" and give the corrected score.',
      '- If it is not valid, set ruling "upheld" and keep the score exactly as it was. State the exact code fact that defeats the argument.',
      '- Be direct. No apologies, no flattery.',
      lang === 'bilingual'
        ? 'Write "explanation" in simple Roman Urdu mixed with English technical terms.'
        : 'Write "explanation" in clear English.',
      'Return JSON only: {"ruling": "upheld"|"adjusted", "score": number, "covered": string[], "missed": string[], "explanation": string}',
    ].join('\n'),
    { temperature: 0.1, maxTokens: 2048 },
  )

  const ruling = text(reply.ruling) === 'adjusted' ? 'adjusted' : 'upheld'
  const score = ruling === 'upheld' ? previous : clampScore(reply.score)
  const note =
    text(reply.explanation).slice(0, 700) ||
    (ruling === 'upheld' ? 'The argument does not change the verdict.' : 'The score was adjusted.')
  return {
    status: 200 as const,
    ruling,
    score,
    covered: stringList(reply.covered),
    missed: stringList(reply.missed),
    note,
    feedback: `${ruling === 'upheld' ? 'Verdict upheld' : 'Verdict adjusted'}: ${note}`,
  }
}

const app = new Hono<{ Bindings: Env }>()

// Public routes keep a small body limit; the examiner needs room for the
// student's project code, so it gets its own limit.
const smallLimit = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'Request is too large.' }, 413) })
app.use('/api/*', (c, next) => (c.req.path === '/api/examiner' ? next() : smallLimit(c, next)))
app.use(
  '/api/examiner',
  bodyLimit({ maxSize: EXAMINER_BODY_LIMIT, onError: (c) => c.json({ error: 'Request is too large.' }, 413) }),
)

// Check a personal key with a free model-list lookup (no tokens are used).
// Listing models also works when a single model name has been retired, which
// is what made valid keys look "not connected" before.
async function verifyPersonalKey(key: string): Promise<boolean> {
  try {
    const response = isGroqKey(key)
      ? await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` } })
      : await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
          headers: { 'x-goog-api-key': key },
        })
    return response.ok
  } catch {
    return false
  }
}

// `examiner` is true only when the cloud really has a working key: the server
// key if set, otherwise a personal key that passed the live check.
app.get('/api/health', async (c) => {
  const own = c.env.GEMINI_API_KEY?.trim() || c.env.GROQ_API_KEY?.trim() || ''
  if (own) return c.json({ ok: true, examiner: true, server: true })
  const personal = cleanHeaderKey(c.req.header('x-gemini-key'))
  if (!personal) return c.json({ ok: true, examiner: false, server: false })
  return c.json({ ok: true, examiner: await verifyPersonalKey(personal), server: false })
})

// Newsletter / waitlist capture. Wire this to your email provider or a D1
// table; it currently just acknowledges the address.
app.post('/api/subscribe', async (c) => {
  const body = await c.req.json<{ email?: unknown }>().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Enter a valid email address.' }, 400)
  }
  return c.json({ ok: true, demo: true })
})

// Cloud examiner: question planning, answer grading and grade challenges.
app.post('/api/examiner', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'Send a JSON body.' }, 400)
  }
  const key = resolveKey(c.env, c.req.header('x-gemini-key'))
  if (!key) {
    return c.json(
      {
        error:
          'Cloud examiner is not configured. Add GEMINI_API_KEY or GROQ_API_KEY to the Worker environment, or connect a personal Gemini or Groq API key in the Vivex setup guide.',
      },
      503,
    )
  }

  try {
    if (body.mode === 'plan') {
      const result = await planSession(key, body)
      if (result.status !== 200) return c.json({ error: result.error }, result.status)
      return c.json({ questions: result.questions })
    }
    if (body.mode === 'grade') {
      const result = await gradeAnswer(key, body)
      if (result.status !== 200) return c.json({ error: result.error }, result.status)
      return c.json({
        score: result.score,
        metrics: result.metrics,
        covered: result.covered,
        missed: result.missed,
        feedback: result.feedback,
        feedbackTts: result.feedbackTts,
      })
    }
    if (body.mode === 'challenge') {
      const result = await challengeGrade(key, body)
      if (result.status !== 200) return c.json({ error: result.error }, result.status)
      return c.json({
        ruling: result.ruling,
        score: result.score,
        covered: result.covered,
        missed: result.missed,
        note: result.note,
        feedback: result.feedback,
      })
    }
    return c.json({ error: 'Unknown examiner mode.' }, 400)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cloud examiner failed.'
    return c.json({ error: message }, 502)
  }
})

app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
