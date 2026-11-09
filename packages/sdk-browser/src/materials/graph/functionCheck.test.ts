// The check and the cost of a graph that calls material functions (`graphCode.ts`): a refusal inside
// a function is listed under its call node, a check is compiled every time it is asked
// (`compileOnce.ts`), and a function's operations are the caller's once flattened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { checkGraph, costOfGraph } from './graphCode.ts'

/** A surface calling a function with two refusals: an input it leaves unwired, and arithmetic
 *  between a pair and a triple. */
function brokenCaller() {
  const fn = material.function('Broken')
  const half = fn.constant(0.5)
  fn.output('x', fn.multiply(fn.functionInput('a', { type: 'f1' }), half))
  fn.output('y', fn.add(fn.texCoord(0), fn.constant(1, 2, 3)))
  const g = material.graph('surface')
  const lit = g.constant(1)
  const { x, y } = g.call(fn)
  g.output('emissive', g.multiply(lit, x))
  g.output('baseColor', y)
  return g
}

test('a check lists the refusals inside a called function under the call node', () => {
  const problems = checkGraph(brokenCaller(), {})
  assert.deepEqual(problems.map(({ node, output, message }) => [node, output, message]).sort(), [
    [1, 'baseColor', 'Material graph: arithmetic between float2 and float3 is undefined'],
    [1, 'emissive', "Material graph: Missing function input 'a'"],
  ])
})

test('a check is compiled each time it is asked, and never serves a compile its refusal', () => {
  const g = brokenCaller()
  const first = checkGraph(g, {})
  assert.equal(first.length, 2)
  assert.deepEqual(checkGraph(g, {}), first, 'asked again: found again')
  assert.throws(
    () => costOfGraph(g, {}),
    (error: unknown) =>
      error instanceof EngineError &&
      error.details.node === 1 &&
      /arithmetic between float2 and float3|Missing function input 'a'/.test(error.message),
    'a compile after the check is refused, naming the call',
  )
  assert.deepEqual(checkGraph(g, {}), first, 'and a check after a compile finds them all')
})

test('a called function costs in its caller what its nodes cost written in place', () => {
  const fn = material.function('Ripple')
  fn.output('out', fn.sine(fn.multiply(fn.functionInput('v', { type: 'f1' }), 10)))
  const called = material.graph('surface')
  called.output(
    'emissive',
    called.call(fn, { v: called.componentMask(called.texCoord(0), 'r') }).out,
  )
  const flat = material.graph('surface')
  const v = flat.componentMask(flat.texCoord(0), 'r')
  flat.output('emissive', flat.sine(flat.multiply(v, 10)))
  const bare = material.graph('surface')
  bare.output('emissive', bare.componentMask(bare.texCoord(0), 'r'))
  const cost = costOfGraph(called, { lit: false })
  assert.deepEqual(cost, costOfGraph(flat, { lit: false }))
  assert.ok(
    cost.pixel.instructions > costOfGraph(bare, { lit: false }).pixel.instructions,
    'the function’s operations are counted',
  )
})
