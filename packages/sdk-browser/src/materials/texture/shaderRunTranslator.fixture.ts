// The WGSL tokens and their JavaScript (`shaderRun.fixture.ts`): every operator a call of `$b`,
// every swizzle one of `$sw`, a declaration's zero by `shaderRunStructs.fixture`; each expression's
// WGSL type followed (`shaderRunTypes.fixture.ts`), so a division or a remainder of integers is
// the integer one (`/u`, `/i`, `%u`, `%i`, an abstract integer's `/a`, `%a` at its exact value)
// wherever it stands. The functions, blocks and statements
// are read here, their expressions by `ExpressionTranslator` (`shaderRunExpressions.fixture.ts`).
import { assigned } from './shaderRunBuiltins.fixture.ts'
import { ExpressionTranslator } from './shaderRunExpressions.fixture.ts'
import { zeroOf } from './shaderRunStructs.fixture.ts'
import { BINARY, DEPTH, type Expression } from './shaderRunSyntax.fixture.ts'
import { concrete, type Type, typeOf } from './shaderRunTypes.fixture.ts'

/** The step of `x++` and `x--`, read as `x += 1` and `x -= 1` are: an abstract integer one. */
const ONE: Expression = { js: '1', type: 'AI' }

/** WGSL tokens to JavaScript text: every operator a call of `$b`, every swizzle one of `$sw`. */
export class Translator extends ExpressionTranslator {
  /** The scalar integer type the function being translated returns, if any: its value wrapped to
   *  it, as a `u32` below zero, run in doubles, is. */
  private integer = ''
  /** Skips an attribute, `@name` or `@name(…)`. */
  attribute() {
    this.next()
    this.next()
    if (this.peek() === '(') while (this.next() !== ')');
  }
  // Not named `declare`: the loader that strips the types reads that word after `private` as a
  // modifier and refuses the module.
  private define(name: string, type: Type) {
    this.scopes[this.scopes.length - 1].set(name, type)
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
      for (let depth = 0; depth || (this.peek() !== ',' && this.peek() !== ')');) {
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
    if (token === 'loop') return this.loopText()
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
  /** `loop {…}`, left by a `break` or a `return`; its `continuing {…}` run after each pass of the
   *  body, one a `continue` ends too — a JavaScript `for`'s update, as a call of its statements: it
   *  sees the names round the loop, not the body's own. */
  loopText() {
    this.next()
    this.eat('{')
    this.scopes.push(new Map())
    let body = '',
      continuing = ''
    while (this.peek() !== '}') {
      if (this.peek() === 'continuing') continuing = (this.next(), this.block().slice(1, -1))
      else body += this.statement()
    }
    this.next()
    this.scopes.pop()
    return continuing ? `for(;;(()=>{${continuing}})()){${body}}` : `while(true){${body}}`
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
      for (let more = true; more;) {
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
      // A `const` of an abstract value stays abstract, as a module's does; a `let` or a `var` is
      // its concrete type.
      const keeps = this.next() === 'const'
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
        this.define(name, declared || (keeps ? value.type : concrete(value.type)))
      }
    } else {
      const target = this.expression(),
        op = this.peek()
      if (op === '=') text = (this.next(), assigned(target.js, `$cp(${this.expression().js})`))
      else if (op.length === 2 && op[1] === '=' && op[0] in BINARY) {
        this.next()
        text = assigned(target.js, this.binary(op[0], target, this.expression()).js)
      } else if (op === '++' || op === '--')
        text = (this.next(), assigned(target.js, this.binary(op[0], target, ONE).js))
      else text = target.js
    }
    this.eat(end)
    return text
  }
}
