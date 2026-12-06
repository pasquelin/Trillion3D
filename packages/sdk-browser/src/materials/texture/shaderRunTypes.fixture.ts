// The WGSL types `shaderRun` (`shaderRun.fixture.ts`) follows through an expression, from the text's
// own declarations — a function's parameters and returns, a local's type or its value's, a module's
// values and bindings, a structure's members, an alias's type, a literal's suffix —: by them a
// division or a remainder of integers truncates as WGSL's does wherever it stands
// (`shaderRunTranslator.fixture.ts`), where the runner, all doubles, knew an integer only at a
// function's return, an index or a constructor.
import { structMembers } from './shaderRunStructs.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'

/**
 * A type as the runner follows it: `u32`, `i32`, `f32`, `f16`, `bool`; a vector by its size and its
 * component's letter (`vec2u`, `vec3f`, `vec4h`, `vec2b`); a matrix (`mat4x4f`); `array<T,N>` or
 * `array<T>`; `ptr<T>` (an atomic is its value's type); a structure's or a texture's text; `AI` and
 * `AF`, an abstract integer and an abstract float (a literal with no suffix); '' unknown.
 */
export type Type = string

/** The types of a program's names beyond a function's own: an alias's, a module value's or binding's,
 *  a function's return, a structure's members by name (none for a name that is no structure). */
export interface ProgramTypes {
  readonly aliases: ReadonlyMap<string, Type>
  readonly values: ReadonlyMap<string, Type>
  readonly returns: ReadonlyMap<string, Type>
  members(name: string): ReadonlyMap<string, Type> | undefined
}

export const NO_TYPES: ProgramTypes = {
  aliases: new Map(),
  values: new Map(),
  returns: new Map(),
  members: () => undefined,
}

const LETTER: Record<string, string> = { f32: 'f', f16: 'h', i32: 'i', u32: 'u', bool: 'b' }
const SCALAR_OF: Record<string, Type> = { f: 'f32', h: 'f16', i: 'i32', u: 'u32', b: 'bool' }
const DEPTH: Record<string, number> = { '<': 1, '>': -1 }
/** A vector's or a matrix's name with no component letter: its long form's head (`vec2<f32>`). */
export const TEMPLATED = /^(?:vec[234]|mat[234]x[234])$/

/** The arguments of a type's template list, its tokens `type` (`array<vec2<f32>,4>`): each one's
 *  tokens; none where it has no list. */
function templateOf(type: readonly string[]) {
  if (type[1] !== '<') return undefined
  const args: string[][] = [[]]
  for (let i = 2, depth = 1; i < type.length; i++) {
    depth += DEPTH[type[i]] ?? 0
    if (depth === 0) break
    if (depth === 1 && type[i] === ',') args.push([])
    else args[args.length - 1].push(type[i])
  }
  return args
}

/** The type its tokens `type` name, an alias read as its type (`aliases`). */
export function typeOf(type: readonly string[], aliases: ReadonlyMap<string, Type>): Type {
  const [head = ''] = type
  const args = templateOf(type)
  // A vector or a matrix in its long form is its short one, its component an alias's type too.
  if (TEMPLATED.test(head)) {
    const component = args ? (LETTER[typeOf(args[0], aliases)] ?? '') : ''
    if (head[0] === 'v') return args ? head + component : ''
    return head + (component || 'f')
  }
  if (head === 'array' && args)
    return `array<${typeOf(args[0], aliases)}${args[1] ? `,${args[1].join('')}` : ''}>`
  if (head === 'ptr' && args) return `ptr<${typeOf(args[1] ?? [], aliases)}>`
  if (head === 'atomic' && args) return typeOf(args[0], aliases)
  if (type.length === 1 && aliases.has(head)) return aliases.get(head)!
  return type.join('')
}

/** A type's kind of component: `u`, `i`, `f` (a half too), `b`, `AI` or `AF`; '' for another. */
export function kindOf(type: Type) {
  if (type === 'AI' || type === 'AF') return type
  const letter = LETTER[type] ?? /^(?:vec[234]|mat[234]x[234])([fhiub])$/.exec(type)?.[1] ?? ''
  return letter === 'h' ? 'f' : letter
}

/** A declared value's type of an abstract one: an integer `i32`, a float `f32`. */
export const concrete = (type: Type) => (type === 'AI' ? 'i32' : type === 'AF' ? 'f32' : type)
/** The type a declaration of `keyword` gives its value of type `type`, in a module or a function:
 *  a `const` keeps an abstract one, a `var`, a `let` or an `override` takes its concrete one. */
export const declaredType = (keyword: string, type: Type) =>
  keyword === 'const' ? type : concrete(type)

/** A literal's type: `u` or `i` by its suffix, `f32` by `f`, otherwise abstract — a float where
 *  it has a point or an exponent. */
export function literalType(token: string): Type {
  if (/[ui]$/i.test(token)) return /u$/i.test(token) ? 'u32' : 'i32'
  if (/^0x/i.test(token)) return 'AI'
  if (/f$/i.test(token)) return 'f32'
  return /[.e]/i.test(token) ? 'AF' : 'AI'
}

/** The type of a product with a matrix (`matCxR`, C columns of R rows): a matrix times a vector a
 *  vector of its rows, a vector times it one of its columns, a matrix times a matrix the left one's
 *  rows by the right one's columns, a scalar times it the matrix. A long form, `mat2x3<f32>`, never
 *  reaches it: `typeOf` reads every type written as its short one. */
function matrixProductType(a: Type, b: Type): Type {
  const [ma, mb] = [a, b].map((t) => /^mat([234])x([234])([fh])$/.exec(t))
  if (ma && mb) return `mat${mb[1]}x${ma[2]}${ma[3]}`
  if (ma) return /^vec/.test(b) ? `vec${ma[2]}${ma[3]}` : a
  if (mb) return /^vec/.test(a) ? `vec${mb[1]}${mb[3]}` : b
  return ''
}

/** The type of a binary operator's result on `a` and `b`: a comparison's booleans; a shift's its
 *  left side's; otherwise the concrete kind of either side, which the other has or takes as an
 *  abstract value, of a vector's shape where either is one — unknown where neither side tells. */
export function binaryType(op: string, a: Type, b: Type): Type {
  const size = /^vec([234])/.exec(a)?.[1] ?? /^vec([234])/.exec(b)?.[1]
  if (['<', '>', '<=', '>=', '==', '!=', '&&', '||'].includes(op))
    return size ? `vec${size}b` : 'bool'
  if (op === '<<' || op === '>>') return a
  if (/^mat/.test(a) || /^mat/.test(b)) return matrixProductType(a, b)
  const kinds = [kindOf(a), kindOf(b)]
  const kind =
    kinds.find((k) => k && k !== 'AI' && k !== 'AF') ??
    (kinds.includes('') ? '' : kinds.includes('AF') ? 'AF' : 'AI')
  if (!kind || kind === 'AI' || kind === 'AF') return size ? '' : kind
  return size ? `vec${size}${kind}` : SCALAR_OF[kind]
}

/** Whether a type's components are of a concrete kind: a number's, not an abstract one nor a bool. */
const concreteNumber = (type: Type) => ['u', 'i', 'f'].includes(kindOf(type))

/** What indexing a value of `type` gives: an array's element, a vector's component, a matrix's
 *  column, a pointer's array's element. */
export function elementOf(type: Type): Type {
  const array = /^(?:ptr<)?array<(.*?)(?:,[^,<>]*)?>>?$/.exec(type)?.[1]
  if (array !== undefined) return array
  const vector = /^vec[234]([fhiub])$/.exec(type)?.[1]
  if (vector) return SCALAR_OF[vector]
  const matrix = /^mat[234]x([234])([fh])$/.exec(type)
  return matrix ? `vec${matrix[1]}${matrix[2]}` : ''
}

/** The type of `type`'s member `name`: a structure's member's, or a vector's swizzle. */
export function memberOf(type: Type, name: string, types: ProgramTypes): Type {
  const pointee = /^ptr<(.*)>$/.exec(type)?.[1]
  if (pointee !== undefined) return memberOf(pointee, name, types)
  const own = types.members(type)
  if (own) return own.get(name) ?? ''
  const letter = /^vec[234]([fhiub])$/.exec(type)?.[1]
  if (!letter) return ''
  return name.length === 1 ? SCALAR_OF[letter] : `vec${name.length}${letter}`
}

/** The built-ins whose result is of their arguments' type, all of one type (the first concrete one
 *  tells, an abstract one taking it). */
const AS_ARGUMENTS = new Set(
  `abs min max clamp sign floor ceil round trunc fract sqrt inverseSqrt exp exp2 log log2 pow sin cos
tan asin acos atan atan2 sinh cosh tanh mix smoothstep step saturate normalize reflect refract
faceForward fma degrees radians countOneBits countLeadingZeros countTrailingZeros reverseBits
firstLeadingBit firstTrailingBit dpdx dpdy fwidth dpdxFine dpdyFine dpdxCoarse dpdyCoarse
fwidthFine fwidthCoarse quantizeToF16`.split(/\s+/),
)
/** The built-ins whose result is of their first argument's type, the others another's (a lane, an
 *  offset). */
const AS_FIRST = new Set(
  `subgroupAdd subgroupExclusiveAdd subgroupInclusiveAdd subgroupMul subgroupExclusiveMul
subgroupInclusiveMul subgroupAnd subgroupOr subgroupXor subgroupMin subgroupMax subgroupBroadcast
subgroupBroadcastFirst subgroupShuffle subgroupShuffleXor subgroupShuffleUp subgroupShuffleDown
quadBroadcast quadSwapX quadSwapY quadSwapDiagonal extractBits insertBits`.split(/\s+/),
)
/** The texture reads, of their texture's texel; the atomics that answer a value, of their pointee. */
const TEXEL_READS = new Set(
  `textureLoad textureGather textureGatherCompare textureSample textureSampleLevel textureSampleBias
textureSampleGrad textureSampleCompare textureSampleCompareLevel textureSampleBaseClampToEdge`.split(
    /\s+/,
  ),
)
const POINTEE_READS = new Set(
  `atomicLoad atomicAdd atomicSub atomicMax atomicMin atomicAnd atomicOr atomicXor atomicExchange
workgroupUniformLoad`.split(/\s+/),
)
/** The built-ins of a fixed result, by name. */
const FIXED: Record<string, Type> = {
  arrayLength: 'u32',
  textureNumLevels: 'u32',
  textureNumLayers: 'u32',
  textureNumSamples: 'u32',
  pack2x16float: 'u32',
  pack2x16snorm: 'u32',
  pack2x16unorm: 'u32',
  pack4x8snorm: 'u32',
  pack4x8unorm: 'u32',
  unpack2x16float: 'vec2f',
  unpack2x16snorm: 'vec2f',
  unpack2x16unorm: 'vec2f',
  unpack4x8snorm: 'vec4f',
  unpack4x8unorm: 'vec4f',
  subgroupBallot: 'vec4u',
  length: 'f32',
  distance: 'f32',
  determinant: 'f32',
  all: 'bool',
  any: 'bool',
  subgroupAll: 'bool',
  subgroupAny: 'bool',
  subgroupElect: 'bool',
}

/** A texture's size, by its dimension: a 1D texture's a `u32`, a 3D one's a `vec3u`, any other's
 *  a `vec2u`. */
function dimensionsOf(type: Type) {
  if (/^texture(?:_storage)?_1d/.test(type)) return 'u32'
  return /^texture(?:_storage)?_3d/.test(type) ? 'vec3u' : 'vec2u'
}

/** The value a texture of `type` reads: `vec4` of its sampled type's or its storage format's kind,
 *  a depth texture's `f32` — but where it is `gathered`, four texels, a `vec4f`. */
function texelOf(type: Type, gathered: boolean) {
  if (/^texture_depth/.test(type)) return gathered ? 'vec4f' : 'f32'
  const kind =
    /<(u32|i32|f32)/.exec(type)?.[1] ?? /^texture_storage_\w+<\w*?(uint|sint)/.exec(type)?.[1]
  return kind === 'u32' || kind === 'uint'
    ? 'vec4u'
    : kind === 'i32' || kind === 'sint'
      ? 'vec4i'
      : 'vec4f'
}

/** The type of the call of `name` on arguments of `args`' types: a constructor's or a cast's, a
 *  built-in's, a structure's, a function's return. */
export function callType(name: string, args: readonly Type[], types: ProgramTypes): Type {
  if (name in LETTER) return name
  // A function the program declares is of its declared type, as a module's declaration shadows a
  // built-in's name: a name like a built-in's (`quadMeasuredLuma`) is read by no built-in's rule.
  const declared = types.returns.get(name)
  if (declared !== undefined) return declared
  const vector = /^vec([234])([fhiub]?)$/.exec(name)
  if (vector) {
    const kind = kindOf(args[0] ?? '')
    return `vec${vector[1]}${vector[2] || (kind === 'AI' ? 'i' : kind === 'AF' ? 'f' : kind)}`
  }
  if (/^mat[234]x[234][fh]$/.test(name)) return name
  if (name.startsWith('bitcast_')) return name.slice(8)
  // An array's elements, and a select's two values, are of the concrete type among them, an
  // abstract one taking it.
  if (name === 'array') {
    const element = args.find(concreteNumber) ?? args[0]
    return element ? `array<${concrete(element)},${args.length}>` : ''
  }
  if (name === 'select') return args.slice(0, 2).find(concreteNumber) ?? args[0] ?? ''
  if (types.members(name)) return name
  if (name === 'dot') return SCALAR_OF[kindOf(args[0] ?? '')] ?? ''
  // A read's texture is its first one: a gather of a colour texture takes the component it asks
  // before it.
  if (TEXEL_READS.has(name))
    return texelOf(
      args.find((arg) => arg.startsWith('texture')) ?? '',
      name.startsWith('textureGather'),
    )
  if (name === 'textureDimensions') return dimensionsOf(args[0] ?? '')
  if (name === 'cross') return args.find(concreteNumber) ?? ''
  if (name === 'transpose')
    return (args[0] ?? '').replace(/^mat([234])x([234])(?=[fh]$)/, 'mat$2x$1')
  if (POINTEE_READS.has(name)) return /^ptr<(.*)>$/.exec(args[0] ?? '')?.[1] ?? ''
  if (AS_FIRST.has(name)) return args[0] ?? ''
  if (AS_ARGUMENTS.has(name)) return args.find(concreteNumber) ?? args.find(Boolean) ?? ''
  return FIXED[name] ?? ''
}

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
