// The types of a program's names beyond a function's own that `shaderRun` (`shaderRun.fixture.ts`)
// reads from the text's own declarations — an alias's type, a module value's or binding's, a
// function's return, a structure's members —, the types an expression is followed by
// (`shaderRunTypes.fixture.ts`).
import { structMembers } from './shaderRunStructs.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'
import {
  callType,
  declaredType,
  literalType,
  NO_TYPES,
  TEMPLATED,
  typeOf,
  type ProgramTypes,
  type Type,
} from './shaderRunTypes.fixture.ts'

/** The type of a module declaration's value of one token, `token`: `true` or `false` a `bool`, a
 *  name the type of the value it names declared before (`values`, '' unknown), a number its
 *  literal's. */
function valueType(token: string, values: ReadonlyMap<string, Type>): Type {
  if (token === 'true' || token === 'false') return 'bool'
  if (/^[A-Za-z_]/.test(token)) return values.get(token) ?? ''
  return literalType(token)
}

/** The text of `source` outside every brace: its module-scope declarations. */
function moduleScope(source: string) {
  let depth = 0,
    out = ''
  for (const c of source) {
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (depth === 0) out += c
  }
  return out
}

/** The types of `text`'s names beyond a function's own (`ProgramTypes`), its comments left out. */
export function programTypes(text: string): ProgramTypes {
  const source = text.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const aliases = new Map<string, Type>()
  for (const [, name, type] of source.matchAll(/\balias (\w+)\s*=\s*([^;]+);/g))
    aliases.set(name, typeOf(tokens(type), aliases))
  const values = new Map<string, Type>()
  const declared = /\b(var(?:<[^>]*>)?|const|override)\s+(\w+)\s*(?::([^=;]+))?(?:=([^;]+))?;/g
  for (const [, kind, name, type, value] of moduleScope(source).matchAll(declared)) {
    const head = value ? tokens(value) : []
    // A constructor's name, its long form (`vec2<f32>(…)`) read as its short one.
    const call = TEMPLATED.test(head[0] ?? '') && head[1] === '<' ? head.indexOf('>') + 1 : 1
    const inferred = type
      ? typeOf(tokens(type), aliases)
      : head.length === 1
        ? valueType(head[0], values)
        : head[call] === '('
          ? callType(call > 1 ? typeOf(head.slice(0, call), aliases) : head[0], [], NO_TYPES)
          : ''
    values.set(name, declaredType(kind, inferred))
  }
  const returns = new Map<string, Type>()
  const header = /\bfn (\w+)\s*\([^{]*\)\s*(?:->\s*(?:@\w+(?:\([^)]*\))?\s*)*([^{]+?))?\s*\{/g
  for (const [, name, type] of source.matchAll(header))
    returns.set(name, type ? typeOf(tokens(type), aliases) : '')
  const structs = structMembers(source)
  const read = new Map<string, Map<string, Type>>()
  return {
    aliases,
    values,
    returns,
    members(name) {
      if (read.has(name)) return read.get(name)
      const own = structs.of(name)
      const members = own && new Map(own.map(({ key, type }) => [key, typeOf(type, aliases)]))
      if (members) read.set(name, members)
      return members
    },
  }
}
