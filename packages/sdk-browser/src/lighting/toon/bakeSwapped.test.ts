// The toon patterns' bake swapped in (`bakeToonPatterns`): its programs started at the first bake,
// asked for the session's first image, which waits for them; after it no frame does — the rows stay
// plain and the bake is tried again at a later image —, a page's read waits for them and their
// landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TOON_PROFILE_RESOLUTION,
  toonLayout,
} from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'
import { gatedDevice } from '../deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { bakeToonPatterns } from './bake.ts'

/** A bake of no slot on `device`, its frame gate keeping what it is told: whether it ran. */
function baker(device: GPUDevice) {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const buffer = device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  const bake = () =>
    bakeToonPatterns(
      device,
      gate,
      device.createCommandEncoder(),
      buffer,
      0,
      toonLayout(TOON_PROFILE_RESOLUTION),
      [],
    )
  return { bake, told }
}

test("the bake's programs made after the session's first image hold no frame: the rows plain until they land, a page's read waiting for them and their landing drawing the view again", async () => {
  const { device, land } = gatedDevice()
  const { bake, told } = baker(device)
  noteFirstImage(device)
  // Was: asked at their making and read by `get`, the frames held on them.
  assert.equal(bake(), false, 'compiling: nothing baked')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  await land()
  assert.equal(bake(), true, 'landed: baked')
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    'each landing draws the view again, once',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the bake's programs", async () => {
  const { device, land } = gatedDevice()
  const { bake, told } = baker(device)
  assert.equal(bake(), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with the patterns')
  await land()
  assert.equal(bake(), true)
  assert.equal(told.length, 0, 'no image drew without them: nothing to draw again')
})
