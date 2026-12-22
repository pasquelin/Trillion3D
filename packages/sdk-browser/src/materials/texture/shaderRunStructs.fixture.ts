// What `shaderRun` (`shaderRun.fixture.ts`) declares a variable with no value as: WGSL's zero of
// its type — an array's every element, a structure's every member, an alias's type —, built from
// the text's own declarations; and what a structure's constructor (`S(a,b)`) builds, by the same
// declaration. A zero the runner cannot know — an array's size no value gives, a type it has no zero
// of — throws by its name, never an empty list whose elements read `undefined`.
import { $cp } from './shaderRunBuiltins.fixture.ts'
import { MATRICES } from './shaderRunConstructors.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'

/** The zero of each scalar, vector and matrix type the runner knows, as JavaScript, by the type's
 *  name with its kind a suffix (`vec3<f32>` is `vec3f`, `mat4x4<f32>` is `mat4x4f`). */
const PLAIN = new Map<string, string>()
PLAIN.set('bool', 'false')
for (const t of ['f32', 'f16', 'i32', 'u32', 'atomic<u32>', 'atomic<i32>']) PLAIN.set(t, '0')
// A matrix of each shape the runner builds, its constructor of no argument the zero matrix.
for (const name of Object.keys(MATRICES)) PLAIN.set(name, `${name}()`)
for (const n of [2, 3, 4]) {
  for (const k of ['f', 'h', 'i', 'u']) PLAIN.set(`vec${n}${k}`, `[${Array(n).fill(0)}]`)
  PLAIN.set(`vec${n}<bool>`, `[${Array(n).fill(false)}]`)
}
const SUFFIX: Record<string, string> = { f32: 'f', f16: 'h', i32: 'i', u32: 'u' }
/** A type's tokens as `PLAIN` names it. */
const plainOf = (type: readonly string[]) =>
  type
    .join('')
    .replace(/^(vec[234]|mat[234]x[234])<(f32|f16|i32|u32)>$/, (_, head, of) => head + SUFFIX[of])
/** An integer literal of a size, its suffix (`4u`) dropped by `$1`. */
const INTEGER = /^(0x[\da-f]+|\d+)[iu]?$/i
/** How deep a token takes a type's angle brackets. */
const DEPTH: Record<string, number> = { '<': 1, '>': -1, '>>': -2 }
/** Each declaration of `source` `pattern` matches: its name, the first group, to its text, the second. */
const declaredIn = (source: string, pattern: RegExp) =>
  new Map([...source.matchAll(pattern)].map((m): [string, string] => [m[1], m[2]]))

/** `array<T,N>`'s parts, its tokens `type`: the element's tokens, the size's and the type's text;
 *  none for another type. Throws where the tokens run past the array's `>` — a value read as its
 *  type, `>=` one token — or where it has no size (`array<T>`, sized at run time: no zero). */
function arrayOf(type: readonly string[]) {
  if (type[0] !== 'array') return undefined
  const text = type.join('')
  let depth = 0,
    comma = -1,
    end = -1
  for (let i = 1; i < type.length && end < 0; i++) {
    depth += DEPTH[type[i]] ?? 0
    if (type[i] === ',' && depth === 1) comma = i
    if (depth <= 0) end = i
  }
  if (type[1] !== '<' || depth !== 0 || end !== type.length - 1)
    throw new Error(`${text}: no array type the runner reads`)
  if (comma < 0) throw new Error(`${text}: an array sized at run time has no zero`)
  return { element: type.slice(2, comma), size: type.slice(comma + 1, end), text }
}

/** WGSL's zero of a type declared with no value (`var c:array<vec3f,3>;`), its tokens `type`, as
 *  JavaScript: an array's, as many elements as its size — a literal, or a constant or an override
 *  the text or the scope gives, checked a count as it runs, a name neither gives a `ReferenceError`
 *  by that name — each its type's zero; `false`, `0`, a vector or a matrix of them; a structure's or
 *  an alias's — a capitalised name — from `$zero`. Throws for a type the runner has no zero of. */
export function zeroOf(type: readonly string[]): string {
  const array = arrayOf(type)
  if (array) {
    const size = array.size.map((t) => t.replace(INTEGER, '$1')).join('')
    const said = JSON.stringify(`${array.text}: its size ${array.size.join('')} is `)
    return `(($size)=>{if(!(Number.isInteger($size)&&$size>0))throw new Error(${said}+$size+", no count");return Array.from({length:$size},()=>${zeroOf(array.element)})})(${size})`
  }
  if (type.length === 1 && /^[A-Z]/.test(type[0])) return `$zero("${type[0]}")`
  const plain = PLAIN.get(plainOf(type))
  if (plain === undefined) throw new Error(`${type.join('')}: a type the runner has no zero of`)
  return plain
}

/** Each structure a WGSL text declares: their names, and a structure's members' names and types'
 *  tokens in order, their attributes (`@align(16)`) left out, its body read when first asked. */
export function structMembers(source: string) {
  const bodies = declaredIn(source, /struct (\w+)\s*\{([^}]*)\}/g)
  const read = new Map<string, { key: string; type: string[] }[]>()
  const membersOf = (body: string) => {
    const own: { key: string; type: string[] }[] = []
    const t = tokens(body)
    for (let i = 0; i < t.length; i++) {
      // An attribute, `@name` or `@name(…)`.
      while (t[i] === '@') {
        i += 2
        if (t[i] === '(') while (t[i++] !== ')');
      }
      const key = t[i],
        type: string[] = []
      // The type after the name's `:`, up to the comma outside its angle brackets.
      i += 2
      for (let depth = 0; i < t.length && (depth > 0 || t[i] !== ','); i++) {
        depth += DEPTH[t[i]] ?? 0
        type.push(t[i])
      }
      own.push({ key, type })
    }
    return own
  }
  return {
    names: [...bodies.keys()],
    of(name: string) {
      const body = bodies.get(name)
      if (body === undefined) return undefined
      if (!read.has(name)) read.set(name, membersOf(body))
      return read.get(name)!
    },
  }
}

/** `$zero` of a WGSL text: the zero of each structure it declares by name, every member its type's,
 *  and of each alias, its type's — a vector's components too, so `h.pos.x=…` writes into one; an
 *  array's elements, as many as its size, a literal or a constant or an override with a value the
 *  text declares. Throws by name for a name the text declares no structure nor alias of, a size no
 *  value of the text gives, a type the runner has no zero of. */
export function structZero(source: string) {
  const members = structMembers(source)
  const aliases = declaredIn(source, /\balias (\w+)\s*=\s*([^;]+);/g)
  const values = declaredIn(source, /^\s*(?:const|override)\s+(\w+)\s*(?::[^=;]+)?=([^;]+);/gm)
  /** The count the tokens `size` of the array `text` give: integers, and names of the text's values,
   *  by `+ - * / %` and brackets. */
  const countOf = (size: readonly string[], text: string, seen: readonly string[] = []): number => {
    const js = size.map((t) => {
      if (/^[A-Za-z_]/.test(t)) {
        const value = values.get(t)
        if (value === undefined || seen.includes(t))
          throw new Error(`${text}: its size names ${t}, which the text gives no value`)
        return `(${countOf(tokens(value), text, [...seen, t])})`
      }
      if (INTEGER.test(t)) return t.replace(INTEGER, '$1')
      if ('+-*/%()'.includes(t)) return t
      throw new Error(`${text}: its size holds ${t}, which the runner does not count`)
    })
    const count = Function(`return ${js.join('')}`)() as number
    if (!(Number.isInteger(count) && count > 0))
      throw new Error(`${text}: its size ${size.join('')} is ${count}, no count`)
    return count
  }
  /** What makes a zero of the tokens `type`, each call one of its own: the type is read once. */
  const makerOf = (type: readonly string[]): (() => unknown) => {
    const array = arrayOf(type)
    if (array) {
      const length = countOf(array.size, array.text),
        element = makerOf(array.element)
      return () => Array.from({ length }, element)
    }
    const own = type.length === 1 ? members.of(type[0]) : undefined
    if (own) {
      const made = own.map((member) => [member.key, makerOf(member.type)] as const)
      return () => {
        const zero: Record<string, unknown> = {}
        for (const [key, make] of made) zero[key] = make()
        return zero
      }
    }
    const alias = type.length === 1 ? aliases.get(type[0]) : undefined
    if (alias !== undefined) return makerOf(tokens(alias))
    const plain = plainOf(type)
    if (Object.hasOwn(MATRICES, plain)) return () => MATRICES[plain as keyof typeof MATRICES]()
    const text = PLAIN.get(plain)
    if (text === undefined)
      throw new Error(`${type.join('')}: no structure nor alias of the text, no type with a zero`)
    const plainZero = JSON.parse(text) as unknown
    return Array.isArray(plainZero) ? () => plainZero.slice() as unknown : () => plainZero
  }
  const makers = new Map<string, () => unknown>()
  return (name: string) => {
    let make = makers.get(name)
    if (!make) makers.set(name, (make = makerOf([name])))
    return make()
  }
}

/** Each structure's constructor of a WGSL text, by name: its arguments, copied, as its members in
 *  declaration order. */
export function structMakers(source: string) {
  const members = structMembers(source)
  return Object.fromEntries(
    members.names.map((name) => [
      name,
      (...values: unknown[]) =>
        Object.fromEntries(members.of(name)!.map(({ key }, i) => [key, $cp(values[i])])),
    ]),
  )
}
