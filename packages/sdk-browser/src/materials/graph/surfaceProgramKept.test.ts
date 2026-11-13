// A program known by the text it compiles to keeps its id and what it uses, never the graph that
// first compiled it: that graph is a world's material, which a disposed world gives up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { isProgram, programOf, programsOf } from './surfaceProgram.ts'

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
  assert.ok(programsOf('resolve')[first.id - 1]?.uses, 'known by its id, with what it uses')
  const again = programOf({ graph: surfaceGraph(917.25) })
  assert.ok(isProgram(again))
  assert.equal(again.id, first.id, 'a graph of the same text is the same program')
})
