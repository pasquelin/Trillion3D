// A frame's walk of the index (`CellIndex.near`, `cellIndex.ts`) creates no object: its arguments
// named, never a rest; its pages walked on a stack and counted in a record the index keeps; the
// pages past its reach that it keeps, held, tested by loops; its distances written into a record
// (`sourcesDistance`), the camera's eye alone or with the page's sources'. Measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { grid } from './cellGrid.fixture.ts'
import { walked } from './paged.fixture.ts'
import type { SourceEyes } from './source.ts'

test("a frame's walk of the index creates no object, with the page's sources or without", () => {
  // The camera 25 m from the corner cell of a world of 8 × 8 cells, in region pages of four, its
  // pages within 25 m opened, then walked within 5 m: the pages it opened past that reach are
  // kept, each holding a held cell — the index's pages and their cells walked to find one —, none
  // closed.
  const eye = [45, 0.5, 45]
  const { index } = walked(grid(8).cells, eye, 25)
  let asked = 0,
    met = 0
  const held = { has: () => (asked++, true) }
  const visit = () => void met++
  const unread = () => {}
  // The sources of a page beside the camera, as a plan hands them (`plan.ts`): the camera's eye
  // counts, and one more, 3 m from it.
  const others: SourceEyes = { view: true, eyes: Float64Array.of(48, 0.5, 45), count: 1 }
  for (const [what, sources] of [
    ['the camera alone', undefined],
    ['with the sources of a page', others],
  ] as const) {
    asked = met = 0
    const walk = () => void index.near(eye, 5, 0, held, visit, unread, sources)
    walk()
    assert.ok(met > 0 && asked > 0, `${what}: cells met (${met}), held pages asked (${asked})`)
    const bytes = grown(walk, [walk])
    assert.ok(bytes < SAMPLES, `${what}: ${bytes} bytes, ${SAMPLES} walks`)
  }
})
