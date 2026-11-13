// The engine holds the interactive loop's frame while a capture of its own draws aside — a sky
// light's captured scene, a reflection capture —, whose images the loop's would interleave with and
// be refused by (`SURFACE_CAPTURE_BUSY`), and while it measures the display; never otherwise.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdsWebgpuFrame } from './interactiveFrame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { backendHostApi } from '../backend/backendApi.ts'
import { createCadenceTally } from './cadenceTally.ts'

/** A runtime of the hook's reads: its capture, its views, the main view's measuring and the
 *  loop's cadence totals, which count a tick held to measure. */
function runtime(capturing: boolean, measuring: boolean) {
  const main = { scale: { measuring, tick() {}, hold() {}, tally: createCadenceTally() } }
  return {
    capture: { capturing },
    views: { main, active: capturing ? {} : main },
    timing: {},
    run: {},
    setup: { byUrl: new Map() },
    layout: { clusters: { pageIndexOf: () => undefined } },
  } as unknown as WebgpuPagesRuntime
}

test('the loop’s frame is held while the engine captures aside, and while it measures the display', () => {
  assert.equal(holdsWebgpuFrame(runtime(true, false)), true, 'a capture draws aside')
  assert.equal(holdsWebgpuFrame(runtime(false, false)), false, 'nothing holds it')
  assert.equal(holdsWebgpuFrame(runtime(false, true)), true, 'the display measured')
})

test('the engine the loop asks answers with that hold', () => {
  assert.equal(backendHostApi(runtime(true, false), () => {}).holdsFrame(), true)
  assert.equal(backendHostApi(runtime(false, false), () => {}).holdsFrame(), false)
})
