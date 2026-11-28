// Every reader of a placement row reads it through a view (`placementWorld`, a blended copy's or
// item's `matrix`), never the rows' buffer itself: the composition writes a row a parent composes
// for its readers only when one of its views is read (`../compose/composeReaders.ts`), so a reader of the raw
// buffer would read the world of the last read. The engine's source touches `matrices` in the
// writers of the rows alone — a model's meshes, the bodies — and where the rows are made, grown,
// viewed and written one at a time (`writePlacementRow`, the owner's pose and the partition's
// cells); a new module that does must be one of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'
import { engineSources } from './engineSources.fixture.ts'

const SOURCE = fileURLToPath(new URL('../..', import.meta.url))

/** The modules that write rows, and the one that makes, grows and views them. */
const TOUCHING = [
  'physics/placer.ts',
  'placement/rows/rows.ts',
  'session/world/models/modelMeshSource.ts',
]

test("the rows' buffer is touched by their writers and their views alone", () => {
  const touching = Array.from(engineSources(SOURCE))
    .filter((path) => /\.matrices\b/.test(readFileSync(path, 'utf8')))
    .map((path) => relative(SOURCE, path).split('\\').join('/'))
    .sort()
  assert.deepEqual(touching, TOUCHING)
})

test('the writers write the buffer: none of them reads a row of it', () => {
  for (const path of TOUCHING.filter((path) => path !== 'placement/rows/rows.ts')) {
    const text = readFileSync(join(SOURCE, path), 'utf8')
    for (const line of text.split('\n').filter((line) => /\.matrices\b/.test(line)))
      assert.match(
        line,
        /\.matrices\.set\(|multiplyMatrix4\(rows\.matrices,|matrices\[rank\] = /,
        `${path}: ${line.trim()}`,
      )
  }
})
