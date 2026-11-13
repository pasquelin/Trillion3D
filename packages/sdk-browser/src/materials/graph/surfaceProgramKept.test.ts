// A program known by the text it compiles to keeps its id and what it uses, never the graph that
// first compiled it, nor the textures it reads: that graph is a world's material, which a disposed
// world gives up — so does a class of the program, which the page keeps (`surfaceClasses.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { isProgram, programOf, usesOf } from './surfaceProgram.ts'
import { graphClassKey } from './surfaceClasses.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

/** A surface graph of its own text: a tint times a noise of `seed`. */
function surfaceGraph(seed: number) {
  const g = material.graph('surface')
  const tint = g.channel(g.vectorParameter('tint', [1, 1, 1, 1]), 'rgb')
  g.output('baseColor', g.multiply(tint, g.noise({ scale: seed })))
  return g
}

test('a program known by its text keeps none of the graph that first compiled it', async () => {
  const first = (() => {
    const graph = surfaceGraph(917.25)
    const made = programOf({ graph })
    assert.ok(isProgram(made))
    return { id: made.id, graph: new WeakRef(graph) }
  })()
  assert.ok(await collectUntil(() => !first.graph.deref()), 'its first graph let go')
  assert.ok(usesOf('resolve', first.id), 'known by its id, with what it uses')
  const again = programOf({ graph: surfaceGraph(917.25) })
  assert.ok(isProgram(again))
  assert.equal(again.id, first.id, 'a graph of the same text is the same program')
})

test('a kept program and its class keep neither their first graph nor its textures', async () => {
  const first = (() => {
    const map = new Texture()
    const graph = material.graph('surface')
    graph.output('baseColor', graph.channel(graph.textureSample(map), 'rgb'))
    const made = programOf({ graph })
    assert.ok(isProgram(made))
    assert.deepEqual(made.compiled.slots.current(graph), [map], 'its slot reads the texture')
    assert.ok(graphClassKey(made, 1), 'a class of the page')
    return { graph: new WeakRef(graph), map: new WeakRef(map) }
  })()
  assert.ok(
    await collectUntil(() => !first.graph.deref() && !first.map.deref()),
    'the graph and its texture let go with the world that held them',
  )
})
