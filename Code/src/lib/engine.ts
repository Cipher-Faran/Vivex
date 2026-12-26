// Vivex session builder and answer grading.
// Every level tries the cloud examiner first: the Worker (/api/examiner) gives
// the project code to the model, which writes the questions and grades the
// answers itself. When the cloud is not configured, the network fails or the
// reply is unusable, the app falls back to the local engine: pattern-based
// questions with keyword grading. The UI marks that fallback as local.

import type { Project, RiskFinding, SourceFile } from './files'
import type { Lang, ModeId, Track } from './usePrefs'
import { concept, detect, functionDef } from './detect'
import type { Concept, Found } from './detect'
import { challengeCloud, gradeCloud, planCloud } from './examiner'
import { toLatin } from './script'

export type QuestionKind = 'line' | 'flow' | 'complexity' | 'twist' | 'risk' | 'cloud'
export type Question = {
  id: string
  kind: QuestionKind
  file: string
  line: number
  tag: string
  prompt: string
  // Spoken form of the prompt in Urdu script (cloud) so a Pakistani voice reads
  // it with the right pronunciation. Local questions leave it out.
  tts?: string
  concepts: Concept[]
  answer: string
  twist?: { line: number; before: string; after: string }
  source: 'local' | 'cloud'
}
export type Verdict = 'defended' | 'almost' | 'risky' | 'skipped' | 'revealed'
export type GradeMetrics = { grounding: number; logic: number; edgeCases: number; clarity: number }
export type AnswerResult = {
  questionId: string
  score: number
  verdict: Verdict
  covered: string[]
  missed: string[]
  answer: string
  feedback?: string
  // Spoken form of the feedback in Urdu script when the cloud supplies it.
  feedbackTts?: string
  gradedBy?: 'cloud' | 'local'
  metrics?: GradeMetrics
  challenge?: { argument: string; ruling: 'upheld' | 'adjusted'; note: string }
}
export type VivaSession = { project: Project; mode: ModeId; track: Track; questions: Question[] }
export type BuiltSession = { questions: Question[]; cloudAvailable: boolean }

const EDGE: Concept = concept('Names an edge case that can break it (empty, zero, negative, null or huge input)', [
  'empty', 'zero', 'null', 'negative', 'large', 'huge', 'overflow', 'out of range', 'out-of-bounds',
  'out of bounds', 'boundary', 'edge', 'invalid', 'max', 'crash', 'fail', 'missing', 'none', 'invalid input',
])

export const fileLines = (file: SourceFile) => file.content.split(/\r\n|\r|\n/)

function snippetFor(file: SourceFile, line: number): string {
  return (fileLines(file)[line - 1] ?? '').trim().slice(0, 120)
}

function linePrompt(line: number, code: string, ask: string): string {
  return `Line ${line}: \`${code || '(blank)'}\`\n\n${ask}`
}

function roundRobin<T>(groups: T[][], limit: number): T[] {
  const out: T[] = []
  for (let i = 0; out.length < limit && groups.some((group) => group.length > i); i += 1) {
    for (const group of groups) {
      if (group[i] && out.length < limit) out.push(group[i])
    }
  }
  return out
}

// ---------- Risk traps ----------

type RiskCopy = { ask: string; answer: string; concepts: Concept[] }

const RISK_COPY: Record<string, RiskCopy> = {
  'sql-concat': {
    ask: 'The examiner flags this line as a dynamic SQL string. What attack does it allow, and how do you fix it?',
    answer: 'The query is built by pasting values into the SQL text, so a user can supply input like `\' OR 1=1 --` and change the query logic (SQL injection), read other rows or drop data. Fix: use a prepared statement with bound parameters (for example `cursor.execute("SELECT ... WHERE name = ?", (name,))`), never string concatenation.',
    concepts: [
      concept('Names the attack: SQL injection / tampered query', ['injection', 'inject', 'tamper', 'hack', 'malicious', 'attack', 'manipulat']),
      concept('Values come from user input and are not trusted', ['input', 'user', 'untrusted', 'concatenat', 'string', 'paste', 'append', 'dynamic']),
      concept('Fix: prepared statement with bound parameters', ['prepared', 'parameter', 'bind', 'placeholder', '?', 'sanitize', 'escape', 'validate']),
    ],
  },
  'unsafe-copy': {
    ask: 'The examiner flags this line as an unbounded string copy. What can go wrong, and which call is safer?',
    answer: 'Functions like strcpy, strcat, gets and sprintf do not know the size of the destination buffer. If the input is longer than the buffer, it overwrites nearby memory (buffer overflow), which can crash the program or let an attacker control execution. Fix: use fgets, snprintf or strncpy with an explicit size, and check the result.',
    concepts: [
      concept('Overflow: input longer than the buffer overwrites memory', ['overflow', 'overwrite', 'buffer', 'too long', 'memory', 'corrupt', 'overrun']),
      concept('Consequences: crash or attacker control', ['crash', 'attack', 'hack', 'control', 'security', 'undefined', 'exploit']),
      concept('Fix: bounded call (fgets/snprintf/strncpy) with a size check', ['fgets', 'snprintf', 'strncpy', 'size', 'bound', 'limit', 'check', 'length', 'safe']),
    ],
  },
  'raw-input': {
    ask: 'The examiner flags this line as raw request input. Why is this dangerous, and what must happen before the value is used?',
    answer: '$_GET/$_POST/$_REQUEST hold data sent by the browser, so the client can send anything. Using it directly leads to SQL injection, cross-site scripting (XSS) or redirects to attacker sites. Validate it against the expected type, length and allowed values, escape it for the place it goes (htmlspecialchars for HTML, prepared statements for SQL), and never trust it.',
    concepts: [
      concept('It is untrusted input controlled by the client', ['untrusted', 'raw', 'client', 'browser', 'user', 'input', 'attacker']),
      concept('Names a risk: injection, XSS or tampering', ['injection', 'xss', 'cross-site', 'cross site', 'script', 'tamper', 'inject', 'malicious']),
      concept('Fix: validate/sanitize/escape before use', ['valid', 'sanitize', 'escape', 'htmlspecialchars', 'filter', 'prepared', 'check', 'never trust']),
    ],
  },
  'dynamic-eval': {
    ask: 'The examiner flags this line as a dynamic eval call. What is the security problem, and what should replace it?',
    answer: 'eval() executes arbitrary text as code. If any part of the input comes from a user or a file, an attacker can run their own code in your program (code injection). Fix: do not eval input. Use JSON.parse or a proper parser for data, ast.literal_eval for simple Python literals, or a small whitelist of allowed operations.',
    concepts: [
      concept('eval runs its input as real code', ['eval', 'execute', 'run', 'code', 'arbitrary', 'dynamic']),
      concept('User input can inject code and take control', ['inject', 'user', 'untrusted', 'attacker', 'malicious', 'control', 'attack', 'security']),
      concept('Fix: parse data safely (JSON.parse/ast.literal_eval) or avoid eval', ['json', 'parse', 'literal_eval', 'parser', 'remove', 'avoid', 'whitelist', 'instead', 'safe']),
    ],
  },
}

function riskConceptFallback(): Concept[] {
  return [
    concept('Explains why the flagged pattern is risky', ['risk', 'problem', 'danger', 'unsafe', 'attack', 'bug', 'issue']),
    concept('Names the input that is not trusted or bounded', ['input', 'user', 'untrusted', 'size', 'length', 'check', 'bound']),
    concept('Gives a concrete safer fix', ['fix', 'instead', 'use', 'validate', 'sanitize', 'safe', 'prepare', 'limit']),
  ]
}

function riskQuestion(risk: RiskFinding, file: SourceFile | undefined, index: number): Question {
  const copy = RISK_COPY[risk.ruleId]
  const code = file ? snippetFor(file, risk.line) : risk.snippet
  return {
    id: `risk:${risk.file}:${risk.line}:${risk.ruleId}:${index}`,
    kind: 'risk',
    file: risk.file,
    line: risk.line,
    tag: `Risk trap · ${risk.label}`,
    prompt: linePrompt(risk.line, code, copy?.ask ?? `The examiner flags this line as "${risk.label}". Why is it risky, and how do you make it safe?`),
    concepts: copy?.concepts ?? riskConceptFallback(),
    answer: copy?.answer ?? 'Explain the unsafe input, the harm it can cause, and the safer call or validation you would use instead.',
    source: 'local',
  }
}

// ---------- Line, trap, flow, complexity and twist questions ----------

type Seed = { file: SourceFile; line: number; found: Found }

function scanSeeds(files: SourceFile[]): Seed[][] {
  return files.map((file) => {
    const lines = fileLines(file)
    const seeds: Seed[] = []
    lines.forEach((raw, i) => {
      const found = detect(file.language, raw)
      if (found) seeds.push({ file, line: i + 1, found })
    })
    return seeds.sort((a, b) => a.found.priority - b.found.priority || a.line - b.line)
  })
}

function lineQuestion(seed: Seed, index: number, trap: boolean): Question {
  const code = snippetFor(seed.file, seed.line)
  const found = seed.found
  return {
    id: `${trap ? 'trap' : 'line'}:${seed.file.path}:${seed.line}:${found.key}:${index}`,
    kind: trap ? 'cloud' : 'line',
    file: seed.file.path,
    line: seed.line,
    tag: trap ? `Trap check · ${found.key}` : 'Line check',
    prompt: trap
      ? linePrompt(seed.line, code, `${found.ask} Then name one edge case that can break this line.`)
      : linePrompt(seed.line, code, found.ask),
    concepts: trap ? [...found.concepts, EDGE] : found.concepts,
    answer: trap ? `${found.answer} Edge case: test empty, zero, negative, null or very large inputs and check the result.` : found.answer,
    source: 'local',
  }
}

export type Fn = { name: string; start: number; end: number; params: string; length: number }

function findFunctions(file: SourceFile): Fn[] {
  const lines = fileLines(file)
  const fns: Fn[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const t = raw.trim()
    if (!t || file.language === 'web') continue
    if (file.language === 'asm') {
      const proc = t.match(/^(\w+)\s+PROC\b/i)
      if (proc) {
        let end = i
        for (let j = i + 1; j < Math.min(lines.length, i + 400); j += 1) {
          if (new RegExp(`^\\s*${proc[1]}\\s+ENDP\\b`, 'i').test(lines[j])) { end = j; break }
        }
        if (end > i + 1) fns.push({ name: proc[1], start: i + 1, end: end + 1, params: '', length: end - i + 1 })
      }
      continue
    }
    const def = functionDef(file.language, t)
    if (!def) continue
    if (/^\s*(?:if|for|while|switch|catch|else)\b/.test(t)) continue
    let end = i
    if (file.language === 'python') {
      const indent = raw.length - raw.trimStart().length
      for (let j = i + 1; j < Math.min(lines.length, i + 400); j += 1) {
        const next = lines[j]
        if (!next.trim()) continue
        const nextIndent = next.length - next.trimStart().length
        if (nextIndent <= indent) break
        end = j
      }
    } else {
      let depth = 0
      let started = false
      for (let j = i; j < Math.min(lines.length, i + 400); j += 1) {
        const line = lines[j].replace(/\/\/.*$/, '')
        const opens = (line.match(/\{/g) ?? []).length
        const closes = (line.match(/\}/g) ?? []).length
        if (opens > 0) started = true
        depth += opens - closes
        end = j
        if (started && depth <= 0) break
        if (!started && j > i + 1) break
      }
    }
    if (end > i + 1) fns.push({ name: def.name, start: i + 1, end: end + 1, params: def.params, length: end - i + 1 })
  }
  return fns
}

function maxLoopDepth(file: SourceFile, start: number, end: number): number {
  const lines = fileLines(file).slice(start - 1, end)
  const isLoop = (t: string) => /^(?:for|while|loop)\b/.test(t)
  let max = 0
  if (file.language === 'python') {
    const stack: number[] = []
    for (const raw of lines) {
      const t = raw.trim()
      if (!t || t.startsWith('#')) continue
      const indent = raw.length - raw.trimStart().length
      while (stack.length && stack[stack.length - 1] >= indent) stack.pop()
      if (isLoop(t)) stack.push(indent)
      max = Math.max(max, stack.length)
    }
    return max
  }
  let brace = 0
  const levels: number[] = []
  for (const raw of lines) {
    const t = raw.trim()
    const before = brace
    brace -= (raw.match(/\}/g) ?? []).length
    brace += (raw.match(/\{/g) ?? []).length
    if (isLoop(t)) levels.push(before + 1)
    while (levels.length && levels[levels.length - 1] > Math.max(brace, 0)) levels.pop()
    max = Math.max(max, levels.length)
  }
  return max
}

function flowQuestion(file: SourceFile, fn: Fn, index: number): Question {
  const body = fileLines(file).slice(fn.start - 1, fn.end)
  const text = body.join('\n')
  const hasLoop = /^\s*(?:for|while|loop)\b/m.test(text)
  const hasBranch = /^\s*(?:if|switch|match|case)\b/m.test(text)
  const hasCall = /[A-Za-z_]\w*\s*\(/.test(text.replace(new RegExp(`\\b${fn.name}\\s*\\(`), ''))
  const hasValueReturn = /^\s*return\s+\S/m.test(text)
  const params = fn.params.trim()
  const firstParam = params.split(',')[0]?.trim().toLowerCase() ?? ''

  const steps: string[] = []
  if (hasLoop) steps.push('uses a loop to repeat work over the input')
  if (hasBranch) steps.push('branches on a condition to pick a path')
  if (!hasLoop && !hasBranch) steps.push('runs its statements in order')
  if (hasCall) steps.push('calls helper code inside it')
  const closing = hasValueReturn ? 'returns a value from its return statement' : 'finishes without returning a value (void)'

  return {
    id: `flow:${file.path}:${fn.start}:${index}`,
    kind: 'flow',
    file: file.path,
    line: fn.start,
    tag: `Function flow · ${fn.name}()`,
    prompt: `Function flow — \`${fn.name}(${params})\` spans lines ${fn.start}–${fn.end} of this file.\n\nWalk me through what it does from start to finish: its inputs, the main steps, and what it sends back.`,
    concepts: [
      concept(params ? 'Takes inputs through its parameters' : 'Takes no inputs (or reads them from outside)', params ? ['param', 'argument', 'input', 'accept', 'pass', ...(firstParam.length >= 2 ? [firstParam] : [])] : ['no param', 'no input', 'none', 'outside', 'global']),
      concept(hasLoop ? 'Repeats work with a loop' : hasBranch ? 'Branches on a condition' : 'Runs a sequence of steps', hasLoop ? ['loop', 'repeat', 'iterat', 'for', 'while'] : hasBranch ? ['if', 'condition', 'check', 'branch', 'decide', 'logic'] : ['statement', 'step', 'line', 'sequence', 'then', 'process']),
      concept(hasCall ? 'Calls helper function(s) inside it' : 'Keeps the work inside the function itself', hasCall ? ['call', 'helper', 'function', 'method', 'invoke'] : ['inside', 'internal', 'inline', 'own', 'directly', 'itself']),
      concept(hasValueReturn ? 'Returns a result to the caller' : 'Returns nothing to the caller', hasValueReturn ? ['return', 'result', 'value', 'output', 'send back'] : ['nothing', 'void', 'no value', 'no return', 'none']),
    ],
    answer: `\`${fn.name}(${params})\` starts at line ${fn.start} and ends at line ${fn.end}. It ${steps.join(', ')}. It ${closing}.`,
    source: 'local',
  }
}

function complexityQuestion(file: SourceFile, fn: Fn, index: number): Question {
  const depth = maxLoopDepth(file, fn.start, fn.end)
  const labelled =
    depth === 0
      ? { name: 'constant time O(1)', any: ['constant', 'o(1)', 'no loop', 'independent', 'fixed', 'directly'] }
      : depth === 1
        ? { name: 'linear time O(n)', any: ['linear', 'o(n)', 'one loop', 'single loop', 'proportional', 'n times'] }
        : depth === 2
          ? { name: 'quadratic time O(n^2)', any: ['quadratic', 'o(n^2)', 'o(n²)', 'n^2', 'n²', 'nested', 'two loops', 'loop inside'] }
          : { name: `O(n^${depth})`, any: [`o(n^${depth})`, `o(n${'⁰¹²³⁴⁵⁶⁷⁸⁹'[depth] ?? '^' + depth})`, 'cubic', 'nested', 'three loops', 'many loops'] }
  const concepts: Concept[] = [
    concept(`Time complexity: ${labelled.name}`, labelled.any),
  ]
  if (depth >= 2) {
    concepts.push(concept('Explains why: nested loops multiply the work', ['nested', 'inside', 'inner', 'outer', 'multiply', 'product', 'for each', 'every']))
  } else if (depth === 1) {
    concepts.push(concept('Explains why: one loop touches each input item once', ['each', 'every', 'once', 'one loop', 'size', 'input', 'n']))
  } else {
    concepts.push(concept('No loop repeats work based on input size', ['no loop', 'no repetition', 'once', 'independent', 'size', 'fixed', 'one time']))
  }
  return {
    id: `complexity:${file.path}:${fn.start}:${index}`,
    kind: 'complexity',
    file: file.path,
    line: fn.start,
    tag: `Complexity · ${fn.name}()`,
    prompt: `What is the time complexity of \`${fn.name}()\` (lines ${fn.start}–${fn.end}) in its current form, and why?`,
    concepts,
    answer:
      depth === 0
        ? 'It is O(1) — constant time. There is no loop in the function, so the number of steps does not grow with the size of the input.'
        : depth === 1
          ? 'It is O(n) — linear time. There is one loop, so it does one unit of work for each of the n input items; double the input and the work doubles.'
          : depth === 2
            ? 'It is O(n²) — quadratic time. There is a loop inside another loop, so the inner loop runs once for every pass of the outer loop and the work grows with the square of n.'
            : `It is O(n^${depth}). There are ${depth} levels of nested loops, so the inner work runs once for every combination of the outer loop values.`,
    source: 'local',
  }
}

type Twist = { line: number; before: string; after: string; prompt: string; answer: string; concepts: Concept[] }

function twistFor(file: SourceFile, line: number, raw: string): Twist | null {
  const code = raw.trim()
  const withPrompt = (after: string, answer: string, concepts: Concept[]): Twist => ({
    line,
    before: code,
    after,
    prompt: `Code twist — the examiner edits line ${line}.\n\nBefore: \`${code}\`\nAfter:  \`${after}\`\n\nWhat happens to the program now, and why?`,
    answer,
    concepts,
  })

  const inc = code.match(/^(.+?)(\w+)\s*\+\+(.*)$/) ?? code.match(/^(.+?)\+\+\s*(\w+)(.*)$/)
  if (inc && !code.startsWith('//')) {
    const name = inc[2] ?? inc[1]
    const after = code.replace(`${name}++`, `${name}--`)
    return withPrompt(
      after,
      `The counter \`${name}\` now moves backwards instead of forwards. If it is the update step of a loop whose condition expects it to grow (like i < n), the condition never becomes false, so the loop runs forever and the program hangs. Even in other code the value goes the wrong way and the result is wrong or negative.`,
      [
        concept('The counter now decrements / goes the wrong direction', ['decrement', 'backward', 'backwards', 'decrease', 'reverse', 'minus', 'wrong direction', 'ulti']),
        concept('A loop that waits for it to grow runs forever', ['infinite', 'forever', 'never ends', 'never becomes false', 'hang', 'timeout', 'does not stop', 'never stop']),
        concept('Original behaviour was incrementing toward the stop value', ['increment', 'increase', 'original', 'forwards', 'would stop', 'should', 'grow']),
      ],
    )
  }

  const lessEq = code.match(/^(.+?)(\b\w+\s*)<(\s*[^;)]+)(.*)$/)
  if (lessEq && !lessEq[2].includes('->')) {
    const after = code.replace(`${lessEq[2]}<${lessEq[3]}`, `${lessEq[2]}<=${lessEq[3]}`)
    return withPrompt(
      after,
      `The check changes from < to <=, so the loop (or if) now includes the boundary value. A counted loop runs one extra time (classic off-by-one). If the bound is an array length or size, that extra pass reads or writes index n, which is outside the array: undefined values, garbage or a crash.`,
      [
        concept('Boundary value is now included / one extra iteration (off-by-one)', ['extra', 'one more', 'off by one', 'off-by-one', 'n + 1', 'boundary', 'includes', 'ek zyada', 'more time']),
        concept('Accessing index n is out of bounds for an array of size n', ['out of bound', 'out-of-bound', 'out of bounds', 'crash', 'invalid', 'undefined', 'index n', 'overflow', 'does not exist']),
        concept('Everything else behaves the same', ['otherwise', 'rest', 'same', 'except', 'only difference', 'rest of']),
      ],
    )
  }

  const greater = code.match(/^(.+?)(\b\w+\s*)>(\s*[^;)]+)(.*)$/)
  if (greater && !greater[2].includes('->') && !code.includes('>>')) {
    const after = code.replace(`${greater[2]}>${greater[3]}`, `${greater[2]}>=${greater[3]}`)
    return withPrompt(
      after,
      'The check changes from > to >=, so the boundary value now passes the condition too. A countdown loop runs one extra time (off-by-one), and if the value is used as an index it can step one slot beyond the data and read invalid memory or an undefined value.',
      [
        concept('Boundary value now passes / one extra iteration (off-by-one)', ['extra', 'one more', 'off by one', 'off-by-one', 'boundary', 'includes', 'equal', 'ek zyada']),
        concept('Going one past the data can crash or read invalid memory', ['out of bound', 'out-of-bound', 'crash', 'invalid', 'undefined', 'index', 'overflow', 'negative']),
        concept('Everything else behaves the same', ['otherwise', 'rest', 'same', 'except', 'only difference']),
      ],
    )
  }

  const range = code.match(/range\((\w+)([^)]*)\)/)
  if (range && file.language === 'python') {
    const after = code.replace(range[0], `range(${range[1]}${range[2]} + 1)`)
    return withPrompt(
      after,
      `range(${range[1]}${range[2]}) stops before its end value, so adding 1 makes the loop run one extra time (off-by-one). The last pass uses the boundary value: the result counts one too many, and if the body indexes a list it can read index ${range[1]}, which is outside a list of that length (IndexError).`,
      [
        concept('Loop runs one extra iteration (off-by-one)', ['extra', 'one more', 'off by one', 'off-by-one', 'boundary', 'n + 1', 'more time', 'ek zyada']),
        concept('Last pass hits index n, outside a list of length n', ['indexerror', 'index out', 'out of range', 'out of bound', 'crash', 'error', 'invalid', 'does not exist']),
        concept('Rest of the loop body is unchanged', ['otherwise', 'rest', 'same', 'except', 'only']),
      ],
    )
  }

  return null
}

type TwistEntry = { filePath: string; twist: Twist }

function findTwists(files: SourceFile[]): TwistEntry[][] {
  return files.map((file) => {
    const out: TwistEntry[] = []
    const lines = fileLines(file)
    lines.forEach((raw, i) => {
      const twist = twistFor(file, i + 1, raw)
      if (twist) out.push({ filePath: file.path, twist })
    })
    return out
  })
}

function flowPool(files: SourceFile[]): { file: SourceFile; fn: Fn }[][] {
  return files.map((file) =>
    findFunctions(file)
      .filter((fn) => fn.length >= 3 && fn.length <= 160)
      .sort((a, b) => b.length - a.length)
      .map((fn) => ({ file, fn })),
  )
}

// ---------- Session building ----------

function riskQuestions(project: Project, limit: number): Question[] {
  const byPath = new Map(project.files.map((file) => [file.path, file]))
  const seen = new Set<string>()
  const out: Question[] = []
  for (const risk of project.insights.risks) {
    const key = `${risk.file}:${risk.line}:${risk.ruleId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(riskQuestion(risk, byPath.get(risk.file), out.length))
    if (out.length >= limit) break
  }
  return out
}

function easyQuestions(project: Project): Question[] {
  const groups = scanSeeds(project.files)
  const picked = roundRobin(groups, 10)
  const risks = riskQuestions(project, 1)
  const lineQs = picked.map((seed, i) => lineQuestion(seed, i, false))
  const usedRiskLines = new Set(risks.map((risk) => `${risk.file}:${risk.line}`))
  const merged = [...risks, ...lineQs.filter((q) => !usedRiskLines.has(`${q.file}:${q.line}`))]
  return merged.slice(0, 10)
}

function mediumQuestions(project: Project): Question[] {
  const out: Question[] = []
  const pool = flowPool(project.files)
  const flowPicked = roundRobin(
    pool.map((group) => group.map((entry) => ({ ...entry }))),
    4,
  )
  flowPicked.forEach((entry, i) => {
    out.push(flowQuestion(entry.file, entry.fn, i))
  })
  flowPicked.slice(0, 2).forEach((entry, i) => {
    out.push(complexityQuestion(entry.file, entry.fn, i))
  })

  const twistPicked = roundRobin(findTwists(project.files), 2)
  const usedLines = new Set(out.map((q) => `${q.file}:${q.line}`))
  twistPicked.forEach(({ filePath, twist }, i) => {
    const key = `${filePath}:${twist.line}`
    if (usedLines.has(key)) return
    usedLines.add(key)
    out.push({
      id: `twist:${filePath}:${twist.line}:${i}`,
      kind: 'twist',
      file: filePath,
      line: twist.line,
      tag: 'Code twist',
      prompt: twist.prompt,
      concepts: twist.concepts,
      answer: twist.answer,
      twist: { line: twist.line, before: twist.before, after: twist.after },
      source: 'local',
    })
  })

  const risks = riskQuestions(project, 2).filter((q) => !usedLines.has(`${q.file}:${q.line}`))
  risks.forEach((q) => { usedLines.add(`${q.file}:${q.line}`) })
  out.push(...risks)

  if (out.length < 10) {
    const seeds = roundRobin(scanSeeds(project.files), 24).filter((seed) => !usedLines.has(`${seed.file.path}:${seed.line}`))
    // Medium never falls back to an Easy-style line check: the filler question
    // asks for an edge case as well, so Easy and Medium do not repeat.
    seeds.slice(0, 10 - out.length).forEach((seed, i) => {
      out.push(lineQuestion(seed, i, true))
      usedLines.add(`${seed.file.path}:${seed.line}`)
    })
  }
  return out.slice(0, 10)
}

// ---------- Cloud examiner ----------

const PLAN_TOTAL_CHARS = 90_000
const PLAN_FILE_CHARS = 24_000
const PLAN_LINE_CHARS = 320
const PLAN_KINDS = new Set(['line', 'flow', 'complexity', 'twist', 'risk', 'cloud'])

type PlanFile = { path: string; language: string; lines: number; code: string }

function digestFile(file: SourceFile, maxChars: number): PlanFile | null {
  const source = fileLines(file).slice(0, Math.max(1, file.lines))
  const rows: string[] = []
  let chars = 0
  for (let i = 0; i < source.length; i += 1) {
    const raw = source[i].length > PLAN_LINE_CHARS ? `${source[i].slice(0, PLAN_LINE_CHARS)} …` : source[i]
    const row = `${String(i + 1).padStart(4, ' ')} | ${raw}`
    if (chars + row.length + 1 > maxChars) break
    rows.push(row)
    chars += row.length + 1
  }
  if (rows.length === 0) return null
  return { path: file.path, language: file.language, lines: rows.length, code: rows.join('\n') }
}

// Files the cloud examiner will read. Bigger files go first so the main logic
// fits in the request; the order is restored to path order for the model.
export function planFiles(project: Project): PlanFile[] {
  const ordered = [...project.files].sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
  const out: PlanFile[] = []
  let total = 0
  for (const file of ordered) {
    const budget = Math.min(PLAN_FILE_CHARS, PLAN_TOTAL_CHARS - total)
    if (budget < 500) break
    const digest = digestFile(file, budget)
    if (!digest) continue
    out.push(digest)
    total += digest.code.length
  }
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

// Code around the question line, sent with grades and challenges so the model
// can check claims against the student's real code, not just the model answer.
export function codeContext(project: Project, question: Question): string {
  const file = project.files.find((item) => item.path === question.file)
  if (!file) return ''
  const lines = fileLines(file).slice(0, Math.max(1, file.lines))
  const from = Math.max(0, Math.min(Math.max(0, lines.length - 1), question.line - 18))
  const to = Math.min(lines.length, question.line + 22)
  const out = [`File: ${file.path} (${file.language}, lines ${from + 1}-${to})`]
  for (let i = from; i < to; i += 1) {
    const raw = lines[i].length > PLAN_LINE_CHARS ? `${lines[i].slice(0, PLAN_LINE_CHARS)} …` : lines[i]
    out.push(`${String(i + 1).padStart(4, ' ')} | ${raw}`)
  }
  if (question.twist) {
    out.push('', `Code twist on line ${question.twist.line}:`, `Before: ${question.twist.before}`, `After:  ${question.twist.after}`)
  }
  return out.join('\n').slice(0, 7000)
}

const KIND_TAG: Record<string, string> = {
  line: 'Line check',
  flow: 'Function flow',
  complexity: 'Complexity',
  twist: 'Code twist',
  risk: 'Risk trap',
  cloud: 'Examiner question',
}

function questionFromCloud(raw: unknown, digest: PlanFile[], index: number, lang: Lang): Question | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const filePath = typeof item.file === 'string' ? item.file.trim() : ''
  const target = digest.find((entry) => entry.path === filePath)
  if (!target) return null
  const line = Math.trunc(Number(item.line))
  if (!Number.isFinite(line) || line < 1 || line > target.lines) return null
  // The examiner must never show Hindi: Devanagari is turned back into Latin.
  const prompt = toLatin(typeof item.prompt === 'string' ? item.prompt.trim().slice(0, 1000) : '')
  const answer = toLatin(typeof item.answer === 'string' ? item.answer.trim().slice(0, 2200) : '')
  if (!prompt || !answer) return null
  // Urdu script is for the bilingual voice only. English mode always speaks the
  // English prompt, so no Urdu reaches an English voice.
  const rawTts = typeof item.tts === 'string' ? item.tts.trim().slice(0, 1200) : ''
  const tts = lang === 'bilingual' && /[\u0600-\u06FF]/.test(rawTts) ? rawTts : undefined
  const rawKind = typeof item.kind === 'string' ? item.kind.trim() : ''
  let kind: QuestionKind = PLAN_KINDS.has(rawKind) ? (rawKind as QuestionKind) : 'cloud'
  const tag =
    (typeof item.tag === 'string' && item.tag.trim() ? toLatin(item.tag.trim()).slice(0, 60) : KIND_TAG[kind]) ||
    'Examiner question'
  const before = typeof item.before === 'string' ? item.before.trim().slice(0, 300) : ''
  const after = typeof item.after === 'string' ? item.after.trim().slice(0, 300) : ''
  const twist = kind === 'twist' && before && after && before !== after ? { line, before, after } : undefined
  if (kind === 'twist' && !twist) kind = 'line'
  return {
    id: `cloud:${filePath}:${line}:${index}`,
    kind,
    file: filePath,
    line,
    tag,
    prompt,
    tts,
    concepts: [],
    answer,
    twist,
    source: 'cloud',
  }
}

async function cloudPlan(project: Project, mode: ModeId, lang: Lang, track: Track): Promise<Question[]> {
  const digest = planFiles(project)
  if (digest.length === 0) return []
  const reply = await planCloud({ level: mode, lang, track, project: project.name, files: digest })
  if (!reply) return []
  const out: Question[] = []
  const seen = new Set<string>()
  for (const raw of reply.questions) {
    const question = questionFromCloud(raw, digest, out.length, lang)
    if (!question) continue
    const key = `${question.file}:${question.line}:${question.kind}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(question)
    if (out.length >= 10) break
  }
  return out
}

// Local fallback for Hard mode: risk lines, trap checks and complexity traps.
// No plain line checks and no Medium-style twist, so Hard stays above Medium.
function hardFallbackQuestions(project: Project): Question[] {
  const all = roundRobin(scanSeeds(project.files), 12)
  const risks = riskQuestions(project, 2)
  const usedLines = new Set(risks.map((q) => `${q.file}:${q.line}`))
  const out: Question[] = [...risks]

  // Complexity on the biggest functions: a Hard probing question, not a Medium flow walk.
  const deep = flowPool(project.files)
    .flat()
    .filter((entry) => maxLoopDepth(entry.file, entry.fn.start, entry.fn.end) >= 2)
    .slice(0, 2)
  deep.forEach((entry, i) => {
    const question = complexityQuestion(entry.file, entry.fn, i)
    if (usedLines.has(`${question.file}:${question.line}`)) return
    usedLines.add(`${question.file}:${question.line}`)
    out.push(question)
  })

  const seeds = all.filter((seed) => !usedLines.has(`${seed.file.path}:${seed.line}`)).slice(0, 10 - out.length)
  seeds.forEach((seed, i) => out.push(lineQuestion(seed, i, true)))
  return out.slice(0, 10)
}

function localQuestions(project: Project, mode: ModeId, track: Track): Question[] {
  // An FYP raises Medium and Hard by one notch, also in the local fallback.
  // Easy stays easy on both tracks.
  const effective: ModeId = track === 'fyp' && mode !== 'easy' ? 'hard' : mode
  if (effective === 'hard') return hardFallbackQuestions(project)
  if (effective === 'medium') return mediumQuestions(project)
  return easyQuestions(project)
}

// A short viva ends too soon, so a session always has this many questions.
// Cloud questions come first; the local engine fills the rest.
const MIN_QUESTIONS = 10

export async function buildSession(
  project: Project,
  mode: ModeId,
  lang: Lang = 'en',
  track: Track = 'project',
): Promise<BuiltSession> {
  const cloud = await cloudPlan(project, mode, lang, track).catch(() => [])
  if (cloud.length > 0) {
    const missing = MIN_QUESTIONS - cloud.length
    if (missing <= 0) return { questions: cloud, cloudAvailable: true }
    const used = new Set(cloud.map((question) => `${question.file}:${question.line}`))
    const extra = localQuestions(project, mode, track)
      .filter((question) => !used.has(`${question.file}:${question.line}`))
      .slice(0, missing)
    return { questions: [...cloud, ...extra], cloudAvailable: true }
  }
  return { questions: localQuestions(project, mode, track), cloudAvailable: false }
}

// ---------- Grading ----------

function verdictFor(score: number): Verdict {
  return score >= 70 ? 'defended' : score >= 40 ? 'almost' : 'risky'
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()
}

export function skippedResult(question: Question, revealed: boolean): AnswerResult {
  return {
    questionId: question.id,
    score: 0,
    verdict: revealed ? 'revealed' : 'skipped',
    covered: [],
    missed: question.concepts.map((item) => item.label),
    answer: '',
  }
}

const LOCAL_NOTE =
  'Local fallback: the cloud examiner did not answer, so this score comes from keyword matching. It is not an AI judgement.'

function gradeLocal(question: Question, answer: string): AnswerResult {
  const text = normalize(answer)
  const words = text.split(/\s+/).filter(Boolean)
  const covered: string[] = []
  const missed: string[] = []
  for (const item of question.concepts) {
    const hit = item.any.some((token) => token.length > 0 && text.includes(token))
    if (hit) covered.push(item.label)
    else missed.push(item.label)
  }
  const total = Math.max(1, question.concepts.length)
  let score = Math.round((covered.length / total) * 100)
  if (words.length < 3) score = Math.min(score, 15)
  return {
    questionId: question.id,
    score,
    verdict: verdictFor(score),
    covered,
    missed,
    answer,
    feedback: LOCAL_NOTE,
    gradedBy: 'local',
  }
}

function gradeRough(question: Question, answer: string): AnswerResult {
  const student = new Set(normalize(answer).split(/\s+/).filter((word) => word.length >= 4))
  const model = normalize(question.answer).split(/\s+/).filter((word) => word.length >= 4)
  const unique = Array.from(new Set(model))
  const hits = unique.filter((word) => student.has(word))
  const ratio = unique.length ? hits.length / unique.length : 0
  const score = Math.min(85, Math.round(ratio * 100))
  return {
    questionId: question.id,
    score,
    verdict: verdictFor(score),
    covered: hits.slice(0, 6),
    missed: [],
    answer,
    feedback: `${LOCAL_NOTE} This one is a rough word-overlap check against the model answer.`,
    gradedBy: 'local',
  }
}

// Every answer goes to the cloud examiner first, including local questions.
// Only when the cloud does not answer does the keyword grader take over.
export async function gradeQuestion(
  question: Question,
  answer: string,
  options: { lang?: Lang; code?: string; level?: ModeId } = {},
): Promise<AnswerResult> {
  const result = await gradeCloud({
    question: question.prompt,
    modelAnswer: question.answer,
    studentAnswer: answer,
    code: options.code ?? '',
    lang: options.lang ?? 'en',
    level: options.level ?? 'medium',
  })
  if (result) {
    const score = Math.max(0, Math.min(100, Math.round(result.score)))
    return {
      questionId: question.id,
      score,
      verdict: verdictFor(score),
      covered: result.covered.map(toLatin).filter(Boolean),
      missed: result.missed.map(toLatin).filter(Boolean),
      answer,
      feedback: toLatin(result.feedback),
      feedbackTts: result.feedbackTts,
      gradedBy: 'cloud',
      metrics: result.metrics,
    }
  }
  return question.source === 'cloud' ? gradeRough(question, answer) : gradeLocal(question, answer)
}

// The student can challenge a verdict with evidence. The cloud examiner
// re-checks the code and keeps the score unless the argument proves a factual
// error. Returns null when the cloud is not available.
export async function challengeQuestion(
  question: Question,
  studentAnswer: string,
  argument: string,
  options: { previousScore: number; lang?: Lang; code?: string },
): Promise<{
  score: number
  verdict: Verdict
  covered: string[]
  missed: string[]
  feedback: string
  ruling: 'upheld' | 'adjusted'
  note: string
} | null> {
  const cloud = await challengeCloud({
    question: question.prompt,
    modelAnswer: question.answer,
    studentAnswer,
    argument,
    previousScore: options.previousScore,
    code: options.code ?? '',
    lang: options.lang ?? 'en',
  })
  if (!cloud) return null
  const score = Math.max(0, Math.min(100, Math.round(cloud.score)))
  return {
    score,
    verdict: verdictFor(score),
    covered: cloud.covered,
    missed: cloud.missed,
    feedback: cloud.feedback,
    ruling: cloud.ruling,
    note: cloud.note,
  }
}

// ---------- Summary ----------

export type FileHeat = { file: string; name: string; asked: number; score: number | null }
export type Summary = {
  total: number
  answered: number
  skipped: number
  average: number
  defended: number
  almost: number
  risky: number
  files: FileHeat[]
  weak: { label: string; count: number }[]
}

export function summarize(questions: Question[], results: Record<string, AnswerResult>): Summary {
  const total = questions.length
  let sum = 0
  let answered = 0
  let skipped = 0
  let defended = 0
  let almost = 0
  let risky = 0
  const fileMap = new Map<string, { asked: number; sum: number }>()
  const weakMap = new Map<string, number>()

  for (const question of questions) {
    const result = results[question.id]
    const score = result ? result.score : 0
    sum += score
    const bucket = fileMap.get(question.file) ?? { asked: 0, sum: 0 }
    bucket.asked += 1
    bucket.sum += score
    fileMap.set(question.file, bucket)
    if (!result) continue
    if (result.verdict === 'defended') defended += 1
    else if (result.verdict === 'almost') almost += 1
    else if (result.verdict === 'risky') risky += 1
    else skipped += 1
    if (result.verdict !== 'skipped' && result.verdict !== 'revealed') answered += 1
    if (result.verdict !== 'defended') {
      for (const label of result.missed) weakMap.set(label, (weakMap.get(label) ?? 0) + 1)
    }
  }

  const files: FileHeat[] = Array.from(fileMap.entries())
    .map(([file, bucket]) => ({
      file,
      name: file.slice(file.lastIndexOf('/') + 1),
      asked: bucket.asked,
      score: bucket.asked ? Math.round(bucket.sum / bucket.asked) : null,
    }))
    .sort((a, b) => (a.score ?? 101) - (b.score ?? 101) || a.file.localeCompare(b.file))

  const weak = Array.from(weakMap.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  return {
    total,
    answered,
    skipped,
    average: total ? Math.round(sum / total) : 0,
    defended,
    almost,
    risky,
    files,
    weak,
  }
}

export function heatLabel(score: number | null): string {
  if (score === null) return 'Not asked yet'
  if (score >= 70) return 'Defended'
  if (score >= 40) return 'Needs a second look'
  return 'Risky area'
}
