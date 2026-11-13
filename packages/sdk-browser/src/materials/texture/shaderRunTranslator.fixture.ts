// The WGSL tokens and their JavaScript (`shaderRun.fixture.ts`): every operator a call of `$b`,
// every swizzle one of `$sw`, a declaration's zero by `shaderRunStructs.fixture`; each expression's
// WGSL type followed (`shaderRunTypes.fixture.ts`), so a division or a remainder of integers is
// the integer one (`/u`, `/i`, `%u`, `%i`) wherever it stands.
import { assigned } from './shaderRunBuiltins.fixture.ts'
import { zeroOf } from './shaderRunStructs.fixture.ts'
import {
  binaryType,
  callType,
  concrete,
  elementOf,
  kindOf,
  literalType,
  memberOf,
  NO_TYPES,
  type ProgramTypes,
  type Type,
  typeOf,
} from './shaderRunTypes.fixture.ts'

const SWIZZLE = /^(?:[xyzw]{1,4}|[rgba]{1,4})$/
/** Each binary operator's precedence, the loosest first. */
const BINARY: Record<string, number> = Object.fromEntries(
  ['||', '&&', '|', '^', '&', '== !=', '< > <= >=', '<< >>', '+ -', '* / %'].flatMap((ops, i) =>
    ops.split(' ').map((op) => [op, i + 1]),
  ),
)
const DEPTH: Record<string, number> = { '<': 1, '>': -1, '>>': -2 }

/** An expression's JavaScript and its WGSL type ('' unknown). */
interface Expression {
  readonly js: string
  readonly type: Type
}

/** WGSL tokens to JavaScript text: every operator a call of `$b`, every swizzle one of `$sw`. */
export class Translator {
  at = 0
  /** The scalar integer type the function being translated returns, if any: its value wrapped to
   *  it, as a `u32` below zero, run in doubles, is. */
  private integer = ''
  private readonly t: string[]
  /** The program's names' types beyond the function's (`programTypes`). */
  private readonly types: ProgramTypes
  /** The function's names' types, a block's own innermost. */
  private readonly scopes: Map<string, Type>[] = [new Map()]
  constructor(t: string[], types: ProgramTypes = NO_TYPES) {
    this.t = t
    this.types = types
  }
  peek = () => this.t[this.at]
  next = () => this.t[this.at++]
  eat(token: string) {
    if (this.next() !== token) throw new Error(`WGSL: ${token} expected at token ${this.at - 1}`)
  }
  /** Skips an attribute, `@name` or `@name(…)`. */
  attribute() {
    this.next()
    this.next()
    if (this.peek() === '(') while (this.next() !== ')');
  }
  /** The tokens up to the `>` that closes the template list the next token, `<`, opens. */
  template() {
    const inner: string[] = []
    this.eat('<')
    for (let depth = 1; ; ) {
      const token = this.next()
      depth += DEPTH[token] ?? 0
      if (depth <= 0) return inner
      inner.push(token)
    }
  }
  // Not named `declare`: the loader that strips the types reads that word after `private` as a
  // modifier and refuses the module.
  private define(name: string, type: Type) {
    this.scopes[this.scopes.length - 1].set(name, type)
  }
  private typeOfName(name: string): Type {
    if (name === 'true' || name === 'false') return 'bool'
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const type = this.scopes[i].get(name)
      if (type !== undefined) return type
    }
    return this.types.values.get(name) ?? ''
  }
  functionText() {
    while (this.peek() === '@') this.attribute()
    this.eat('fn')
    const name = this.next(),
      params: string[] = []
    this.eat('(')
    while (this.peek() !== ')') {
      while (this.peek() === '@') this.attribute()
      const param = this.next(),
        type: string[] = []
      params.push(param)
      this.eat(':')
      // A type's own commas, `ptr<function,u32>`, are inside its angle brackets.
      for (let depth = 0; depth || (this.peek() !== ',' && this.peek() !== ')'); ) {
        const token = this.next()
        depth += DEPTH[token] ?? 0
        type.push(token)
      }
      this.define(param, typeOf(type, this.types.aliases))
      if (this.peek() === ',') this.next()
    }
    let returned = ''
    while (this.peek() !== '{') returned = this.next()
    this.integer = returned === 'u32' ? '>>>0' : returned === 'i32' ? '|0' : ''
    return `function ${name}(${params}){${this.block().slice(1)}`
  }
  block(): string {
    this.eat('{')
    this.scopes.push(new Map())
    let body = ''
    while (this.peek() !== '}') body += this.statement()
    this.next()
    this.scopes.pop()
    return `{${body}}`
  }
  statement(): string {
    const token = this.peek()
    if (token === '{') return this.block()
    if (token === 'return') {
      this.next()
      const value = this.peek() === ';' ? '' : this.expression().js
      this.eat(';')
      return `return ${value && this.integer ? `(${value})${this.integer}` : value};`
    }
    if (token === 'if') {
      this.next()
      let text = `if(${this.expression().js})${this.block()}`
      if (this.peek() === 'else') {
        this.next()
        text += `else ${this.peek() === 'if' ? this.statement() : this.block()}`
      }
      return text
    }
    if (token === 'switch') return this.switchText()
    if (token === 'while') return (this.next(), `while(${this.expression().js})${this.block()}`)
    // `loop {…}`: left by a `break` or a `return`.
    if (token === 'loop') return (this.next(), `while(true)${this.block()}`)
    if (token === 'for') {
      this.next()
      this.eat('(')
      // The loop's variable is the loop's own.
      this.scopes.push(new Map())
      const init = this.simple(';'),
        test = this.expression().js
      this.eat(';')
      const text = `for(${init};${test};${this.simple(')')})${this.block()}`
      this.scopes.pop()
      return text
    }
    return `${this.simple(';')};`
  }
  /** `switch v { case a, b: {…} default: {…} }` as a JavaScript `switch(true)` over `v` held once:
   *  each clause its selectors' compares — `default` where it stands, JavaScript taking it last as
   *  WGSL does —, its body ended by a `break`, WGSL having no fallthrough; a `break` inside leaves
   *  the switch in both. */
  switchText() {
    this.next()
    const value = `$s${this.at}`
    let text = `{const ${value}=${this.expression().js};switch(true){`
    this.eat('{')
    while (this.peek() !== '}') {
      if (this.peek() !== 'default') this.eat('case')
      // The selectors, a trailing comma allowed: `default` among them where it stands.
      for (let more = true; more; ) {
        const selector = this.peek() === 'default' ? (this.next(), '') : this.expression().js
        text += selector ? `case $b("==",${value},${selector}):` : 'default:'
        more = this.peek() === ',' && (this.next(), this.peek() !== ':' && this.peek() !== '{')
      }
      if (this.peek() === ':') this.next()
      text += `${this.block()}break;`
    }
    this.next()
    return `${text}}}`
  }
  /** A declaration, an assignment, an increment or a call, up to `end`, which it consumes. */
  simple(end: string) {
    let text: string
    if (['let', 'var', 'const'].includes(this.peek())) {
      this.next()
      const name = this.next(),
        type: string[] = []
      while (this.peek() !== '=' && this.peek() !== end) type.push(this.next())
      const declared = typeOf(type.slice(1), this.types.aliases)
      if (this.peek() === end) {
        text = `let ${name}=${zeroOf(type.slice(1))}`
        this.define(name, declared)
      } else {
        this.next()
        const value = this.expression()
        text = `let ${name}=$cp(${value.js})`
        this.define(name, declared || concrete(value.type))
      }
    } else {
      const target = this.expression(),
        op = this.peek()
      if (op === '=') text = (this.next(), assigned(target.js, `$cp(${this.expression().js})`))
      else if (op.length === 2 && op[1] === '=' && op[0] in BINARY) {
        this.next()
        text = assigned(target.js, this.binary(op[0], target, this.expression()).js)
      } else if (op === '++' || op === '--')
        text = (this.next(), assigned(target.js, `$b("${op[0]}",${target.js},1)`))
      else text = target.js
    }
    this.eat(end)
    return text
  }
  /** `op` on `left` and `right`: a division or a remainder of integers the integer one, `u` or `i`
   *  appended to the operator by the result's kind (an abstract integer's an `i32`'s). */
  binary(op: string, left: Expression, right: Expression): Expression {
    const type = binaryType(op, left.type, right.type)
    if (op === '&&' || op === '||') return { js: `(${left.js}${op}${right.js})`, type }
    const kind = op === '/' || op === '%' ? kindOf(type) : ''
    const integer = kind === 'u' ? 'u' : kind === 'i' || kind === 'AI' ? 'i' : ''
    return { js: `$b("${op}${integer}",${left.js},${right.js})`, type }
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
    if (token === '-') {
      const value = (this.next(), this.unary())
      return { js: `$b("-",0,${value.js})`, type: value.type }
    }
    if (token === '!') {
      const value = (this.next(), this.unary())
      return { js: `(!${value.js})`, type: value.type }
    }
    if (token === '*') {
      const value = (this.next(), this.unary())
      return { js: `$deref(${value.js})`, type: /^ptr<(.*)>$/.exec(value.type)?.[1] ?? '' }
    }
    // `~` flips a `u32`'s bits; `&` hands an atomic its pointer, through `$ref`.
    if (token === '~') {
      const value = (this.next(), this.unary())
      return { js: `$b("^",${value.js},0xffffffff)`, type: value.type }
    }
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
    return { js: `${token}(${args.map((arg) => arg.js)})`, type }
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
