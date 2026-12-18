/**
 * The names a WGSL text uses that it declares nowhere: what a device refuses to compile as an
 * unresolved value or an unresolved call. A small reader of the text, not a compiler: it takes
 * every declaration of the module (functions, structures, aliases, constants, variables and
 * parameters) as in scope everywhere, and WGSL's own words as always in scope, so it misses a
 * name used outside its function but never flags a name the text does declare. It checks names
 * only: a member a structure lacks, a wrong type or a name declared twice passes it. Beside it,
 * `unbalanced` finds a brace or a parenthesis that pairs with none.
 */

import assert from 'node:assert/strict'
import { withoutComments } from '../../../../math/src/wgsl/comments.fixture.ts'
import { templateOpeners } from '../../materials/texture/shaderRunTokens.fixture.ts'

/** The words WGSL's grammar takes as keywords: no member, variable nor parameter may spell one. */
const WGSL_KEYWORDS = new Set(
  (
    'alias break case const const_assert continue continuing default diagnostic discard else ' +
    'enable false fn for if let loop override requires return struct switch true var while'
  ).split(' '),
)

/** WGSL's own words: its keywords (`WGSL_KEYWORDS`), the phony assignment's `_`, types, address
 *  spaces, access modes, texel formats, built-in functions. The only names a shader uses without
 *  declaring them. */
const WGSL_OWN = new Set([
  ...WGSL_KEYWORDS,
  ...(
    '_ array atomic bitcast bool f16 f32 function i32 mat2x2f mat2x3f mat2x4f mat3x2f mat3x3f mat3x4f mat4x4f ' +
    'private ptr read read_write sampler sampler_comparison storage ' +
    'u32 uniform vec2 vec3 vec4 vec2f vec3f vec4f vec2h vec3h vec4h vec2i vec3i vec4i vec2u vec3u ' +
    'vec4u workgroup write ' +
    'texture_2d texture_2d_array texture_3d texture_cube texture_cube_array texture_depth_2d texture_depth_2d_array ' +
    'texture_storage_2d texture_storage_2d_array texture_storage_3d texture_multisampled_2d texture_depth_multisampled_2d ' +
    'r32float r32uint r8uint r8unorm rg32float rg32uint rg8uint rg8unorm rg11b10ufloat rgb10a2unorm rgba8uint rgba8unorm rg16float rgba16float rgba32float rgba32uint ' +
    'abs acos all any arrayLength asin atan atan2 atomicAdd atomicAnd atomicCompareExchangeWeak atomicExchange atomicLoad ' +
    'atomicMax atomicMin atomicOr atomicStore atomicStoreMax atomicStoreMin atomicSub atomicXor ceil clamp cos countLeadingZeros countOneBits cross ' +
    'degrees determinant distance dot dpdx dpdxFine dpdy dpdyFine exp exp2 extractBits faceForward firstLeadingBit firstTrailingBit ' +
    'floor fma fract fwidth insertBits inverseSqrt ldexp length log log2 max min mix normalize ' +
    'pack2x16float pack2x16snorm pack2x16unorm pack4x8snorm pack4x8unorm pow quantizeToF16 reflect refract reverseBits round saturate select ' +
    'sign sin smoothstep sqrt step storageBarrier subgroupAdd subgroupAll subgroupAny subgroupBallot subgroupBroadcastFirst ' +
    'subgroupElect subgroupExclusiveAdd subgroupMax subgroupMin subgroupShuffle subgroupShuffleXor tan tanh textureDimensions textureGather textureGatherCompare ' +
    'textureLoad textureNumLayers textureNumLevels textureSample textureSampleBias textureSampleCompare ' +
    'textureSampleCompareLevel textureSampleGrad textureSampleLevel textureStore transpose ' +
    'trunc unpack2x16float unpack2x16snorm unpack2x16unorm unpack4x8snorm unpack4x8unorm workgroupBarrier workgroupUniformLoad'
  ).split(/\s+/),
])

/** Every name the module declares: its functions, structures, aliases, constants and variables,
 *  module-scope or local, and, once member names and case colons are gone, every name a type
 *  follows — a parameter or a typed declaration. */
function declaredNames(code: string) {
  const declares = /\b(?:fn|struct|alias|const|let|var(?:\s*<[^>]*>)?|override)\s+(\w+)|(\w+)\s*:/g
  return new Set([...code.matchAll(declares)].map((m) => m[1] ?? m[2]))
}

/** `source` without its comments, its directives (`enable`, `requires`, `diagnostic`) and the
 *  arguments of its built-in, interpolation and diagnostic attributes, which are no names. */
const codeOf = (source: string) =>
  withoutComments(source)
    .replace(/\b(?:enable|requires)\s[^;]*;|^diagnostic\s*\([^()]*\);/gm, '')
    .replace(/@(?:builtin|interpolate|diagnostic)\s*\([^()]*\)/g, '')

/** The names `source` uses and declares nowhere, sorted: comments, directives, attributes and
 *  structure member names left out (their types kept, and an attribute's argument unless it is a
 *  built-in's, an interpolation's or a diagnostic's word), a case selector never taken for a
 *  declaration, a member after a dot never taken for a name. */
export function unresolvedNames(source: string) {
  const code = codeOf(source)
    .replace(/@\w+/g, '')
    .replace(/(\bstruct\s+\w+\s*\{)([^}]*)\}/g, (_, head: string, body: string) => {
      return `${head}${body.replace(/\w+\s*:/g, ':')}}`
    })
    .replace(/\b(case\b[^:{]*|default\s*):/g, '$1')
  const declared = declaredNames(code)
  const used = new Set([...code.matchAll(/(?<![\w.])([A-Za-z_]\w*)/g)].map((m) => m[1]))
  return [...used].filter((name) => !declared.has(name) && !WGSL_OWN.has(name)).sort()
}

/** The names `source` declares at module scope, in its order, each as often as it is declared:
 *  functions, structures, aliases, constants, overrides and variables, outside every brace and
 *  comment. A name met twice is a module a device refuses, whatever the two texts. */
export function topLevelNames(source: string) {
  const code = withoutComments(source)
  let depth = 0
  let outside = ''
  for (const c of code) {
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (depth === 0) outside += c
  }
  const declares = /\b(?:fn|struct|alias|const|override|var(?:\s*<[^>]*>)?)\s+(\w+)/g
  return [...outside.matchAll(declares)].map((m) => m[1])
}

/** The words WGSL reserves for later use, which no name may be: a device refuses a module that
 *  names one. */
const WGSL_RESERVED = new Set(
  (
    'abstract active alignas alignof as asm asm_fragment async attribute auto await become cast ' +
    'catch class co_await co_return co_yield coherent column_major common compile ' +
    'compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype ' +
    'delete demote demote_to_helper do dynamic_cast enum explicit export extends extern ' +
    'external fallthrough filter final finally friend from fxgroup get goto groupshared highp ' +
    'impl implements import inline instanceof interface layout lowp macro macro_rules match ' +
    'mediump meta mod module move mut mutable namespace new nil noexcept noinline ' +
    'nointerpolation non_coherent noncoherent noperspective null nullptr of operator package ' +
    'packoffset partition pass patch pixelfragment precise precision premerge priv protected ' +
    'pub public readonly ref regardless register reinterpret_cast require resource restrict ' +
    'self set shared sizeof smooth snorm static static_assert static_cast std subroutine super ' +
    'target template this thread_local throw trait try type typedef typeid typename typeof ' +
    'union unless unorm unsafe unsized use using varying virtual volatile wgsl where with ' +
    'writeonly yield'
  ).split(/\s+/),
)

/** The reserved words (`WGSL_RESERVED`) `source` takes as names, sorted: a device refuses the
 *  module (`'from' is a reserved keyword`). Comments, directives and the arguments of built-in,
 *  interpolation and diagnostic attributes are no names; a member after a dot is one. */
export function reservedNames(source: string) {
  const code = codeOf(source)
  const names = new Set([...code.matchAll(/(?<!\w)([A-Za-z_]\w*)/g)].map((m) => m[1]))
  // A keyword is no name either: a structure member or a binding that spells one is refused
  // (`expected '}' for struct declaration` for a member named `diagnostic`).
  const named = [...code.matchAll(/(?<![\w.])([A-Za-z_]\w*)\s*:(?!:)/g)].map((m) => m[1])
  const found = [...names].filter((name) => WGSL_RESERVED.has(name))
  // `default:` opens a switch's default case, the one keyword a colon follows in code.
  for (const name of new Set(named))
    if (WGSL_KEYWORDS.has(name) && name !== 'default') found.push(name)
  return found.sort()
}

/** Where `source`'s braces or parentheses fail to pair, comments aside: the first closing one
 *  with nothing open (`'}' at 1203`), or what is left open at the end (`'(' open`); '' when
 *  they pair. A device refuses a module whose depth goes below 0 or ends above it. */
export function unbalanced(source: string) {
  const code = withoutComments(source)
  const depth: Record<string, number> = { '{': 0, '(': 0 }
  const opens: Record<string, string> = { '}': '{', ')': '(' }
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (c in depth) depth[c]++
    else if (c in opens && --depth[opens[c]] < 0) return `'${c}' at ${i}`
  }
  return Object.keys(depth)
    .filter((open) => depth[open])
    .map((open) => `'${open}' open`)
    .join(', ')
}

/** The names WGSL gives a template list: a type's, `var`'s, `bitcast`'s. */
const TEMPLATED =
  /^(?:array|atomic|binding_array|bitcast|ptr|var|vec[234]|mat[234]x[234]|texture_\w+)$/

/** The names after which `source` holds a `<` … `>` a device reads as a template list where a
 *  comparison is meant (`select(a>0.0,b<0.0,c>0.5)`: `b<0.0,c>`), `b` here; none when it holds
 *  none. WGSL's discovery of template lists (`templateOpeners`) closes a `<` after any name at the
 *  first `>` at its depth of brackets, and the device refuses the module: parentheses about the
 *  comparison (`(b<0.0)`) give the candidate up. */
export const strayTemplates = (source: string) =>
  templateOpeners(source).filter((name) => !TEMPLATED.test(name))

/** Asserts the three checks of a WGSL text: every name it uses declared, none reserved, the
 *  braces paired. `where` heads every failure. */
export function valid(source: string, where?: string) {
  assert.deepEqual(unresolvedNames(source), [], where)
  assert.deepEqual(reservedNames(source), [], where)
  assert.equal(unbalanced(source), '', where)
}

/** Asserts that `source` is a program a device takes as far as its names go: every name declared,
 *  none reserved, the braces paired, no top-level name twice and, where `entry` is given, that
 *  entry declared. `where` heads every failure. */
export function assertProgramAssembles(source: string, entry?: string, where = 'the program') {
  valid(source, where)
  assert.deepEqual(strayTemplates(source), [], where)
  const names = topLevelNames(source)
  const seen = new Set<string>()
  assert.deepEqual(
    names.filter((name) => seen.size === seen.add(name).size),
    [],
    where,
  )
  if (entry !== undefined) assert.ok(names.includes(entry), entry)
}
