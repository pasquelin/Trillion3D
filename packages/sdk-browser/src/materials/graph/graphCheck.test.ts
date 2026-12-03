// The check of a material graph (`checkGraph`): every node the compile refuses, named once, by the
// compiler the passes run; and the compile's own refusals, each naming its node.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { GraphNode } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import { graphError } from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph } from './compile.ts'
import { GraphCheck } from './graphCheck.ts'
import { checkGraph } from './graphCode.ts'
import { Slots } from './layout.ts'
import { State } from './state.ts'
import { constantOf, type Value } from './value.ts'

const compile = (g: ReturnType<typeof material.graph>) =>
  compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
const refusal = (node: number, message: RegExp) => (error: unknown) =>
  error instanceof EngineError &&
  error.code === 'INVALID_MATERIAL' &&
  error.details.node === node &&
  message.test(error.message)

/** A graph of two type errors side by side (nodes 2 and 5), read by a multiply (6) into the base
 *  colour and by an add (7) into the emission, and of a third (10) in the metalness, compiled
 *  after the base colour. */
function twoErrors() {
  const g = material.graph('surface')
  const wide = g.add(g.constant(1, 2, 3), g.constant(1, 2))
  const long = g.appendVector(g.constant(1, 2, 3, 4), g.constant(1, 2, 3))
  g.output('baseColor', g.multiply(wide, long))
  g.output('emissive', g.add(wide, 1))
  g.output('metallic', g.componentMask(g.cross(g.constant(1, 2), g.constant(3, 4)), 'r'))
  return g
}

test('a check names every node the compile refuses, each once, and no node that only reads one', () => {
  assert.deepEqual(checkGraph(twoErrors(), {}), [
    {
      node: 2,
      output: 'baseColor',
      message: 'Material graph: arithmetic between float3 and float2 is undefined',
    },
    { node: 5, output: 'baseColor', message: "Material graph: Can't append float3 to float4" },
    {
      node: 10,
      output: 'metallic',
      message: 'Material graph: Cross product requires 3-component vector input.',
    },
  ])
  const fine = material.graph('surface')
  fine.output('baseColor', fine.multiply(fine.constant(1, 0, 0), fine.time()))
  assert.deepEqual(checkGraph(fine, {}), [])
})

test("the compile's refusal names its node: the one whose own compile fails, or the one wired to an output it cannot be cast to", () => {
  assert.throws(() => compile(twoErrors()), refusal(2, /float3 and float2/))
  const g = material.graph('surface')
  g.output('baseColor', g.textureObject(new Texture()))
  assert.throws(() => compile(g), refusal(0, /cannot cast texture to float3/))
  assert.deepEqual(checkGraph(g, {}), [
    { node: 0, output: 'baseColor', message: 'Material graph: cannot cast texture to float3' },
  ])
})

test("a check lists the validation's refusals beside the type errors, and does not compile a node it refused", () => {
  const g = material.graph('surface')
  const unread = g.textureSample(undefined)
  const wide = g.add(g.constant(1, 2, 3), g.constant(1, 2))
  g.output('baseColor', g.add(g.channel(unread, 'rgb'), wide))
  g.output('roughness', g.abs(g.constant(-1)))
  g.addNode('abs')
  // The sample holds no texture: refused once by the validation, never by its compile
  // (`textureSample requires a texture`); the add reading it is not named.
  assert.deepEqual(checkGraph(g, {}), [
    { node: 0, message: 'Material graph: Missing input texture' },
    {
      node: 3,
      output: 'baseColor',
      message: 'Material graph: arithmetic between float3 and float2 is undefined',
    },
    { node: 7, message: 'Material graph: Missing abs input' },
  ])
})

test('a closure tree with an output wired beside its slabs is refused, naming the node wired', () => {
  const g = material.graph('surface')
  const red = g.constant(1, 0, 0)
  g.closures(g.slab({ baseColor: red }))
  g.output('baseColor', red)
  const message =
    'Material graph: the baseColor output of a graph with closures is wired on its slabs'
  assert.throws(() => compile(g), refusal(0, /wired on its slabs/))
  assert.deepEqual(checkGraph(g, {}), [{ node: 0, message }])
})

test('what a check finds follows how the surface reads the graph: its blend, its light, its pass', () => {
  const g = material.graph('surface')
  g.output('opacity', g.componentMask(g.add(g.constant(1, 2, 3), g.constant(1, 2)), 'r'))
  assert.deepEqual(checkGraph(g, {}), [], 'an opaque surface reads no opacity')
  assert.equal(checkGraph(g, { blend: 'blend' })[0]?.node, 2)
  const lit = material.graph('surface')
  lit.output('baseColor', lit.add(lit.constant(1, 2, 3), lit.constant(1, 2)))
  assert.deepEqual(checkGraph(lit, { lit: false }), [], 'an unlit surface reads no base colour')
  assert.equal(checkGraph(lit, {}).length, 1)
  const painted = material.graph('surface')
  painted.output('baseColor', painted.channel(painted.vertexColor(), 'rgb'))
  assert.deepEqual(checkGraph(painted, {}), [], 'the opaque resolve carries the vertex colour')
  assert.deepEqual(checkGraph(painted, { blend: 'blend' }), [], 'the transparent pass carries it')
  const fog = material.graph('volume')
  fog.output('baseColor', fog.channel(fog.vertexColor(), 'rgb'))
  assert.equal(checkGraph(fog, {})[0]?.node, 0, 'a volume has no vertex colour')
})

test('a check notes refusals naming their node and throws any other failure', () => {
  const check = new GraphCheck()
  assert.throws(() => check.found(new TypeError('a bug')), TypeError)
  assert.throws(() => check.found(graphError('no node')), /no node/)
  check.found(graphError('twice', { node: 1 }), 'baseColor')
  check.found(graphError('twice', { node: 1 }), 'emissive')
  check.found(graphError('in a closure', { node: 2 }), 'closureOperand')
  assert.deepEqual(check.problems, [
    { node: 1, output: 'baseColor', message: 'Material graph: twice' },
    { node: 2, message: 'Material graph: in a closure' },
  ])
})

test('a compile in a check goes on to the inputs beside a refused one, and a failure of the engine stops it', () => {
  const g = material.graph('surface')
  const a = g.constant(1)
  const b = g.constant(2)
  const sum = g.add(a, b)
  const translations = new Map<number, number>()
  // Each node refused by `fail`; the sum reads its two inputs first, as an add does.
  const state = (check: GraphCheck, fail: (node: GraphNode) => Error | undefined) =>
    new State({
      graph: g,
      domain: 'surface',
      output: 'baseColor',
      slots: new Slots(),
      derivatives: 'screen',
      translate: (s, node) => {
        translations.set(node.id, (translations.get(node.id) ?? 0) + 1)
        if (node.id === sum.node) for (const pin of Object.values(node.inputs)) s.value(pin)
        const error = fail(node)
        if (error) throw error
        return constantOf('f1', [1]) as Value
      },
      check,
    })
  const check = new GraphCheck()
  const inputs = (node: GraphNode) => (node.id === sum.node ? undefined : graphError(`n${node.id}`))
  assert.throws(() => state(check, inputs).value(sum), /n0/)
  assert.deepEqual(
    check.problems.map((p) => p.node),
    [a.node, b.node],
    'the second input is compiled though the first was refused',
  )
  assert.equal(translations.get(a.node), 1, 'a refused node is compiled once, however many read it')
  const broken = (node: GraphNode) =>
    node.id === a.node ? graphError('n0') : node.id === b.node ? new TypeError('a bug') : undefined
  assert.throws(() => state(new GraphCheck(), broken).value(sum), TypeError)
})
