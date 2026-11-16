// A debug view's text is written as segments at every image (`DebugLines.text`, `textSegments`):
// each character's runs of lit cells made once and kept, its segments written as the list's other
// lines are, by one function for every text — no segment nor character makes anything, measured
// as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDebugLines, DEBUG_COLORS, DebugLines } from './debugLines.ts'

test("a text's segments create nothing: a long text makes no more than a short one", () => {
  const lines = createDebugLines()
  const origin = new Float64Array(3)
  const text = (written: string) => () => {
    lines.begin(origin)
    lines.text(written, 4, 6, DEBUG_COLORS.white)
  }
  const short = text('A'),
    long = text('ABCDEFGHIJ 0123456789 klmnop')
  const { text: write } = DebugLines.prototype
  const bytes = (grown(long, [long, write]) - grown(short, [short, write])) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes the segments of 27 more characters`)
})
