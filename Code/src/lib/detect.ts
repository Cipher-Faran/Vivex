// Line-level construct detection for the offline viva engine.
// This is a pattern-based browser pass (Phase 2 web build). The Rust AST
// engine is planned for the Tauri shell; the question shapes stay the same.

import type { LanguageId } from './files'

export type Concept = { label: string; any: string[] }
export type Found = { key: string; priority: number; ask: string; answer: string; concepts: Concept[] }

const lower = (value: string) => value.toLowerCase().replace(/\s+/g, ' ')

export function concept(label: string, any: string[]): Concept {
  return { label, any: any.map(lower).filter(Boolean) }
}

export function isComment(lang: LanguageId, t: string): boolean {
  if (!t) return true
  if (lang === 'asm') return t.startsWith(';')
  if (lang === 'web') return t.startsWith('<!--') || t.startsWith('--') || t.startsWith('//') || t.startsWith('#')
  if (lang === 'rust' && t.startsWith('#[')) return false
  return t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') || t.startsWith('#')
}

function skipLine(lang: LanguageId, t: string): boolean {
  if (!t) return true
  if (isComment(lang, t)) return true
  return /^[{}()[\];,.:]+$/.test(t) || /^(?:else\s*\{|}\s*else\s*\{)$/.test(t)
}

function callName(expr: string): string | null {
  const match = expr.match(/([A-Za-z_][\w]*)\s*\(/)
  if (!match) return null
  const name = match[1]
  if (/^(if|for|while|switch|catch|return|sizeof|typeof|print|echo|range|len|def|function)$/.test(name)) return null
  return name
}

function functionDef(lang: LanguageId, t: string): { name: string; params: string } | null {
  let match: RegExpMatchArray | null
  if (lang === 'python' && (match = t.match(/^(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/))) return { name: match[1], params: match[2] }
  if (lang === 'rust' && (match = t.match(/^(?:pub\s+)?(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/))) return { name: match[1], params: match[2] }
  if ((lang === 'js_ts' || lang === 'web') && (match = t.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)/))) return { name: match[1], params: match[2] }
  if (lang === 'js_ts' && (match = t.match(/^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/))) return { name: match[1], params: match[2] }
  if ((lang === 'c_cpp' || lang === 'java') && /\)\s*(?:const\s*)?\{?\s*$/.test(t) && !/^(if|for|while|switch|catch|else|do|return|case)\b/.test(t) && !t.includes('=')) {
    if ((match = t.match(/^(?:[\w:<>*&[\]]+\s+)+(\w+)\s*\(([^)]*)\)\s*(?:const\s*)?\{?$/))) return { name: match[1], params: match[2] }
  }
  return null
}

export { functionDef }

function asmFound(op: string, rest: string): Found | null {
  const target = rest.split(',')[0]?.trim() ?? ''
  const tag = (ask: string, answer: string, concepts: Concept[]): Found => ({ key: `asm-${op}`, priority: 1, ask, answer, concepts })
  switch (op) {
    case 'MOV':
      return tag('What does this MOV instruction do, and does it change the flags?', `MOV copies the value of the source operand (${rest}) into the destination (${target}). The source is not changed. MOV itself does not update the processor flags.`, [
        concept('Copies source into destination', ['copy', 'move', 'store', 'load', 'into', 'dest', target.toLowerCase()]),
        concept('Names the operands (source and destination)', ['source', 'dest', 'operand', 'register', 'memory', 'value']),
        concept('Does not change flags', ['flag', 'not change', 'same', 'unchanged', 'no effect']),
      ])
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV':
    case 'INC':
    case 'DEC':
    case 'NEG':
    case 'XOR':
      return tag(`What does this ${op} instruction change, and what happens to the flags?`, `${op} performs an arithmetic or bitwise operation on the operands (${rest}) and stores the result in the destination operand. The processor flags (zero, carry, sign) are updated from the result, so a later conditional jump can test it.`, [
        concept('Performs the operation and stores the result in the destination', [op.toLowerCase(), 'result', 'dest', 'store', 'add', 'subtract', 'increment', 'decrement', 'change']),
        concept('Updates the processor flags', ['flag', 'zero', 'carry', 'sign', 'zf', 'cf', 'sf']),
        concept('Destination operand is read and written', ['dest', 'register', target.toLowerCase(), 'operand']),
      ])
    case 'CMP':
      return tag('How does CMP work, and why is it placed before a jump?', `CMP compares two operands (${rest}) by subtracting the source from the destination internally and setting the flags from the result. It does not change either operand. A conditional jump right after it (JE, JNE, JG, JL, ...) reads those flags to decide whether to branch.`, [
        concept('Compares two operands by subtracting them', ['compare', 'subtract', 'difference', 'cmp', 'compare']),
        concept('Sets flags without changing the operands', ['flag', 'not change', 'same', 'operand', 'unchanged']),
        concept('A following conditional jump reads the flags', ['jump', 'branch', 'je', 'jne', 'jg', 'jl', 'jz', 'jnz', 'conditional', 'flag']),
      ])
    case 'JMP':
      return tag('What does this JMP instruction do to the program flow?', `JMP is an unconditional jump: it loads the instruction pointer with the target label (${rest}) so the next instruction comes from there. The code between the JMP and the label is skipped, and an unconditional jump backwards can create an infinite loop.`, [
        concept('Unconditional jump to the target label', ['jump', 'unconditional', 'always', 'label', 'target', 'goto']),
        concept('Changes the instruction pointer / next instruction', ['ip', 'instruction pointer', 'next instruction', 'flow', 'control', 'pc']),
        concept('Skips code between here and the label', ['skip', 'ignore', 'between', 'not run', 'infinite', 'bypass']),
      ])
    case 'JE':
    case 'JZ':
    case 'JNE':
    case 'JNZ':
    case 'JG':
    case 'JL':
    case 'JGE':
    case 'JLE':
    case 'JA':
    case 'JB':
    case 'JAE':
    case 'JBE':
      return tag(`When does this ${op} instruction jump, and when does it not jump?`, `${op} is a conditional jump. It reads the flags set by the previous instruction (usually CMP) and jumps to the label (${rest}) only when the condition matches; otherwise execution falls through to the next instruction.`, [
        concept('Conditional jump that depends on the flags', ['condition', 'flag', 'cmp', 'compare', 'zero', 'equal', 'greater', 'less']),
        concept('Jumps only when the condition matches', ['jump', 'true', 'match', 'equal', 'if', 'only', 'then', 'jab']),
        concept('Otherwise it falls through to the next instruction', ['fall', 'next', 'continue', 'not jump', 'otherwise', 'no jump', 'skip']),
      ])
    case 'LOOP':
      return tag('What does LOOP do with CX and the target label?', `LOOP decrements CX by 1 and jumps to the target label (${rest}) if CX is not zero. When CX reaches zero, execution continues with the next instruction. It is a counted loop built for the CX register.`, [
        concept('Decrements CX', ['cx', 'decrement', 'minus', 'one', 'dec']),
        concept('Jumps to the label while CX is not zero', ['jump', 'not zero', 'nonzero', 'jump', 'label', 'loop', 'until']),
        concept('Stops when CX reaches zero', ['zero', 'stop', 'end', 'finish', 'done']),
      ])
    case 'LEA':
      return tag('What does LEA load into the register?', `LEA loads the effective address (the offset of ${rest}) into ${target}. It computes the address, it does not read the memory at that address. Compilers also use it for fast arithmetic with base/index registers.`, [
        concept('Loads an address (offset), not the data at it', ['address', 'offset', 'effective', 'not read', 'pointer', 'location']),
        concept('Stores the address in the destination register', ['register', 'dest', target.toLowerCase(), 'lea']),
        concept('Used for pointer arithmetic', ['arithmetic', 'calculate', 'compute', 'base', 'index', 'array']),
      ])
    case 'INT':
      return tag('What does INT 21h do, and where does it get the service number?', `INT 21h calls a DOS service. The function number is placed in AH before the call: AH=4Ch ends the program, AH=09h prints a string ending with $, AH=02h prints one character, AH=01h reads a character, and AH=3Ch/3Dh/3Eh open/read/write files. Arguments go in registers and results come back in registers.`, [
        concept('Calls a DOS service through an interrupt', ['dos', 'interrupt', 'service', 'int 21', 'bios', 'system call']),
        concept('The function number is in AH', ['ah', 'function', 'service number', 'register']),
        concept('Arguments/results pass through registers', ['register', 'argument', 'result', 'dx', 'ax', 'output', 'input']),
      ])
    case 'PUSH':
    case 'POP':
      return tag(`What does ${op} change, and why is it paired with the other stack instruction?`, `${op} moves a value between a register/memory and the stack: PUSH decrements SP and writes the value, POP reads the top value and increments SP. Programs push registers before a procedure call or loop and pop them afterwards to restore the original values.`, [
        concept('Uses the stack and the stack pointer SP', ['stack', 'sp', 'top', 'pointer']),
        concept(op === 'PUSH' ? 'PUSH writes a value onto the stack' : 'POP reads the top value back', ['push', 'pop', 'write', 'read', 'store', 'restore', 'value']),
        concept('Keeps values balanced so the stack is restored', ['restore', 'balance', 'save', 'original', 'return', 'matched']),
      ])
    case 'CALL':
      return tag('What happens to the flow and the stack when CALL runs?', `CALL pushes the address of the next instruction (the return address) on the stack and jumps to the procedure (${rest}). When the procedure reaches RET, it pops that address so execution continues right after the CALL.`, [
        concept('Pushes the return address on the stack', ['return address', 'push', 'stack', 'save', 'next instruction']),
        concept('Jumps to the procedure', ['jump', 'procedure', 'call', 'target', 'label', 'function', 'subroutine']),
        concept('RET returns to the instruction after CALL', ['ret', 'return', 'back', 'resume', 'continue']),
      ])
    case 'RET':
      return tag('How does RET get back to the caller?', `RET pops the return address from the stack into IP, so execution continues at the instruction after the matching CALL. The stack must be balanced before RET, otherwise it returns to the wrong place.`, [
        concept('Pops the return address from the stack', ['pop', 'return address', 'stack', 'ip']),
        concept('Continues after the CALL', ['after', 'call', 'back', 'caller', 'continue', 'resume']),
        concept('Stack must be balanced', ['balance', 'stack', 'wrong', 'crash', 'corrupt']),
      ])
    case 'PROC':
      return tag('What does PROC declare?', `PROC starts a procedure (${rest || target}) — a named block that CALL can invoke and RET returns from. The procedure ends at its matching ENDP. It works like a function: parameters and results are passed through registers or the stack.`, [
        concept('Declares a named procedure', ['procedure', 'function', 'declare', 'start', 'subroutine']),
        concept('Called with CALL and ended by ENDP/RET', ['call', 'ret', 'endp', 'invoke', 'return']),
        concept('Shares data through registers or the stack', ['register', 'stack', 'parameter', 'argument', 'data', 'pass']),
      ])
    case 'ENDP':
      return tag('What does ENDP close?', `ENDP marks the end of the procedure with the same name. Lines after it are not part of the procedure; execution only gets back to the caller through RET.`, [
        concept('Ends the matching procedure', ['end', 'procedure', 'close', 'finish', 'proc']),
        concept('Matches the PROC of the same name', ['proc', 'same name', 'match', 'pair']),
        concept('Flow returns with RET, not by falling through', ['ret', 'return', 'caller', 'fall', 'call']),
      ])
    case 'DB':
    case 'DW':
    case 'DD':
      return tag(`What does ${op} reserve in the data segment?`, `${op} defines data in memory: DB reserves bytes (often a string or characters), DW reserves 16-bit words and DD reserves 32-bit doublewords. The label before it becomes the address/name of that data, and the operands are the initial values.`, [
        concept(op === 'DB' ? 'Reserves bytes (characters/string)' : 'Reserves words/doublewords (numbers)', ['byte', 'word', 'doubleword', 'db', 'dw', 'data', 'reserve', 'allocate', 'string', 'character', 'number']),
        concept('Gives the data a label/address in the data segment', ['label', 'address', 'name', 'data segment', 'memory']),
        concept('Stores the initial value', ['initial', 'value', 'store', 'define', 'put', 'assign']),
      ])
    default:
      return null
  }
}

export function detect(lang: LanguageId, raw: string): Found | null {
  const t = raw.trim()
  if (skipLine(lang, t)) return null

  // ---------- 8086 Assembly ----------
  if (lang === 'asm') {
    const body = t.replace(/^[A-Za-z_]\w*:\s*/, '')
    const match = body.match(/^([A-Za-z]+)\b\s*(.*)$/)
    if (!match) return null
    const op = match[1].toUpperCase()
    const rest = match[2].replace(/;.*$/, '').trim()
    if (rest.startsWith('MACRO') || rest.startsWith('EQU')) return null
    return asmFound(op, rest)
  }

  // ---------- Web: SQL, PHP and HTML ----------
  if (lang === 'web') {
    const sql = t.match(/^(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE|WITH)\b/i)
    if (sql) {
      const keyword = sql[1].toUpperCase()
      if (keyword === 'SELECT' || keyword === 'WITH') {
        const hasWhere = /\bwhere\b/i.test(t)
        return {
          key: 'sql-select', priority: 1,
          ask: 'What does this query return, and which clause controls how many rows come back?',
          answer: `SELECT reads rows from the table(s). The column list picks which fields come back, and the WHERE clause (${hasWhere ? 'present on this line' : 'missing here, so every row is returned unless it is added later'}) filters which rows match. It is a read-only query and does not change stored data.`,
          concepts: [
            concept('Reads/returns rows from the table (does not change data)', ['select', 'read', 'return', 'fetch', 'get', 'row', 'record', 'does not change', 'read only']),
            concept('WHERE filters the rows and the column list picks the fields', ['where', 'filter', 'condition', 'column', 'field', 'all', '*']),
          ],
        }
      }
      if (keyword.startsWith('INSERT')) {
        return { key: 'sql-insert', priority: 1, ask: 'What does this statement change in the database?', answer: 'INSERT adds one or more new rows to the table. The column list names the fields and VALUES supplies the data for each new row. Values must come from bound parameters so user text cannot change the SQL.', concepts: [
          concept('Adds a new row/record to the table', ['insert', 'add', 'new row', 'create', 'record', 'store']),
          concept('Column list and VALUES supply the data', ['column', 'value', 'field', 'data']),
          concept('Use bound/prepared values, not string concatenation', ['parameter', 'prepared', 'bind', 'safe', 'injection', 'escape', 'placeholder']),
        ] }
      }
      if (keyword.startsWith('UPDATE')) {
        const hasWhere = /\bwhere\b/i.test(t)
        return { key: 'sql-update', priority: 1, ask: 'Which rows does this statement change, and what happens if WHERE is missing?', answer: `UPDATE changes existing rows that match the WHERE clause (${hasWhere ? 'present here' : 'missing here, so it would change every row in the table'}). SET names the columns and their new values. Always confirm the WHERE condition before running it.`, concepts: [
          concept('Changes existing rows that match the WHERE condition', ['update', 'change', 'modify', 'row', 'where', 'condition']),
          concept('Without WHERE every row is changed', ['all', 'every', 'entire', 'without where', 'no where']),
          concept('SET assigns new column values', ['set', 'column', 'value', 'field', 'new']),
        ] }
      }
      if (keyword.startsWith('DELETE')) {
        const hasWhere = /\bwhere\b/i.test(t)
        return { key: 'sql-delete', priority: 1, ask: 'Which rows does this statement remove, and what is the risk?', answer: `DELETE removes rows that match the WHERE clause (${hasWhere ? 'present here' : 'missing here, so it would delete every row'}). It is not the same as DROP TABLE: the table still exists but the data is gone. Always run the SELECT with the same WHERE first.`, concepts: [
          concept('Removes rows that match the WHERE condition', ['delete', 'remove', 'row', 'where', 'condition']),
          concept('Without WHERE every row is deleted', ['all', 'every', 'entire', 'without where', 'no where']),
          concept('Table stays, only rows are removed', ['table', 'drop', 'still', 'exists', 'data', 'gone']),
        ] }
      }
      if (keyword === 'CREATE TABLE') {
        return { key: 'sql-create', priority: 1, ask: 'What does this statement define?', answer: 'CREATE TABLE defines a new table and its columns: each column has a name and a data type, plus constraints such as PRIMARY KEY, NOT NULL and FOREIGN KEY. Constraints protect data quality and enforce relationships between tables.', concepts: [
          concept('Creates a new table', ['create', 'new table', 'define', 'table']),
          concept('Columns have names and data types', ['column', 'type', 'varchar', 'int', 'field', 'name', 'datatype']),
          concept('Constraints like primary key keep data valid', ['primary key', 'constraint', 'not null', 'foreign key', 'unique', 'valid', 'rule']),
        ] }
      }
      return { key: 'sql-alter', priority: 2, ask: 'What does this statement change about the database?', answer: 'ALTER or DROP changes the table structure itself (adds, changes or removes columns) or removes the table and all its data. DROP TABLE deletes the structure and the rows, so it is far more destructive than DELETE.', concepts: [
        concept('Changes or removes the table structure', ['alter', 'drop', 'structure', 'table', 'column', 'remove', 'delete']),
        concept('DROP removes the table and its data for good', ['data', 'all', 'gone', 'structure', 'destructive', 'table']),
      ] }
    }

    const superGlobal = t.match(/\$_(GET|POST|REQUEST|COOKIE|FILES|SERVER)\b/)
    if (superGlobal) {
      return { key: 'php-raw-input', priority: 0, ask: 'Where does this value come from, and why must it be checked before use?', answer: `\$_${superGlobal[1]} holds raw data sent by the browser. An attacker can put anything in it, so it is untrusted input. Always validate it (type, length, allowed values) and escape it for the place it goes (prepared statements for SQL, htmlspecialchars for HTML, never into a shell) before using it.`, concepts: [
        concept('It is raw input sent by the client/browser', ['raw', 'input', 'user', 'client', 'browser', 'request', 'attacker', 'untrusted']),
        concept('Untrusted data can be tampered with', ['tamper', 'any', 'untrusted', 'fake', 'malicious', 'inject', 'hack']),
        concept('Validate and escape before use', ['validate', 'sanitize', 'escape', 'check', 'filter', 'prepared', 'htmlspecialchars', 'never trust']),
      ] }
    }

    if (/mysqli_query\s*\(|->query\s*\(|->prepare\s*\(|mysqli_prepare\s*\(/.test(t)) {
      const prepared = /prepare/i.test(t)
      return { key: 'php-query', priority: 0, ask: 'What does this call do, and how does it avoid SQL injection?', answer: prepared ? 'This prepares or runs a parameterised SQL statement. The query text and the values are sent separately, so user input is treated as data and cannot change the SQL logic.' : 'This sends a raw SQL string to the database. If any part of the string was built from user input, that input can change the query (SQL injection). Use a prepared statement with bound parameters instead.', concepts: [
        concept('Sends a query to the database', ['query', 'database', 'sql', 'execute', 'run', 'mysql']),
        concept(prepared ? 'Prepares the statement so values are bound separately' : 'Concatenated user input can cause SQL injection', prepared ? ['prepare', 'parameter', 'bind', 'separate', 'placeholder', 'safe'] : ['injection', 'inject', 'concatenat', 'user', 'untrusted', 'hack', 'malicious']),
        concept('Check the result/errors of the call', ['result', 'error', 'check', 'fail', 'return', 'handle']),
      ] }
    }

    if (/^<\s*(form|input|script|a|img|table|button|select|textarea|link)\b/i.test(t) || /^<!doctype/i.test(t)) {
      const tag = t.match(/^<\s*(\w+)/)?.[1]?.toLowerCase() ?? 'html'
      const copy: Record<string, [string, string]> = {
        form: ['What does this form element do when the user submits it?', 'The form groups input fields and sends their values to the server when submitted. The action attribute names the target URL and method says GET (values in the URL) or POST (values in the body). Never trust the submitted values on the server.'],
        input: ['What does this input element provide, and how is its value checked?', 'An input element creates a field the user can type in or select. Its type (text, number, email, password) gives a hint and the name attribute is the key sent to the server. Client-side checks can be bypassed, so validate on the server too.'],
        script: ['What does this script tag add to the page?', 'A script element loads or contains JavaScript that runs in the browser after parsing. A src attribute loads an external file and inline code runs directly. External scripts block HTML parsing unless they are marked defer or async.'],
        a: ['What does this link do, and what can go wrong with the href?', 'An anchor creates a clickable link to the URL in href. If href is built from user input, it can become a javascript: link or open redirect. Validate or escape the URL before rendering it.'],
        img: ['What does this image tag do, and what should its alt text say?', 'An img tag loads an image from src and shows it in the page. alt gives a text description when the image fails or for screen readers. It is also a good place to prevent XSS: escape the attributes.'],
        table: ['What does this table element structure?', 'A table element holds rows (tr) and cells (td/th). th marks a header cell. Styling and layout are best done with CSS; tables are for tabular data.'],
        button: ['What does this button do?', 'A button is a clickable control. Inside a form it submits the form unless type="button" is set. Its handler runs in the browser, so any action it triggers must still be checked on the server.'],
        select: ['What does this select element let the user choose?', 'A select element offers a list of option values. The chosen value is sent under the select name when the form submits, and the server must check that it is an allowed value.'],
        textarea: ['What does this textarea element collect?', 'A textarea lets the user type multi-line text. Its value is sent with the form and must be validated and escaped on the server before storing or displaying it.'],
        link: ['What does this link tag load?', 'A link tag connects an external resource to the page, most often a CSS stylesheet through rel="stylesheet" and href. It lives in the head, not in the visible body.'],
      }
      const [ask, answer] = copy[tag] ?? ['What does this HTML element do?', 'This tag is an HTML element that structures or displays content on the page.']
      return { key: `html-${tag}`, priority: 2, ask, answer, concepts: [
        concept('Names what the element does on the page', ['element', 'tag', 'html', 'page', 'content', 'display', 'create', tag]),
        concept('Explains its main attribute or purpose', ['attribute', 'href', 'src', 'name', 'type', 'action', 'value', 'load', 'send', 'form', 'style']),
        concept('Talks about safety/validation where user data is involved', ['validate', 'escape', 'server', 'trust', 'safe', 'xss', 'inject', 'check']),
      ] }
    }
  }

  // ---------- Rust specifics ----------
  if (lang === 'rust' && /^let\s+(mut\s+)?\w+/.test(t)) {
    const mutable = /^let\s+mut\b/.test(t)
    const name = t.match(/^let\s+(?:mut\s+)?(\w+)/)?.[1] ?? 'x'
    return {
      key: 'rust-let', priority: 2,
      ask: 'What does this let binding create, and why does `mut` matter?',
      answer: `It creates the binding ${name} and stores the value of the right-hand side in it. ${mutable ? '`mut` makes the binding mutable, so later code can change its value; without it the compiler rejects reassignment.' : 'Without `mut` a Rust binding is immutable: its value cannot be changed after this line, which prevents accidental writes.'}`,
      concepts: [
        concept('Binds a value to a variable name', ['store', 'bind', 'assign', 'variable', 'value', name]),
        concept(mutable ? '`mut` allows the value to change later' : 'The binding is immutable and cannot be changed', mutable ? ['mut', 'mutable', 'change', 'modify', 'reassign', 'update'] : ['immutable', 'cannot change', 'read-only', 'not change', 'constant', 'fixed']),
        concept('The right-hand side is evaluated first', ['right', 'first', 'evaluat', 'compute', 'initial', 'value']),
      ],
    }
  }

  // ---------- Java main ----------
  if (/^(?:public\s+)?static\s+void\s+main\s*\(/.test(t)) {
    return { key: 'main', priority: 1, ask: 'Why is this method special, and who calls it?', answer: 'This is the program entry point. The JVM calls main(String[] args) when the program starts, and args holds the command-line arguments passed to the program. Execution begins at the first statement inside main.', concepts: [
      concept('It is the entry point called by the JVM', ['entry', 'start', 'jvm', 'begin', 'run', 'first', 'main']),
      concept('String[] args receives command-line arguments', ['arg', 'argument', 'command', 'parameter', 'input', 'string']),
      concept('Execution starts at the first line inside main', ['first', 'inside', 'start', 'begin', 'execute']),
    ] }
  }

  // ---------- Functions, classes ----------
  const def = functionDef(lang, t)
  if (def) {
    const firstParam = def.params.trim().split(',')[0]?.trim().toLowerCase() ?? ''
    return {
      key: 'def', priority: 1,
      ask: 'What does this line declare, and how does the rest of the program use it?',
      answer: `It declares a function named ${def.name} that takes ${def.params.trim() ? `the parameters (${def.params.trim()})` : 'no parameters'}. Other code calls it with arguments, its body runs line by line, and its return statement sends a value back to the caller (or nothing if it returns void).`,
      concepts: [
        concept('Declares a named function/method that can be called', ['function', 'declare', 'defin', 'call', 'method', 'procedure', 'reuse', def.name.toLowerCase()]),
        concept('Takes parameters as inputs', ['param', 'argument', 'input', ...(firstParam.length >= 2 ? [firstParam] : [])]),
        concept('Sends a result back to the caller', ['return', 'result', 'back', 'value', 'void', 'nothing']),
      ],
    }
  }

  const klass = t.match(/^(?:export\s+)?(?:public\s+|private\s+|protected\s+|abstract\s+)?(?:class|struct|interface|enum)\s+(\w+)/)
  if (klass) {
    return {
      key: 'class', priority: 2,
      ask: `What does this declaration define, and what gets created when you use ${klass[1]}?`,
      answer: `It defines a type named ${klass[1]}. A class/struct groups related data (fields) together with the operations (methods) that work on that data. Creating an object (an instance) of it gives each copy its own field values.`,
      concepts: [
        concept('Defines a type/blueprint for objects', ['type', 'blueprint', 'template', 'define', 'class', 'struct', 'object', 'design']),
        concept('Groups related data/fields', ['data', 'field', 'variable', 'propert', 'member', 'state', 'attribute']),
        concept('Instances/objects are created with their own values', ['instance', 'object', 'new', 'create', 'own', 'copy', klass[1].toLowerCase()]),
      ],
    }
  }

  // ---------- Loops ----------
  if (lang === 'python' && /^for\s+\w+\s+in\s+/.test(t)) {
    const match = t.match(/^for\s+(\w+)\s+in\s+(.+?):?$/)
    const name = match?.[1] ?? 'i'
    const iter = (match?.[2] ?? '').trim()
    const range = iter.match(/^range\((.*)\)$/)
    if (range) {
      return {
        key: 'for', priority: 1,
        ask: 'What does this loop do, and how many times does the body run?',
        answer: `A for loop that repeats its body once for every value from range(${range[1]}). The loop variable ${name} (${iter.replace(/^range\(|\)$/g, '')}) takes each value in order, starting at ${/^\s*\d+\s*,/.test(range[1]) ? 'the given start value' : '0'} by default, and the loop stops after the last value.`,
        concepts: [
          concept('Repeats the body for every value in the range', ['loop', 'repeat', 'iterate', 'each', 'every', 'range', 'baar baar']),
          concept('Loop variable takes the values in order', [name.length >= 2 ? name.toLowerCase() : 'values', 'starts at', '0', 'in order', 'n times', 'value']),
          concept('Stops after the last value', ['stop', 'end', 'last', 'after', 'finish', 'khatam', 'exit']),
        ],
      }
    }
    return {
      key: 'for', priority: 1,
      ask: 'What does this loop walk through, and how does it stop?',
      answer: `A for loop that walks through each item of ${iter} in order, stores the current item in ${name}, and runs the body once per item. It stops after the last item.`,
      concepts: [
        concept('Iterates over each item of the collection in order', ['loop', 'repeat', 'item', 'element', 'list', 'iterat', 'each', 'collection']),
        concept('Loop variable holds the current item', [name.length >= 2 ? name.toLowerCase() : 'item', 'current', 'value', 'item', 'element']),
        concept('Stops after the last item', ['stop', 'end', 'last', 'after', 'finish', 'khatam']),
      ],
    }
  }

  if (lang !== 'python' && /^for\s*\(/.test(t)) {
    const match = t.match(/^for\s*\(([^)]*)\)/)
    const parts = (match?.[1] ?? '').split(';').map((part) => part.trim())
    if (parts.length === 3) {
      const [init, cond, update] = parts
      return {
        key: 'for', priority: 1,
        ask: 'Break this for loop into its three parts and explain how it executes.',
        answer: `A counted for loop. Initialisation runs once before the loop (${init || 'none'}). Before every pass the condition (${cond || 'true'}) is checked, and the body runs only while it is true. After each pass the update step runs (${update || 'none'}), then the condition is checked again. The loop ends at the first false check.`,
        concepts: [
          concept('Initialisation runs once before the loop', ['once', 'before', 'initial', init.length >= 2 ? init.toLowerCase() : 'start']),
          concept('The condition is checked before every pass', ['condition', 'check', 'test', 'before', 'true', 'each pass', 'shart']),
          concept('Update runs after each pass and repeats until the condition is false', ['update', 'increment', 'step', 'after', 'repeat', 'false', 'ends', 'stop', update.length >= 2 ? update.toLowerCase() : 'next']),
        ],
      }
    }
    return {
      key: 'for', priority: 1,
      ask: 'What does this for loop repeat, and when does it stop?',
      answer: 'A for loop header. It repeats the body while its condition is true, and stops at the first false check.',
      concepts: [
        concept('Repeats the body while the condition is true', ['loop', 'repeat', 'iterate', 'true', 'body']),
        concept('Stops when the condition becomes false', ['stop', 'false', 'end', 'condition', 'check']),
      ],
    }
  }

  if (/^while\s*[([ ]/.test(t)) {
    const cond = t.match(/^while\s*\(?(.*?)\)?:?$/)?.[1] ?? 'the condition'
    return {
      key: 'while', priority: 1,
      ask: 'What does this while loop do, and what can go wrong with it?',
      answer: `A while loop. It checks ${cond} before every pass and runs the body only while that condition is true, so the body can run zero times. Something inside the loop must change the condition (for example an increment), otherwise the loop runs forever.`,
      concepts: [
        concept('Condition is checked before every pass', ['condition', 'check', 'test', 'before', 'true', 'shart']),
        concept('Body runs only while true and may run zero times', ['repeat', 'loop', 'while', 'zero', 'skip', 'never', 'may not', 'run', 'baar baar']),
        concept('Needs a change inside to avoid an infinite loop', ['infinite', 'terminate', 'end', 'change', 'update', 'increment', 'decrement', 'never ends', 'badal', 'hang']),
      ],
    }
  }

  if (/^do\b/.test(t)) {
    return {
      key: 'do', priority: 1,
      ask: 'How is this do-while loop different from a plain while loop?',
      answer: 'A do-while loop runs its body first and checks the condition at the bottom. That means the body runs at least once, even if the condition starts false. It repeats while the condition stays true.',
      concepts: [
        concept('Body runs first, condition is checked after', ['body', 'first', 'after', 'bottom', 'end', 'condition']),
        concept('Always runs at least once', ['once', 'at least', 'always', 'minimum', 'one']),
        concept('Repeats while the condition is true', ['repeat', 'while', 'true', 'loop', 'until', 'false']),
      ],
    }
  }

  if (lang === 'rust' && /^loop\s*\{/.test(t)) {
    return {
      key: 'loop', priority: 1,
      ask: 'What does a Rust `loop` do, and how does it end?',
      answer: '`loop` repeats its body forever. It only ends when a `break` runs inside it (optionally with a value), or when the function returns. Unlike while/for, the compiler knows it loops until break.',
      concepts: [
        concept('Repeats forever (infinite loop)', ['forever', 'infinite', 'always', 'repeat', 'never ends', 'until break']),
        concept('Ends only with break or return', ['break', 'return', 'exit', 'stop', 'value']),
        concept('A break can return a value from the loop', ['value', 'result', 'break']),
      ],
    }
  }

  // ---------- Conditionals ----------
  if (/^else\s+if\s*[([ ]/.test(t)) {
    return {
      key: 'else-if', priority: 1,
      ask: 'When is this else-if branch checked?',
      answer: 'This branch is checked only when the earlier if (and any earlier else-if) conditions were false. If its own condition is true, its body runs; otherwise control moves on to the next branch or past the whole chain. Only one branch of the chain ever runs.',
      concepts: [
        concept('Checked only after earlier conditions failed', ['after', 'earlier', 'previous', 'false', 'first', 'previous']),
        concept('Runs when its own condition is true', ['condition', 'true', 'run', 'body', 'match']),
        concept('Only one branch of the chain runs', ['one', 'only', 'next', 'skip', 'chain', 'otherwise']),
      ],
    }
  }
  if (/^else\b/.test(t)) {
    return {
      key: 'else', priority: 1,
      ask: 'When does this else block run?',
      answer: 'The else block runs only when every if / else-if condition above it was false. It is the fallback path and needs no condition of its own.',
      concepts: [
        concept('Runs when all earlier conditions were false', ['false', 'all', 'none', 'earlier', 'above', 'condition', 'failed']),
        concept('It is the fallback/default path', ['fallback', 'default', 'otherwise', 'else', 'plan b', 'remaining']),
      ],
    }
  }
  if (/^if\s*[([ ]/.test(t)) {
    const cond = t.match(/^if\s*\(?(.*?)\)?:?$/)?.[1] ?? 'the condition'
    return {
      key: 'if', priority: 1,
      ask: 'When does the body of this if statement run, and when is it skipped?',
      answer: `An if statement. It evaluates ${cond} once. The body runs only when the condition is true; when it is false, control jumps past the body to the else branch or the next statement.`,
      concepts: [
        concept('Checks a condition', ['condition', 'check', 'test', 'evaluat', 'shart']),
        concept('Body runs only when the condition is true', ['true', 'only', 'when', 'tab', 'match']),
        concept('Body is skipped (or else runs) when it is false', ['false', 'skip', 'else', 'otherwise', 'next', 'warna', 'ignore', 'jump']),
      ],
    }
  }

  if (/^(?:switch|match)\s*[([ ]/.test(t)) {
    return {
      key: 'switch', priority: 1,
      ask: 'How does this switch/match choose which branch to run?',
      answer: 'It evaluates the value once and compares it against each case/pattern, running only the matching branch. Each branch needs a break in C/Java/JS, otherwise execution falls through into the next case. A default/_ branch covers values that match nothing.',
      concepts: [
        concept('Evaluates the value once and picks the matching branch', ['match', 'case', 'branch', 'compare', 'value', 'equal', 'pick', 'choose']),
        concept('Only one branch should run (break matters in switch)', ['break', 'one', 'only', 'fall', 'next', 'stop']),
        concept('Default/_ handles unmatched values', ['default', '_', 'otherwise', 'none', 'fallback', 'no match']),
      ],
    }
  }

  // ---------- return ----------
  if (/^return\b/.test(t)) {
    const expr = t.replace(/^return\b/, '').replace(/;\s*$/, '').trim()
    const bare = expr.length === 0
    return {
      key: 'return', priority: 1,
      ask: 'What happens when this return line runs?',
      answer: bare
        ? 'It exits the current function immediately and gives control back to the caller with no value. Any lines after it in the same function never run.'
        : `It ends the current function immediately and sends the value of \`${expr}\` back to the caller. Any code after this line in the same function never runs.`,
      concepts: [
        concept('Ends the function immediately', ['end', 'exit', 'stop', 'immediately', 'leave', 'terminat', 'wapis']),
        concept(bare ? 'Returns no value' : 'Sends the computed value back to the caller', bare ? ['nothing', 'no value', 'void', 'none', 'control', 'caller'] : ['value', 'result', 'caller', 'back', 'send', 'return', expr.toLowerCase()]),
        concept('Code after this line does not run', ['after', 'later', 'never', 'not run', 'skip', 'remaining', 'below']),
      ],
    }
  }

  // ---------- Error handling, files, memory ----------
  if (/^try\b|^except\b|^}\s*catch\b|^catch\s*\(/.test(t)) {
    return {
      key: 'try', priority: 2,
      ask: 'What does this try/except structure protect against?',
      answer: 'It starts error handling. The try block runs normally; if something inside it throws an error, control jumps straight to the except/catch handler. The handler can report the problem or recover, so the program does not crash.',
      concepts: [
        concept('It handles errors/exceptions instead of crashing', ['error', 'exception', 'handle', 'catch', 'except', 'try', 'protect']),
        concept('Control jumps to the handler when an error is thrown', ['throw', 'fail', 'jump', 'transfer', 'catch', 'except', 'error', 'raise']),
        concept('Program can recover and continue', ['recover', 'continue', 'crash', 'safe', 'graceful', 'keep running']),
      ],
    }
  }

  if ((lang === 'python' && /^with\s+open\s*\(/.test(t)) || /\bfopen\s*\(/.test(t)) {
    return {
      key: 'file', priority: 2,
      ask: 'What does this line open, and how is the file closed again?',
      answer: 'It opens a file so the program can read from or write to it. A Python `with open(...)` block closes the file automatically when the block ends, even if an error happens inside. With fopen you must call fclose yourself and handle a NULL result when the file cannot be opened.',
      concepts: [
        concept('Opens a file for reading or writing', ['open', 'file', 'read', 'write', 'handle']),
        concept('The file is closed after the block (or must be closed manually)', ['close', 'with', 'automatic', 'fclose', 'release', 'end']),
        concept('Missing or unreadable files must be handled', ['error', 'missing', 'fail', 'null', 'exception', 'check', 'exist']),
      ],
    }
  }

  if (/\b(?:malloc|calloc|realloc|free)\s*\(/.test(t) || (lang === 'c_cpp' && /\bnew\s+\w/.test(t)) || (lang === 'c_cpp' && /\bdelete\b/.test(t))) {
    const releasing = /\b(?:free|delete)\b/.test(t)
    return {
      key: 'heap', priority: 2,
      ask: releasing ? 'Why is this release line needed, and what happens without it?' : 'Where does this memory come from, and what must happen to it later?',
      answer: releasing
        ? 'It releases memory that was allocated on the heap. Without it (and without any other reference), the memory stays reserved until the program ends: that is a memory leak. After freeing, the pointer must not be used again.'
        : 'It allocates memory on the heap at runtime (not on the stack). The request can fail and return NULL (or throw `bad_alloc`), so check it. Every successful allocation must be freed with free/delete when it is no longer needed, otherwise the program leaks memory.',
      concepts: [
        concept('Memory is allocated on the heap at runtime', ['heap', 'allocat', 'memory', 'reserve', 'new', 'malloc', 'dynamic']),
        concept('The allocation can fail and must be checked', ['check', 'null', 'fail', 'error', 'throw', 'size', 'available']),
        concept('It must be freed later to avoid a memory leak', ['free', 'delete', 'leak', 'release', 'clean', 'deallocat']),
      ],
    }
  }

  if (lang === 'c_cpp' && /->/.test(t)) {
    return {
      key: 'arrow', priority: 2,
      ask: 'What does the arrow operator do on this line?',
      answer: 'The arrow operator accesses a member through a pointer: p->name means (*p).name. The pointer must point to a valid object first; if it is NULL or dangling, dereferencing it is undefined behaviour and usually crashes.',
      concepts: [
        concept('Accesses a member through a pointer', ['pointer', 'member', 'access', 'dereferenc', 'arrow', 'struct', 'field']),
        concept('It is the same as (*p).member', ['(*', 'same', 'equivalent', 'dot', 'dereferenc']),
        concept('The pointer must be valid (not NULL/dangling)', ['valid', 'null', 'dangling', 'crash', 'check', 'undefined', 'initialise', 'initialize']),
      ],
    }
  }

  if (lang === 'c_cpp' && /^[A-Za-z_][\w\s]*\*\s*[A-Za-z_]\w*\s*=\s*&/.test(t)) {
    return {
      key: 'pointer', priority: 2,
      ask: 'What is stored in this pointer, and how do you reach the original variable through it?',
      answer: 'The `&` gives the address of a variable, so the pointer stores where that variable lives in memory. Dereferencing with `*pointer` reads or writes the original variable, not a copy. Modifying the variable through the pointer changes the original value.',
      concepts: [
        concept('The pointer stores the address of another variable', ['address', 'store', 'pointer', '&', 'location', 'point']),
        concept('Dereferencing (*) reads/writes the original variable', ['dereferenc', '*', 'original', 'value', 'read', 'write', 'modify']),
        concept('It is not a copy, so changes are visible through both names', ['copy', 'same', 'original', 'change', 'both', 'alias']),
      ],
    }
  }

  // ---------- Imports, I/O, calls, assignment ----------
  if (/^(?:import\s|from\s+\w+\s+import\b|#include\b|use\s+\w|require\s*\(|include\s*\(|using\s+namespace\b)/.test(t)) {
    return {
      key: 'import', priority: 2,
      ask: 'What does this include/import line bring into the file?',
      answer: 'It brings a library, header or module into this file so its functions, types and constants can be used below. By itself it runs no application logic; it only makes external names available to the compiler/interpreter.',
      concepts: [
        concept('Imports/includes a library, header or module', ['import', 'include', 'bring', 'load', 'add', 'library', 'module', 'header', 'package']),
        concept('Its names can be used later in the file', ['below', 'later', 'use', 'available', 'access', 'call', 'after', 'scope']),
        concept('The external/standard library is separate from this file', ['external', 'standard', 'library', 'package', 'header', 'built-in', 'system', 'outside']),
      ],
    }
  }

  if (/\b(?:scanf|gets|fgets|getline|cin\s*>>|input\s*\(|prompt\s*\(|nextInt|nextLine|nextDouble|readLine|readln)\b/.test(t)) {
    return {
      key: 'input', priority: 2,
      ask: 'Where does this value come from, and why does it need checking before use?',
      answer: 'It reads a value from the user (keyboard / standard input) and stores it in a variable. Input is untrusted: it can be missing, the wrong type, too long or out of range. Check that the read succeeded and that the value is valid before using it; unsafe reads like gets/scanf("%s") can overflow the buffer.',
      concepts: [
        concept('Reads input from the user/keyboard/stdin', ['read', 'input', 'user', 'keyboard', 'stdin', 'scan', 'enter', 'cin']),
        concept('Stores/passes the value into a variable', ['store', 'save', 'variable', 'into', 'assign', 'put', 'rakh']),
        concept('Untrusted input must be validated/checked', ['valid', 'check', 'untrusted', 'sanitize', 'trust', 'range', 'error', 'fail', 'overflow', 'safe']),
      ],
    }
  }

  if (/(?:console\.log|System\.out\.print(?:ln|f)?|\bprintf\b|std::cout|\bcout\s*<<|\bprint\s*\(|\becho\b)/.test(t)) {
    return {
      key: 'print', priority: 2,
      ask: 'What does this line do with its value, and does it change any program data?',
      answer: 'It writes a value to the output (console, screen or HTML page). It only displays the value to the user; it does not change the program state or the variables behind it.',
      concepts: [
        concept('Writes output to the console/screen/page', ['print', 'write', 'display', 'show', 'output', 'screen', 'console', 'stdout', 'echo', 'log']),
        concept('Shows a value/text/variable', ['value', 'text', 'string', 'variable', 'expression', 'format', 'result', 'message']),
        concept('Only displays it; does not change program data', ['not change', 'only', 'display only', 'no effect', 'state', 'data', 'nothing', 'side effect', 'unchanged']),
      ],
    }
  }

  const simpleCall = t.match(/^(?:await\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(([^)]*)\)\s*;?$/)
  if (simpleCall && !/^(if|for|while|switch|catch|return|else|do|try|with|sizeof|typeof|print|echo|range|len)$/.test(simpleCall[1])) {
    const name = simpleCall[1]
    const args = simpleCall[2].trim()
    return {
      key: 'call', priority: 2,
      ask: 'What happens when this function call runs?',
      answer: `It calls the function \`${name}\` and passes ${args ? `the arguments (${args.slice(0, 80)})` : 'no arguments'}. Control jumps into that function body, it runs and returns, and the return value (if any) is used or ignored here.`,
      concepts: [
        concept('Calls/invokes a function or method', ['call', 'invoke', 'run', 'execut', 'use', name.toLowerCase()]),
        concept('Passes arguments to it (or none)', ['argument', 'param', 'pass', 'input', 'value', 'none', 'no argument']),
        concept('The function runs and may return a result/effect', ['return', 'result', 'effect', 'output', 'work', 'then', 'back']),
      ],
    }
  }

  const assign = t.match(/^(?:(?:const|let|var|final|static|int|float|double|char|long|short|bool|boolean|string|auto|unsigned|signed|struct|mut|\$)\s+)*\$?([A-Za-z_]\w*)\s*(?::\s*[\w<>[\], ]+)?=(?!=)\s*(.+?);?$/)
  if (assign && !/^(if|for|while|return|else|def|class|function|import|from|const|let|var|int|float|double|char|long|short|bool|string)$/.test(assign[1])) {
    const name = assign[1]
    const rhs = assign[2].trim()
    const called = callName(rhs)
    if (/^(?:input|prompt)\s*\(/.test(rhs) || /scanf|cin\s*>>|readLine|nextInt|nextLine|getline/.test(rhs)) {
      return {
        key: 'input', priority: 2,
        ask: 'Where does the value of this variable come from, and why must it be validated?',
        answer: `It reads a value from the user and stores it in \`${name}\`. Input is untrusted: it can be empty, the wrong type or out of range, so validate it before using it in calculations or queries.`,
        concepts: [
          concept('Reads input from the user', ['read', 'input', 'user', 'keyboard', 'stdin', 'enter']),
          concept(`Stores the value in ${name}`, [name.toLowerCase(), 'store', 'save', 'variable', 'assign', 'rakh']),
          concept('Untrusted input must be validated', ['valid', 'check', 'untrusted', 'sanitize', 'trust', 'range', 'error', 'safe']),
        ],
      }
    }
    return {
      key: 'assign', priority: 3,
      ask: `What is stored in \`${name}\` on this line?`,
      answer: called
        ? `The right-hand side is evaluated first: it calls \`${called}(...)\` (${rhs.slice(0, 80)}), and the returned result is stored in the variable \`${name}\`. Later lines read \`${name}\` to use that value.`
        : `The expression on the right (${rhs.slice(0, 80)}) is evaluated first, and its result is stored in the variable \`${name}\`. Later lines read \`${name}\` to use that value.`,
      concepts: [
        concept(`Stores the right-hand result in ${name}`, [name.toLowerCase(), 'store', 'assign', 'save', 'value', 'variable', 'rakh']),
        concept('The right-hand side is calculated first', ['right', 'first', 'evaluat', 'calculat', 'comput', 'expression']),
        concept(called ? `It calls ${called}()` : 'The variable is used again by later code', called ? [called.toLowerCase(), 'call', 'function', 'method', 'invoke'] : ['later', 'use', 'read', 'below', 'next', 'reuse', 'access']),
      ],
    }
  }

  return null
}
