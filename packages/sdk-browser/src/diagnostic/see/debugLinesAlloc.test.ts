// A debug view writes thousands of lines at every image (`DebugLines`): a line and a box's edges
// are written component by component into the list's own words, nothing made — its text's
// segments alike (`debugTextAlloc.test.ts`) —, measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDebugLines, DEBUG_COLORS, DebugLines } from './debugLines.ts'

const { prototype } = DebugLines

test("an image's lines and boxes, in the world and the display, create nothing", () => {
  const lines = createDebugLines()
  const eye = new Float64Array([1.25, 2.5, -3.75]),
    low = new Float64Array([0.5, -1.5, 2.25]),
    high = new Float64Array([1.75, 0.25, 3.5]),
    axes = new Float64Array([0, 1, 0, -1, 0, 0, 0, 0, 1])
  const draw = () => {
    lines.begin(eye)
    lines.world(low, high, DEBUG_COLORS.red)
    lines.pixel(0, 0, 10, 10, DEBUG_COLORS.green)
    lines.rect(0, 0, 10, 10, DEBUG_COLORS.green)
    lines.filled(0, 0, 10, 20, DEBUG_COLORS.blue)
    lines.box(low, high, DEBUG_COLORS.white)
    lines.box(low, high, DEBUG_COLORS.white, axes)
  }
  const { begin, world, pixel, rect, filled, box } = prototype
  const bytes = grown(draw, [draw, begin, world, pixel, rect, filled, box]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image of 31 lines`)
  assert.equal(lines.count, 31, 'every line written')
})
