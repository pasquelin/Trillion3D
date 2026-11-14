// A graph that calls material functions compiles to one program, the functions' nodes written in
// place of each call (`compileOnce.ts`, `flatten.ts`), its inputs cast as Unreal's FunctionInput.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { FunctionInputType } from '../../../../sdk-core/src/world/material/graph/functions.ts'
import type { Pin } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph } from './compile.ts'
import { constant, type Graph } from './graphBody.fixture.ts'

const compiled = (g: Graph) =>
  compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
const emissiveBody = (g: Graph) => compiled(g).outputs[0].body

/** A function named after `type` that doubles its input `v` of `type`. */
function doubler(type: FunctionInputType = 'f3', value?: number[]) {
  const fn = material.function(`Double ${type}`)
  fn.output(
    'out',
    fn.multiply(fn.functionInput('v', { type, value, usePreviewValueAsDefault: true }), 2),
  )
  return fn
}

/** A surface whose emission is `doubler(type)` called with `wire` made in it. */
function calling(wire: ((g: Graph) => Pin) | undefined, type: FunctionInputType = 'f3') {
  const g = material.graph('surface')
  const fn = doubler(type, [1, 2, 3])
  g.output('emissive', g.call(fn, wire ? { v: wire(g) } : {}).out)
  return g
}

/** The error a compile of `g` throws. */
function refusal(g: Graph) {
  try {
    compiled(g)
  } catch (error) {
    return error as Error & { details: Record<string, unknown> }
  }
  assert.fail('compiled')
}

test('a call compiles to the program of its function’s nodes written in place', () => {
  const flat = material.graph('surface')
  flat.output('emissive', flat.multiply(flat.worldPosition(), 2))
  assert.equal(emissiveBody(calling((g) => g.worldPosition())), emissiveBody(flat))
  assert.deepEqual(constant(emissiveBody(calling((g) => g.constant(0.5, 0.25, 0)))), [1, 0.5, 0])
  assert.deepEqual(constant(emissiveBody(calling(undefined))), [2, 4, 6], 'its preview value')
})

test('a function input casts what a call wires to its type: a scalar repeated, a wider vector cut, a narrower one refused', () => {
  assert.match(emissiveBody(calling((g) => g.scalarParameter('s', 1))), /vec3f\(g\.v\[0\]\.x\)/)
  assert.match(
    emissiveBody(calling((g) => g.channel(g.vectorParameter('c'), 'rgba'))),
    /g\.v\[0\]\.xyz/,
  )
  const narrow = refusal(calling((g) => g.texCoord(0)))
  assert.match(narrow.message, /cannot cast from smaller type float2 to larger float3/)
  assert.equal(narrow.details.node, 1, 'the call is named')
  assert.deepEqual(constant(emissiveBody(calling((g) => g.constant(3), 'f1'))), [6, 6, 6])
})

test('an input a call does not wire and that takes no default is refused once reached, naming the call', () => {
  const fn = material.function('Two')
  const half = fn.constant(0.5)
  fn.output('x', fn.multiply(fn.functionInput('a', { type: 'f1' }), half))
  fn.output(
    'y',
    fn.functionInput('b', { type: 'f1', value: [0.25], usePreviewValueAsDefault: true }),
  )
  const unreached = material.graph('surface')
  unreached.output('emissive', unreached.call(fn).y)
  assert.deepEqual(constant(emissiveBody(unreached)), [0.25, 0.25, 0.25])
  const reached = material.graph('surface')
  const lit = reached.constant(1)
  reached.output('emissive', reached.multiply(lit, reached.call(fn).x))
  const missing = refusal(reached)
  assert.match(missing.message, /Missing function input 'a'/)
  assert.equal(missing.details.node, 1)
})

test('a function input of a type that does not exist is refused', () => {
  const fn = material.function('Odd')
  fn.output('out', fn.functionInput('v', { type: 'f1' }))
  const g = material.graph('surface')
  g.output('emissive', g.call(fn, { v: g.constant(1) }).out)
  const data = g.toJSON()
  const odd = structuredClone(data.functions!.Odd.nodes[0]) as { props: Record<string, unknown> }
  odd.props.type = 'f5'
  const saved = { ...data, functions: { Odd: { ...data.functions!.Odd, nodes: [odd as never] } } }
  assert.match(refusal(MaterialGraph.fromJSON(saved)).message, /a function input has no type 'f5'/)
})

test('a texture input reads the texture object a call wires, and refuses a number', () => {
  const fn = material.function('Sampled')
  const t = fn.functionInput('t', { type: 'texture' })
  fn.output('rgb', fn.channel(fn.textureSample(undefined, { texture: t }), 'rgb'))
  const map = new Texture()
  const g = material.graph('surface')
  g.output('emissive', g.call(fn, { t: g.textureObject(map) }).rgb)
  const program = compiled(g)
  assert.ok(program.uses.textures)
  assert.deepEqual(program.slots.current(g), [map])
  const wrong = material.graph('surface')
  wrong.output('emissive', wrong.call(fn, { t: wrong.constant(1) }).rgb)
  assert.match(refusal(wrong).message, /function input 't' takes a texture/)
  const unwired = material.graph('surface')
  unwired.output('emissive', unwired.call(fn).rgb)
  assert.match(refusal(unwired).message, /Missing function input 't'/)
})

test('a texture after a call is the one the graph wears, whatever the flattened graph numbers it', () => {
  const map = new Texture()
  const g = material.graph('surface')
  const doubled = g.call(doubler('f3', [1, 2, 3])).out
  g.output('baseColor', g.multiply(g.channel(g.textureSample(map), 'rgb'), doubled))
  assert.deepEqual(compiled(g).slots.current(g as unknown as MaterialGraph), [map])
})
