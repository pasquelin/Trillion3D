// A surface's rows move class where the program of its graph moves (`classMayMove`, `summarize`):
// a graph built again to the same text — an edit undone, a node wired to nothing — is the program
// it was, whatever its values, its rows in their class. Where the graph was compared by its object,
// such a write parked a generation and joined a new one for nothing.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { aheadRecord, classMayMove, readAhead, summarize } from './materialSummary.ts'
import { surfaceSeen } from './materialState.ts'
import { layers, lit } from './materialTable.fixture.ts'

/** A surface wearing a graph of its own object: a tint of `tint` times a noise of `scale`, whose
 *  text the scale alone makes. */
function wearing(scale: number, tint = 1) {
  const graph = material.graph('surface')
  const colour = graph.channel(graph.vectorParameter('tint', [tint, tint, tint, 1]), 'rgb')
  graph.output('baseColor', graph.multiply(colour, graph.noise({ scale })))
  return { ...lit(), graph }
}

test('a graph built again to the same text moves no class; one of another text does', () => {
  const l = layers(),
    seen = surfaceSeen(0),
    ahead = aheadRecord()
  const worn = wearing(611.5)
  summarize(seen, worn, readAhead(ahead, worn, l), false, true)
  const first = seen.row.graph
  assert.ok(first, 'its graph compiles')
  // Another graph object of the same text, another value: another entry of the same program.
  const rebuilt = wearing(611.5, 0.25)
  readAhead(ahead, rebuilt, l)
  assert.notEqual(ahead.row.graph, first, 'two entries')
  assert.equal(ahead.row.graph?.compiled.key, first.compiled.key, 'one text')
  assert.equal(classMayMove(seen, ahead), false, 'the same program: no class move')
  assert.equal(summarize(seen, rebuilt, ahead, false, false), false, 'no row written again')
  // A graph of another text: its own program, its own class.
  const other = wearing(613.5)
  readAhead(ahead, other, l)
  assert.equal(classMayMove(seen, ahead), true, 'another program: a class move')
  assert.equal(summarize(seen, other, ahead, false, false), true, 'its rows written again')
})
