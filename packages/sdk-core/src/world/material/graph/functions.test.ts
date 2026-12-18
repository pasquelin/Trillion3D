// Material parts (`functions.ts`) and the calls that run them (`calls.ts`): named sub-graphs
// with named inputs and outputs, held by the graphs that call them, flattened into one program
// (`flatten.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../index.ts'
import { MaterialGraph } from './api.ts'
import { holdsNode } from './calls.ts'
import { flattenCalls } from './flatten.ts'
import { Texture } from '../../texture/texture.ts'

/** A function that doubles its input `color` and gives the input itself as `same`. */
function doubler() {
  const fn = material.function('Doubler')
  const color = fn.functionInput('color', { type: 'f3', value: [0.25, 0.5, 1] })
  fn.output('twice', fn.multiply(color, 2))
  fn.output('same', color)
  return fn
}

test('a call wires the function’s inputs by name and gives its outputs by name, in order', () => {
  const g = material.graph('surface')
  const fn = doubler()
  const red = g.constant(1, 0, 0)
  const { twice, same } = g.call(fn, { color: red })
  assert.deepEqual(
    [twice, same],
    [
      { node: 1, output: 0 },
      { node: 1, output: 1 },
    ],
  )
  assert.equal(g.functions.get('Doubler'), fn, 'the graph holds the function by its name')
  assert.deepEqual(g.nodes[1].props, { function: 'Doubler', outputs: 2 })
  assert.deepEqual(g.nodes[1].inputs, { color: red })
  g.output('emissive', twice)
  assert.throws(
    () => g.call(fn, { colour: red }),
    (error: Error & { details?: Record<string, unknown> }) =>
      /function 'Doubler' has no input 'colour'/.test(error.message) &&
      error.details?.node === g.nodes.length,
    'naming the rank the call would have taken',
  )
  assert.throws(() => g.call(material.function('Empty')), /function 'Empty' has no output/)
  const other = doubler()
  assert.throws(() => g.call(other), /holds another function named 'Doubler'/)
  assert.throws(() => g.channel(twice, 'r'), /call has no 'r' output/)
})

test('a function that would call itself is refused, at any depth', () => {
  const outer = material.function('Outer')
  const inner = material.function('Inner')
  inner.output('x', inner.constant(1))
  outer.output('x', outer.call(inner).x)
  assert.throws(() => inner.call(outer), /function 'Outer' would call itself/)
  outer.output('y', outer.constant(2))
  assert.throws(() => outer.call(outer), /function 'Outer' would call itself/)
})

test('a write to a function is a write of the program of every graph that calls it', () => {
  const fn = doubler()
  const a = material.graph('surface'),
    b = material.graph('lightPattern')
  a.output('emissive', a.call(fn, { color: a.constant(1) }).twice)
  b.output('emissive', b.call(fn).same)
  const shapes = [a.shape, b.shape],
    texts = [a.signature(), b.signature()]
  const sum = fn.add({ node: 0, output: 0 }, 1)
  let heard = 0
  a._listeners.subscribe(() => heard++)
  fn.output('twice', sum)
  assert.ok(a.shape > shapes[0] && b.shape > shapes[1], 'their shapes moved')
  assert.notEqual(a.signature(), texts[0], 'their programs are another text')
  assert.notEqual(b.signature(), texts[1])
  assert.equal(heard, 1, 'the material wearing it is told')
  fn.output('more', fn.constant(1))
  assert.doesNotThrow(() => flattenCalls(a), 'a call made before an output was added stands')
  const stale = a.toJSON()
  const tampered = {
    ...stale,
    nodes: stale.nodes.map((n) =>
      n.kind === 'call' ? { ...n, props: { ...n.props, outputs: 4 } } : n,
    ),
  }
  assert.throws(() => flattenCalls(MaterialGraph.fromJSON(tampered)), /has 3 outputs, its call 4/)
})

test('a flattened graph holds the function’s nodes in place of the call, its inputs reading the call’s wires', () => {
  const g = material.graph('surface')
  const fn = doubler()
  const { twice } = g.call(fn, { color: g.constant(1, 0, 0) })
  g.output('emissive', g.add(twice, 1))
  const { graph: flat, origin } = flattenCalls(g)
  assert.deepEqual(
    flat.nodes.map((node) => node.kind),
    ['constant', 'functionInput', 'multiply', 'add'],
  )
  assert.deepEqual(flat.nodes[1].inputs, { preview: { node: 0, output: 0 } }, 'the call’s wire')
  assert.deepEqual(flat.nodes[3].inputs, { a: { node: 2, output: 0 } }, 'the call’s output')
  assert.deepEqual(flat.outputs, { emissive: { node: 3, output: 0 } })
  assert.deepEqual(origin, [0, 1, 1, 2], 'a function’s nodes stand for the call')
  assert.equal(flat.functions.size, 0)
})

test('an input a call does not wire reads its preview where it is a default, and is marked missing otherwise', () => {
  const fn = material.function('Pick')
  const fallback = fn.functionInput('fallback', {
    type: 'f1',
    value: [3],
    usePreviewValueAsDefault: true,
  })
  const needed = fn.functionInput('needed', { type: 'f1', preview: fn.constant(7) })
  fn.output('a', fallback)
  fn.output('b', needed)
  const g = material.graph('surface')
  g.output('emissive', g.call(fn).a)
  const flat = flattenCalls(g).graph
  const inputs = flat.nodes.filter((node) => node.kind === 'functionInput')
  assert.deepEqual(
    inputs.map(({ props, inputs }) => [props.name, props.called, inputs]),
    [
      ['fallback', false, {}],
      ['needed', true, {}],
    ],
  )
  // The function alone, previewed: every input reads its preview.
  const alone = flattenCalls(fn).graph.nodes.filter((node) => node.kind === 'functionInput')
  assert.deepEqual(
    alone.map((node) => node.props.called),
    [false, false],
  )
  assert.deepEqual(alone[1].inputs, { preview: { node: 1, output: 0 } })
})

test('a call nested in a function is flattened too, and a call of a function the graph lost is refused naming it', () => {
  const inner = material.function('Inner')
  inner.output('x', inner.multiply(inner.functionInput('v', { type: 'f1' }), 3))
  const outer = material.function('Outer')
  outer.output('y', outer.call(inner, { v: outer.functionInput('w', { type: 'f1' }) }).x)
  const g = material.graph('surface')
  g.output('emissive', g.call(outer, { w: g.constant(2) }).y)
  const kinds = flattenCalls(g).graph.nodes.map((node) => node.kind)
  assert.deepEqual(kinds, ['constant', 'functionInput', 'functionInput', 'multiply'])
  assert.ok(holdsNode(g, 'multiply') && !holdsNode(g, 'noise'), 'a node of a nested function')
  g.functions.delete('Outer')
  assert.throws(
    () => flattenCalls(g),
    (error: Error & { details?: Record<string, unknown> }) =>
      /a call runs 'Outer', a function the graph does not hold/.test(error.message) &&
      error.details?.node === 1,
  )
})

test('a graph that calls functions is saved with them, read back alike, and copied with copies of them', () => {
  const inner = material.function('Inner')
  inner.output('x', inner.oneMinus(inner.functionInput('v', { type: 'f1', value: [0.5] })))
  const outer = material.function('Outer')
  outer.output('y', outer.call(inner, { v: outer.functionInput('w', { type: 'f1' }) }).x)
  const g = material.graph('surface')
  g.output('emissive', g.call(outer, { w: g.constant(0.25) }).y)
  const data = g.toJSON()
  assert.deepEqual(Object.keys(data.functions!), ['Outer'])
  assert.deepEqual(Object.keys(data.functions!.Outer.functions!), ['Inner'])
  const read = MaterialGraph.fromJSON(JSON.parse(JSON.stringify(data)))
  assert.equal(read.signature(), g.signature(), 'one program')
  const copy = g.clone()
  assert.equal(copy.signature(), g.signature())
  assert.notEqual(copy.functions.get('Outer'), outer, 'a copy holds copies')
  inner.output('z', inner.constant(1))
  assert.notEqual(g.signature(), copy.signature(), 'of the functions they call too')
  outer.output('z', outer.constant(1))
  assert.notEqual(g.signature(), copy.signature(), 'a write to the function is not the copy’s')
  assert.throws(
    () => MaterialGraph.fromJSON({ ...data, functions: { Other: data.functions!.Outer } }),
    /listed under another name/,
  )
})

test('a graph let go lets go of the functions it copied for itself, never of one another graph calls', () => {
  const tex = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const fn = material.function('Shared')
  fn.output('c', fn.channel(fn.textureSample(tex, { uv: fn.texCoord(0) }), 'rgb'))
  const [a, b] = [material.graph('surface'), material.graph('surface')]
  for (const g of [a, b]) g.output('baseColor', g.call(fn).c!)
  const heard = tex._listeners.size
  a.dispose()
  assert.equal(tex._listeners.size, heard, 'the shared function still hears its texture')
  const shape = b.shape
  fn.output('d', fn.constant(1))
  assert.ok(b.shape > shape, 'the other graph still hears the function')
  // A copy's functions are its own: let go with it.
  const copy = b.clone()
  assert.ok(tex._listeners.size > heard, 'its copy of the function hears the texture')
  copy.dispose()
  assert.equal(tex._listeners.size, heard)
})
