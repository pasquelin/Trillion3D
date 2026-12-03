// The WGSL expressions and their JavaScript (`shaderRun.fixture.ts`), the statements round them read
// by `Translator` (`shaderRunTranslator.fixture.ts`): every operator a call of `$b`, every swizzle
// one of `$sw`; each expression's WGSL type followed (`shaderRunTypes.fixture.ts`), so a division
// or a remainder of integers is the integer one (`/u`, `/i`, `%u`, `%i`) wherever it stands.
import { assigned } from './shaderRunBuiltins.fixture.ts'
import { BINARY, DEPTH, type Expression, PREFIX, SWIZZLE } from './shaderRunSyntax.fixture.ts'
import {
  binaryType,
  callType,
  elementOf,
  kindOf,
  literalType,
  memberOf,
  NO_TYPES,
  type ProgramTypes,
  type Type,
  typeOf,
} from './shaderRunTypes.fixture.ts'

/** The bit searches: a search of an `i32` that finds no bit is −1. */
const BIT_SEARCH = /^first(?:Leading|Trailing)Bit$/
/** Each integer kind's reading of 32 bits: an `i32` signed, a `u32` unsigned. */
const READ_AS: Record<string, string> = { i: '$signed', u: '$unsigned' }
/** `value` read as its type: an `i32`, or a vector of them, signed, a `u32` wrapped to 32 bits — the
 *  operators run in doubles, a sum, a difference or a product past 2³² or below zero, and answer a
 *  bitwise result unsigned (`shaderRunOperators.fixture.ts`), as a bit search answers all ones. */
const asType = (value: Expression): Expression => {
  const read = READ_AS[kindOf(value.type)]
  return read ? { js: `${read}(${value.js})`, type: value.type } : value
}

/** The operators named by the kind of their result (`ExpressionTranslator.binary`). */
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '>>'])
/** The suffix of `op` of a result of `type`: `u`, `i`, `f` (no float right shift), or none where the
 *  operator is no arithmetic one or the type unknown. */
function suffixOf(op: string, type: Type) {
  const kind = ARITHMETIC.has(op) ? kindOf(type) : ''
  if (kind === 'u') return 'u'
  if (kind === 'i' || kind === 'AI') return 'i'
  return (kind === 'f' || kind === 'AF') && op !== '>>' ? 'f' : ''
}

/** A bitcast to a word, `token` (`bitcast_u32`, `bitcast_vec2i`) of `value`, read as its type: a
 *  word's 32 bits as they are, a float's encoding (`bitcast_u32`'s, of the unsigned word as wide). */
function wordCast(token: string, value: Expression, type: Type): Expression {
  const word = ['i', 'u', 'AI'].includes(kindOf(value.type))
  const unsigned = token.replace(/i32$/, 'u32').replace(/(vec[234])i$/, '$1u')
  return asType({ js: word ? value.js : `${unsigned}(${value.js})`, type })
}

/** WGSL tokens to JavaScript expressions, each with its WGSL type, the names' types read from the
 *  scopes a reader of statements opens and from the program's. */
export class ExpressionTranslator {
  at = 0
  private readonly t: string[]
  /** The program's names' types beyond the function's (`programTypes`). */
  protected readonly types: ProgramTypes
  /** The function's names' types, a block's own innermost. */
  protected readonly scopes: Map<string, Type>[] = [new Map()]
  constructor(t: string[], types: ProgramTypes = NO_TYPES) {
    this.t = t
    this.types = types
  }
  peek = () => this.t[this.at]
  next = () => this.t[this.at++]
  eat(token: string) {
    if (this.next() !== token) throw new Error(`WGSL: ${token} expected at token ${this.at - 1}`)
  }
  /** The tokens up to the `>` that closes the template list the next token, `<`, opens. */
  template() {
    const inner: string[] = []
    this.eat('<')
    for (let depth = 1; ;) {
      const token = this.next()
      depth += DEPTH[token] ?? 0
      if (depth <= 0) return inner
      inner.push(token)
    }
  }
  private typeOfName(name: string): Type {
    if (name === 'true' || name === 'false') return 'bool'
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const type = this.scopes[i].get(name)
      if (type !== undefined) return type
    }
    return this.types.values.get(name) ?? ''
  }
  /** `op` on `left` and `right`: an arithmetic operator named by its result's kind, `u` or `i`
   *  appended for a word (an abstract integer's an `i32`'s), `f` for a float — so a division of
   *  integers truncates, a right shift of a signed integer is the arithmetic one, a product of words
   *  wraps and one of floats does not, and a single-precision scope rounds the float ones alone. */
  binary(op: string, left: Expression, right: Expression): Expression {
    const type = binaryType(op, left.type, right.type)
    if (op === '&&' || op === '||') return { js: `(${left.js}${op}${right.js})`, type }
    return asType({ js: `$b("${op}${suffixOf(op, type)}",${left.js},${right.js})`, type })
  }
  expression(min = 1): Expression {
    let left = this.unary()
    for (let op = this.peek(); BINARY[op] >= min; op = this.peek()) {
      this.next()
      left = this.binary(op, left, this.expression(BINARY[op] + 1))
    }
    return left
  }
  unary(): Expression {
    const token = this.peek()
    const prefix = PREFIX[token]
    if (prefix) {
      const value = (this.next(), this.unary())
      return asType({ js: prefix(value.js, value.type), type: value.type })
    }
    if (token === '*') {
      const value = (this.next(), this.unary())
      return { js: `$deref(${value.js})`, type: /^ptr<(.*)>$/.exec(value.type)?.[1] ?? '' }
    }
    // `&` hands an atomic its pointer, through `$ref`.
    if (token === '&') {
      const target = (this.next(), this.postfix(this.primary()))
      return {
        js: `$ref(()=>${target.js},(v)=>{${assigned(target.js, 'v')};})`,
        type: target.type && `ptr<${target.type}>`,
      }
    }
    return this.postfix(this.primary())
  }
  primary(): Expression {
    let token = this.next()
    if (token === '(') {
      const inner = this.expression()
      this.eat(')')
      return { js: `(${inner.js})`, type: inner.type }
    }
    if (/^0x/i.test(token))
      return { js: String(Number(token.replace(/[iu]$/i, ''))), type: literalType(token) }
    if (/^[\d.]/.test(token))
      return { js: String(Number(token.replace(/[uif]$/i, ''))), type: literalType(token) }
    // A typed array's constructor, `array<vec2f,5>(…)`: its template read for its type, its values
    // an array.
    const array = token === 'array' && this.peek() === '<' ? this.template() : undefined
    // A vector's templated constructor, `vec3<bool>(…)`: its shorthand, `vec3b` for a boolean one.
    if (/^vec[234]$/.test(token) && this.peek() === '<') token += this.template()[0][0]
    if (this.peek() !== '(') return { js: token, type: this.typeOfName(token) }
    this.next()
    const args: Expression[] = []
    while (this.peek() !== ')') {
      args.push(this.expression())
      if (this.peek() === ',') this.next()
    }
    this.next()
    const type = array
      ? typeOf(['array', '<', ...array, '>'], this.types.aliases)
      : callType(
          token,
          args.map((arg) => arg.type),
          this.types,
        )
    if (token.startsWith('bitcast_') && ['i', 'u'].includes(kindOf(type)))
      return wordCast(token, args[0], type)
    const js = `${token}(${args.map((arg) => arg.js)})`
    // A bit search answers all ones when it finds none: −1 when it searches an `i32`.
    return BIT_SEARCH.test(token) ? asType({ js, type }) : { js, type }
  }
  postfix(value: Expression): Expression {
    for (;;) {
      if (this.peek() === '.') {
        this.next()
        const member = this.next()
        value = {
          js: SWIZZLE.test(member) ? `$sw(${value.js},"${member}")` : `${value.js}.${member}`,
          type: memberOf(value.type, member, this.types),
        }
      } else if (this.peek() === '[') {
        this.next()
        // An index is an integer: one of an unknown type, run in doubles, is truncated there.
        value = {
          js: `${value.js}[Math.trunc(${this.expression().js})]`,
          type: elementOf(value.type),
        }
        this.eat(']')
      } else return value
    }
  }
}
