// Targets made again keep the display holding the image the canvas shows (`keepShownDisplay`), read
// in their place until a frame composes into them, where the budget holds both.
import { runtime } from './targets.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeTargets } from './targets.ts'
import { frameTargetAllocation } from './targetAllocation.ts'
import { shownDisplay } from '../io/displayRead.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'

// Targets made again at the display's size keep the display that holds the image the canvas shows,
// read in their place until a frame composes into them (`shownDisplay`) — made again twice at one
// image, the same —; at another display size none is kept.
test('targets made again at the same display keep the display holding the image; another display keeps none', () => {
  const { rt } = runtime()
  Object.assign(rt, { vis: {}, capture: { capturing: false } })
  const make = (width: number) => {
    const at = {
      width,
      height: 32,
      renderWidth: width / 2,
      renderHeight: 16,
      scale: 0.5,
      apart: true,
    }
    makeTargets(rt, rt.gpu.device!, at, frameTargetAllocation(rt, at))
  }
  make(64)
  const shown = rt.gpu.displayTexture!
  // An image submitted into it.
  rt.gpu.composedDisplay = shown
  make(64)
  assert.notEqual(rt.gpu.displayTexture, shown)
  assert.equal(shownDisplay(rt), shown, 'read in the place of the targets that hold none')
  make(64)
  assert.equal(shownDisplay(rt), shown, 'made again at the same image: the one that holds it')
  make(128)
  assert.equal(rt.gpu.shownDisplay, undefined, 'another display size: none kept')
  assert.equal(shownDisplay(rt), undefined, 'nothing to read before a frame composes')
})

// The display kept is the device's while it lives: under a page's GPU total it is kept only where
// the room holds the next targets beside it; else it goes, and they are made as they were before
// it was kept, never refused for it (a refusal steps the render scale down).
test('a display kept for the image shown is let go where the budget has no room for the next targets beside it, never refusing them', () => {
  const { rt } = runtime()
  Object.assign(rt, { vis: {}, capture: { capturing: false } })
  const device = rt.gpu.device!,
    // No total yet: the ledger counts, refusing nothing.
    box: { limit?: number } = {},
    ledger = installGpuDeviceLedger(device, { limit: () => box.limit })
  const at = { width: 64, height: 32, renderWidth: 32, renderHeight: 16, scale: 0.5, apart: true }
  const make = () => makeTargets(rt, device, at, frameTargetAllocation(rt, at))
  make()
  rt.gpu.composedDisplay = rt.gpu.displayTexture
  // A total that holds the targets in place and no more: made again at the display's size, they fit
  // without the display kept, never beside it.
  box.limit = ledger.bytes
  make()
  assert.equal(rt.gpu.shownDisplay, undefined, 'no room beside them: none kept')
  assert.equal(ledger.refusal, undefined)
  assert.ok(ledger.bytes <= box.limit, 'the targets made within the total')
  // Room for them beside it: it stays.
  rt.gpu.composedDisplay = rt.gpu.displayTexture
  box.limit = undefined
  make()
  assert.ok(rt.gpu.shownDisplay, 'room beside them: kept')
})
