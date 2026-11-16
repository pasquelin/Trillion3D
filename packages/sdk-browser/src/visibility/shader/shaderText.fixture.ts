/**
 * Runs a function of a shader (`lineWgsl.ts`: `lineClip`, `lineDash`; `spriteWgsl.ts`: `spriteAt`;
 * `../../modules/guides/guideShaders.ts`: `guideCorner`) on the CPU: a small reader of the statements and
 * expressions they use — declarations, compound assignments, one guarded return or assignment,
 * arithmetic on scalars, vectors and column-major matrices, column indexing, swizzles, comparisons
 * and `select` axis by axis, `length`, `normalize`, `floor`, `cos`, `sin`, `min`, `max`, `abs`,
 * `sqrt`, the vector constructors and other texts' functions. The tests measure what the real
 * text does, not a copy of its formula; the cut rule reads
 * `../../geometry/cut/wgslPredicate.fixture.ts`.
 */
type Value = number | number[] | number[][] | boolean
type Call = (...args: Value[]) => Value
/** A run's arguments, its locals and the functions a caller named (`runShaderText`). */
type Scope = Record<string, Value | Call>
const TOKEN = /\s*(\d+\.?\d*|[A-Za-z_]\w*|&&|\|\||==|!=|<=|>=|[-+*/(),.<>:![\]])/y

function tokens(text: string) {
  const out: string[] = []
  TOKEN.lastIndex = 0
  while (/\S/.test(text.slice(TOKEN.lastIndex))) {
    const found = TOKEN.exec(text)
    if (!found) throw new Error(`unread shader text: ${text.slice(TOKEN.lastIndex)}`)
    out.push(found[1])
  }
  return out
}

const lift = (a: Value, b: Value, f: (x: number, y: number) => number): Value => {
  if (Array.isArray(a) || Array.isArray(b)) {
    const size = Array.isArray(a) ? a.length : (b as number[]).length
    return Array.from({ length: size }, (_, i) => f(axis(a, i), axis(b, i)))
  }
  return f(a as number, b as number)
}
/** Axis `i` of a vector, or the scalar itself. */
const axis = (v: Value, i: number) => (Array.isArray(v) ? (v[i] as number) : (v as number))
/** A comparison, axis by axis on vectors (a vector of 1 and 0), as WGSL compares them. */
const compare = (f: (x: number, y: number) => boolean) => (a: Value, b: Value) =>
  Array.isArray(a) || Array.isArray(b)
    ? lift(a, b, (x, y) => +f(x, y))
    : f(a as number, b as number)
/** A column-major matrix times a vector: the sum of its columns, each by one coordinate. */
const product = (m: number[][], v: number[]) =>
  m[0].map((_, row) => m.reduce((sum, column, c) => sum + column[row] * v[c], 0))
const isMatrix = (v: Value): v is number[][] => Array.isArray(v) && Array.isArray(v[0])
const AXES = 'xyzw'
const CALLS: Record<string, Call> = {
  select: (a, b, c) =>
    Array.isArray(c) ? (c as number[]).map((on, i) => (on ? axis(b, i) : axis(a, i))) : c ? b : a,
  length: (v) => Math.hypot(...(v as number[])),
  normalize: (v) => (v as number[]).map((x) => x / Math.hypot(...(v as number[]))),
  floor: (v) => Math.floor(v as number),
  cos: (v) => Math.cos(v as number),
  sin: (v) => Math.sin(v as number),
  min: (a, b) => lift(a, b, Math.min),
  max: (a, b) => lift(a, b, Math.max),
  abs: (v) => lift(v, v, Math.abs),
  sqrt: (v) => Math.sqrt(v as number),
}
/** A constructor's arguments in a row; `vecN` of one scalar fills its N axes with it. */
const vector = (name: string, args: Value[]) => {
  const size = Number(/^vec([234])/.exec(name)?.[1] ?? 0)
  const splat = size && args.length === 1 && !Array.isArray(args[0])
  return (splat ? Array(size).fill(args[0]) : args.flat()) as number[]
}

/** Evaluates one expression of the shader text over the named values. */
function evaluate(text: string, scope: Scope): Value {
  const list = tokens(text)
  let at = 0
  const peek = () => list[at],
    take = (want?: string) => {
      const token = list[at++]
      if (want && token !== want) throw new Error(`expected ${want}, read ${token}`)
      return token
    }
  const LEVELS = [['||'], ['&&'], ['==', '!=', '<', '>', '<=', '>='], ['+', '-'], ['*', '/']]
  const APPLY: Record<string, (a: Value, b: Value) => Value> = {
    '||': (a, b) => !!a || !!b,
    '&&': (a, b) => !!a && !!b,
    '==': compare((x, y) => x === y),
    '!=': compare((x, y) => x !== y),
    '<': compare((x, y) => x < y),
    '>': compare((x, y) => x > y),
    '<=': compare((x, y) => x <= y),
    '>=': compare((x, y) => x >= y),
    '+': (a, b) => lift(a, b, (x, y) => x + y),
    '-': (a, b) => lift(a, b, (x, y) => x - y),
    '*': (a, b) => (isMatrix(a) ? product(a, b as number[]) : lift(a, b, (x, y) => x * y)),
    '/': (a, b) => lift(a, b, (x, y) => x / y),
  }
  const level = (rank: number): Value => {
    if (rank === LEVELS.length) return unary()
    let left = level(rank + 1)
    while (LEVELS[rank].includes(peek())) left = APPLY[take()](left, level(rank + 1))
    return left
  }
  const unary = (): Value => {
    if (peek() === '-') {
      take()
      return lift(0, unary(), (x, y) => x - y)
    }
    let value = primary()
    while (peek() === '.' || peek() === '[') {
      if (take() === '[') {
        value = (value as number[][])[level(0) as number]
        take(']')
        continue
      }
      const picked = [...take()].map((axis) => (value as number[])[AXES.indexOf(axis)])
      value = picked.length === 1 ? picked[0] : picked
    }
    return value
  }
  const primary = (): Value => {
    const token = take()
    if (token === '(') {
      const inner = level(0)
      take(')')
      return inner
    }
    if (/^\d/.test(token)) return Number(token)
    if (peek() !== '(') {
      if (!(token in scope)) throw new Error(`unknown name ${token}`)
      return scope[token] as Value
    }
    take('(')
    const args: Value[] = []
    while (peek() !== ')') {
      args.push(level(0))
      if (peek() === ',') take()
    }
    take(')')
    const own = scope[token]
    if (typeof own === 'function') return own(...args)
    return CALLS[token] ? CALLS[token](...args) : vector(token, args)
  }
  const value = level(0)
  if (at !== list.length) throw new Error(`unread tokens in ${text}`)
  return value
}

/** Splits at the commas outside parentheses. */
function topLevel(text: string) {
  const parts: string[] = []
  let depth = 0,
    start = 0
  ;[...text].forEach((c, i) => {
    depth += c === '(' ? 1 : c === ')' ? -1 : 0
    if (c !== ',' || depth !== 0) return
    parts.push(text.slice(start, i))
    start = i + 1
  })
  return [...parts, text.slice(start)]
}

/** Runs one declaration or assignment — `a*=b` included — into `scope`. */
function assign(statement: string, scope: Scope) {
  const declared = statement.replace(/^(let|var)\s+/, '')
  for (const part of topLevel(declared)) {
    const [name, ...expression] = part.split('=')
    const value = evaluate(expression.join('='), scope),
      target = name.trim().replace(/[-+*/]$/, ''),
      op = name.trim().slice(target.length)
    scope[target] = op ? evaluate(`${target}${op}(${expression.join('=')})`, scope) : value
  }
}

/** The function `source` declares, run on its arguments: `lineClip` returns a clip position,
 *  `lineDash` whether the pixel is drawn, `spriteAt` a sprite's corner, `guideCorner` a guide's
 *  through the `lineClip` of `calls`. */
export function runShaderText<Result = number[]>(source: string, calls: Scope = {}) {
  const open = source.indexOf('{')
  const params = topLevel(source.slice(source.indexOf('(') + 1, source.indexOf(')')))
  const names = params.map((p) => p.trim().split(/[\s:]+/)[0])
  const body = source.slice(open + 1, source.lastIndexOf('}'))
  const statements = body
    .split(/;|\n/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '}')
  return (...args: Value[]): Result => {
    const scope: Scope = { ...calls }
    names.forEach((name, i) => (scope[name] = args[i]))
    for (const statement of statements) {
      const guarded = statement.match(/^if\((.*)\)\{?return (.*?)\}?$/)
      if (guarded) {
        if (evaluate(guarded[1], scope)) return evaluate(guarded[2], scope) as Result
        continue
      }
      const when = statement.match(/^if\((.*?)\)\{?(.*?)\}?$/)
      if (when) {
        if (evaluate(when[1], scope)) assign(when[2], scope)
        continue
      }
      if (statement.startsWith('return ')) return evaluate(statement.slice(7), scope) as Result
      assign(statement, scope)
    }
    throw new Error('the line function returned nothing')
  }
}
