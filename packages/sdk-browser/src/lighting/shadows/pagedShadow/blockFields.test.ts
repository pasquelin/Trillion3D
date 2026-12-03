// Every field the host writes into the shadow maps' uniform block and projection record is read by
// a composed shader: a field no shader reads is a word written for nothing each frame, and the
// block or the record carries only what some pass needs. Pads (a leading underscore) are the
// layout's own. A record's raw field is read by the decode (`pagedShadowUnpackProjection`) or straight
// from the record; what the decode makes of it is read where a shader takes it from a decoded
// record, past the decode itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ENGINE_SHADERS } from '../../../gpu/core/engineShaders.fixture.ts'
import { directShadowWgsl } from '../../direct/shadowWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from './projection/projectionDataWgsl.ts'
import { PAGED_SHADOW_UNIFORMS_WGSL } from './uniforms.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_BYTES, PAGED_SHADOW_UNIFORMS_BYTES } from './constants.ts'
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { functionsOf } from '../../../materials/texture/shaderRule.fixture.ts'

/** The shaders that read the maps: every engine shader and the direct shadow read as each pass
 *  composes it. */
const COMPOSED: Record<string, string> = {
  ...ENGINE_SHADERS,
  'direct read, blended': wgslModule(directShadowWgsl()),
  'direct read, opaque resolve': wgslModule(directShadowWgsl({ pass: 'mask', sun: 25, local: 26 })),
}

/** The body of struct `name` in `text`. */
function bodyOf(text: string, name: string) {
  const body = new RegExp(`struct ${name}\\{([^}]*)\\}`).exec(text)
  assert.ok(body, `struct ${name}`)
  return body[1]
}

/** The field names of struct `name` in `text`, pads left out. */
const fieldsOf = (text: string, name: string) =>
  [...bodyOf(text, name).matchAll(/(\w+):/g)].map((m) => m[1]).filter((f) => !f.startsWith('_'))

/** The fields of struct `name` in `text`, pads included: each its name and its type. */
const declaredOf = (text: string, name: string) =>
  [...bodyOf(text, name).matchAll(/(\w+):(\w+(?:<[^>]*>)?),/g)].map((m) => [m[1], m[2]] as const)

/** The bytes of the host-shareable struct `name` of `text`, laid out as WGSL lays it out
 *  (`fieldLayout`): every field the parse read, at its size. */
const bytesOf = (text: string, name: string) =>
  4 * fieldLayout(name, declaredOf(text, name) as Parameters<typeof fieldLayout>[1]).words

/** `text` without the function `name` (the decode, which reads every field), when it holds it. */
const without = (text: string, name: string) =>
  text.includes(`fn ${name}(`) ? text.replace(functionsOf(text, [name]), '') : text

/** The fields of `fields` that no text of `texts` reads as `<receiver>.field` (`receivers` the
 *  names a shader holds the block or a record under, `.field` alone when empty). */
function unread(fields: string[], texts: string[], receivers: string[]) {
  const prefix = receivers.length ? `(?:${receivers.join('|')})` : ''
  return fields.filter((field) => {
    const read = new RegExp(`${prefix}\\.${field}\\b`)
    return !texts.some((text) => read.test(text))
  })
}

const texts = () => Object.values(COMPOSED).map((t) => without(t, 'pagedShadowUnpackProjection'))
const UNIFORM_FIELDS = fieldsOf(wgslSource(PAGED_SHADOW_UNIFORMS_WGSL), 'PagedShadowUniforms'),
  RAW_FIELDS = fieldsOf(
    wgslSource(PAGED_SHADOW_PROJECTION_DATA_WGSL),
    'PagedShadowProjectionRecord',
  ),
  RECORD_FIELDS = fieldsOf(
    wgslSource(PAGED_SHADOW_PROJECTION_DATA_WGSL),
    'PagedShadowProjectionData',
  ).filter((f) => f !== 'handle')

test('every field of the uniform block and of the projection record is read by a shader', () => {
  assert.equal(
    Object.keys(COMPOSED).length,
    Object.keys(ENGINE_SHADERS).length + 2,
    'every engine shader is checked, and the two direct reads',
  )
  // The parse read every field: the fields it found fill the block and the record the host writes.
  assert.equal(
    bytesOf(wgslSource(PAGED_SHADOW_UNIFORMS_WGSL), 'PagedShadowUniforms'),
    PAGED_SHADOW_UNIFORMS_BYTES,
  )
  assert.equal(
    bytesOf(wgslSource(PAGED_SHADOW_PROJECTION_DATA_WGSL), 'PagedShadowProjectionRecord'),
    PAGED_SHADOW_PROJECTION_RECORD_BYTES,
  )
  assert.ok(
    RAW_FIELDS.every((field) => RECORD_FIELDS.includes(field)),
    'the decoded record holds every raw field',
  )
  assert.deepEqual(unread(UNIFORM_FIELDS, texts(), ['pagedShadow']), [])
  assert.deepEqual(unread(RAW_FIELDS, Object.values(COMPOSED), []), [])
  assert.deepEqual(unread(RECORD_FIELDS, texts(), []), [])
})

/** The passes' own parameter blocks and per-item records, as the composed shaders declare them. */
const PASS_STRUCTS = [
  'PagedShadowMarkingParams',
  'PagedShadowPmParams',
  'PagedShadowProjectionView',
  'PagedShadowProjectionLight',
  'PagedShadowCastParams',
  'PagedShadowInvalidationInstance',
  'PagedShadowRenderParams',
  'PagedShadowMapWalkParams',
]

test("every field of the passes' parameter blocks and per-item records is read by a shader", () => {
  const all = Object.values(COMPOSED)
  for (const name of PASS_STRUCTS) {
    const text = all.find((t) => t.includes(`struct ${name}{`))
    assert.ok(text, `a composed shader declares ${name}`)
    const fields = fieldsOf(text, name).filter((f) => f !== 'pad')
    assert.deepEqual(unread(fields, all, []), [], name)
  }
})

test('the guard names a field no shader reads, in the block and in the record', () => {
  assert.deepEqual(unread([...UNIFORM_FIELDS, 'unreadField'], texts(), ['pagedShadow']), [
    'unreadField',
  ])
  assert.deepEqual(unread([...RECORD_FIELDS, 'unreadField'], texts(), []), ['unreadField'])
  // A field the decode alone reads is unread: the decode is left out.
  const decoded =
    'fn pagedShadowUnpackProjection(raw:R)->R{var r:R;r.onlyHere=raw.onlyHere;return r;}'
  assert.deepEqual(unread(['onlyHere'], [without(decoded, 'pagedShadowUnpackProjection')], []), [
    'onlyHere',
  ])
})
