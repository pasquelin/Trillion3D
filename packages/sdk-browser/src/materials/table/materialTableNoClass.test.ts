// The material table reads what a surface brings to its rows ahead of them, as a row without
// geometry has it (`materialSummary.ts`, `readAhead`): the features of its class and its graph's
// program, and no class of that program (`rowFeatures`; `rowFlags` makes one) — none of its rows
// is without geometry, and each makes the class it wears where it is written. Where the table made
// one: every graph a page wore took a class no row wore, and a key with it, at each edit.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { layers, lit } from './materialTable.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { graphClassKey } from '../graph/surfaceClasses.ts'
import type { SurfaceProgram } from '../graph/surfaceProgram.ts'

/** A stand-in for the program of `name`: the classes read only its text (`compiled.key`). */
const program = (name: string) => ({ compiled: { key: name } }) as unknown as SurfaceProgram

test('a surface that wears a graph, read by the table, makes no class', () => {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale: 6.75 }))
  const before = graphClassKey(program('the class before'), 1)!
  const table = createMaterialTable()
  const seen = table.surface({ ...lit(), graph }, layers())
  assert.ok(seen.row.graph, 'its program read with its row')
  assert.equal(graphClassKey(program('the class after'), 1), before + 1, 'no key taken between')
})
