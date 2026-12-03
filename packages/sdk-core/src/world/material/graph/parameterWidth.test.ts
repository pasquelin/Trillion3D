// A vector parameter is as wide as the numbers it is given: its wire is a float2, a float3 or a
// float4; a mask past its numbers is refused at the call that makes it, and a value of another
// count is refused by name; a saved graph keeps the wires and the values it was saved with.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../contracts/cache.ts'
import { Texture } from '../../texture/texture.ts'
import { material } from '../index.ts'
import { MaterialGraph } from './api.ts'
import type { GraphData, Pin } from './graph.ts'
import { outputMasks } from './nodeSpecs.ts'

/** Whether `error` is the graph's refusal in words matching `message`, naming `node` where given. */
const refusal = (message: RegExp, node?: number) => (error: unknown) =>
  error instanceof EngineError &&
  error.code === 'INVALID_MATERIAL' &&
  message.test(error.message) &&
  (node === undefined || error.details.node === node)

/** The components the wire `pin` of `g` picks. */
const lettersOf = (g: MaterialGraph, pin: Pin) => {
  const { kind, props } = g.nodes[pin.node]
  return outputMasks(kind, props)[pin.output]
}

test('a vector parameter of two, three or four numbers is a float2, a float3 or a float4', () => {
  const g = material.graph('surface')
  assert.equal(lettersOf(g, g.vectorParameter('pair', [1, 2])), 'rg')
  assert.equal(lettersOf(g, g.vectorParameter('tint', [1, 2, 3])), 'rgb')
  const wet = g.vectorParameter('wet', [1, 2, 3, 4])
  assert.equal(lettersOf(g, wet), 'rgba')
  const ba = g.componentMask(wet, 'ba')
  assert.deepEqual(g.nodes[ba.node].props, { r: false, g: false, b: true, a: true })
  assert.throws(
    () => g.vectorParameter('one', [1]),
    refusal(/a vector parameter holds two to four numbers/, g.nodes.length),
  )
  assert.throws(() => g.vectorParameter('five', [1, 2, 3, 4, 5]), refusal(/two to four numbers/))
})

test('a mask past the numbers a vector parameter holds is refused at the call that makes it, naming the node', () => {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [1, 2, 3])
  const at = g.nodes.length
  assert.throws(
    () => g.componentMask(tint, 'ba'),
    refusal(/^Material graph: Not enough components in float3 for component mask ba$/, at),
  )
  assert.equal(g.nodes.length, at, 'nothing added')
  assert.throws(
    () => g.channel(tint, 'a'),
    refusal(/Not enough components in float3 for component mask a$/, tint.node),
  )
  assert.throws(() => g.channel(tint, 'rgba'), refusal(/float3 for component mask rgba$/))
  assert.deepEqual(g.channel(tint, 'b'), { node: tint.node, output: 3 })
  const pair = g.vectorParameter('pair', [1, 2])
  assert.throws(() => g.componentMask(pair, 'b'), refusal(/float2 for component mask b$/))
  assert.throws(() => g.channel(pair, 'rgb'), refusal(/float2 for component mask rgb$/))
  // One component is a scalar, which offers all four; a texture's colour is three.
  g.componentMask(g.channel(tint, 'r'), 'rgba')
  const read = g.textureSample(new Texture())
  assert.throws(() => g.componentMask(read, 'a'), refusal(/float3 for component mask a$/))
  g.componentMask(g.channel(read, 'rgba'), 'a')
})

test('a value written to a vector parameter is as many numbers as it holds: another is refused by name', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1]))
  g.vectorParameter('wet', [0, 0, 0, 1])
  g.set('tint', [0.5, 0.25, 0])
  const named = (name: string, message: RegExp) => (error: unknown) =>
    refusal(message)(error) && (error as EngineError).details.name === name
  assert.throws(
    () => g.set('tint', [0.5, 0.25, 0, 1]),
    named('tint', /'tint' takes 3 numbers, not 4$/),
  )
  assert.throws(() => g.set('wet', [1, 2, 3]), named('wet', /'wet' takes 4 numbers, not 3$/))
  assert.throws(() => g.set('wet', 1), refusal(/'wet' takes 4 numbers, not one number$/))
  assert.deepEqual(g.values.get('tint'), [0.5, 0.25, 0], 'the value it held kept')
  assert.equal(g.values.has('wet'), false)
  g.set('other', [1, 2])
  assert.deepEqual(g.values.get('other'), [1, 2], 'a name no vector parameter holds: as it is')
  // A parameter made after the writes is read: the counts follow the graph's shape.
  g.vectorParameter('other', [1, 2, 3])
  assert.throws(() => g.set('other', [1, 2]), named('other', /'other' takes 3 numbers, not 2$/))
  // An instance's values, at its making and written after.
  const parent = material.meshStandard({ graph: g })
  assert.throws(() => material.instance(parent, { wet: [1, 2, 3] }), named('wet', /not 3$/))
  const instance = material.instance(parent, { wet: [1, 2, 3, 4] })
  assert.throws(() => instance.graph!.set('tint', [1, 2]), named('tint', /takes 3 numbers, not 2$/))
  assert.deepEqual(instance.graph!.values.get('wet'), [1, 2, 3, 4])
  // A parameter of a function a graph calls, set on the graph.
  const fn = material.function('Tinted')
  fn.output('out', fn.vectorParameter('inner', [1, 1]))
  const called = material.graph('surface')
  called.call(fn)
  assert.throws(() => called.set('inner', [1, 1, 1]), named('inner', /takes 2 numbers, not 3$/))
})

test('a parent that takes a graph of another width keeps its instance’s values: never thrown at a read', () => {
  const four = material.graph('surface')
  four.output('baseColor', four.vectorParameter('tint', [1, 1, 1, 1]))
  const three = material.graph('surface')
  three.output('baseColor', three.vectorParameter('tint', [1, 1, 1]))
  const parent = material.meshStandard({ graph: four })
  const instance = material.instance(parent, { tint: [1, 0, 0, 1] })
  parent.graph = three
  assert.equal(instance.graph!.parent, three, 'made again over the graph its parent took')
  assert.deepEqual(instance.graph!.values.get('tint'), [1, 0, 0, 1], 'its value carried')
})

test('a saved graph keeps the wires and values it was saved with: a float3 read of four numbers stays one', () => {
  const saved = {
    domain: 'surface',
    nodes: [
      {
        id: 0,
        kind: 'vectorParameter',
        props: { name: 'tint', value: [1, 0.5, 0.25, 1] },
        inputs: {},
      },
      { id: 1, kind: 'vectorParameter', props: { name: 'glow', value: [1, 2, 3] }, inputs: {} },
    ],
    outputs: { baseColor: { node: 0, output: 0 }, emissive: { node: 1, output: 0 } },
    values: { tint: [0.1, 0.2, 0.3] },
  } as unknown as GraphData
  const g = MaterialGraph.fromJSON(saved)
  assert.equal(lettersOf(g, g.outputs.baseColor!), 'rgb', 'the rank it was saved with: a float3')
  assert.deepEqual(g.values.get('tint'), [0.1, 0.2, 0.3], 'held as it was saved, drawn as it was')
  assert.deepEqual(g.toJSON(), saved, 'saved again as it was')
  assert.deepEqual(g.clone().values.get('tint'), [0.1, 0.2, 0.3], 'a copy carries it')
  assert.throws(() => g.set('tint', [0.1, 0.2, 0.3]), refusal(/'tint' takes 4 numbers, not 3$/))
})
