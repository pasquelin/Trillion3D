// A view that flies keeps the still ones beside it from the light its flight changes (`modules/bounce/pool/poolWaits.ts`): it is over at the
// view's release, or once its host draws it no more, in each of the three pools, though no pass runs to say so (#1773).
import test from 'node:test'
import assert from 'node:assert/strict'
import { endLeftFlights } from './flightsLeft.ts'
import { holdWebgpuFrame } from './hold.ts'
import { heldImage, quietRt } from './holdFrame.fixture.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { createWebgpuView } from '../backend/state/view.ts'
import { releaseWebgpuView } from '../backend/state/viewSwitch.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
} from '../backend/state/persistentView.ts'
import { noteAnswer, type FlownView } from '../backend/state/viewAsked.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { raiseOutOfMemory } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

const SIDE = { x: 0, y: 0, width: 20, height: 10 }

/** The three pools of `rt` replaced by ones that hold nothing but the views flying in each. */
function flownPools(rt: WebgpuPagesRuntime) {
  const pools = Array.from({ length: 3 }, () => new Set<object>())
  const [probes, translucency, diffuseGrid] = pools.map((flying) => ({
    viewAwaited: (key: object) => flying.has(key),
    viewLeft: (key: object) => flying.delete(key),
    workingFor: (key: object) => flying.has(key),
  }))
  Object.assign(rt.bounce, {
    ...{ probes, translucency: { probes: translucency }, diffuseGrid: { probes: diffuseGrid } },
  })
  return pools
}

/** A quiet world, its main view held, and a view beside it asked at each image. */
function besideHeld() {
  const { device } = fakeDevice()
  const rt = heldImage(quietRt(), device)
  const beside: FlownView & {
    gpu: object
    every: number
    drawnBeside: number
  } = {
    ...{ gpu: {}, every: 1, drawnBeside: 0 },
  }
  Object.assign(rt.views, { mainImages: 0, persistent: [beside] })
  /** An image asked of the main view: whether the loop rests after it. */
  const asked = () => {
    rt.views.mainImages++
    assert.equal(holdWebgpuFrame(rt, device), true, 'the main view holds')
    assert.equal(rt.run.frameHeld, true, 'whatever is awaited beside')
    return !rt.run.besideAwaited
  }
  return { rt, beside, asked, pools: flownPools(rt) }
}

// Mutants, each red: `drawnNoMore` never asked; the loop left to rest while a flight may still be left; one pool forgotten; the slack counted
// by the view's last rhythm: one image after a rest is no rhythm, and an hour between two would have the loop ask thousands of images.
test('the flight of a view its host draws no more ends in each pool, the loop asking a bounded run of images till then', () => {
  const { rt, beside, asked, pools } = besideHeld()
  assert.equal(asked(), true, 'nothing flies')
  for (const [at, flying] of pools.entries()) {
    beside.every = [1, 6, 3600][at]
    beside.drawnBeside = rt.views.mainImages
    flying.add(viewKey(beside.gpu))
    let images = 0
    while (images < 100 && !asked()) images++
    assert.equal(images, 60)
    assert.equal(flying.size, 0)
  }
  pools[0].add(viewKey(beside.gpu))
  Object.assign(beside, { parked: true })
  assert.equal(asked(), true)
  assert.equal(pools[0].size, 0, 'parked: over at once')
})

// Mutant: a held view's own flight left (`endUnwantedFlight` doing nothing) in any of the pools, red: its lamps are off, no pass of it will settle the light.
test('a view that holds waits no more for a light it does not want, of none of the pools', () => {
  const { rt, asked, pools } = besideHeld()
  for (const flying of pools) {
    flying.add(viewKey(rt.gpu))
    assert.equal(asked(), true)
    assert.equal(flying.size, 0)
  }
})

// Mutant: `endFlight` left out of the release, red.
test('a view released in flight flies no more, in none of the pools', async () => {
  const { rt } = await drawnQuad()
  const side = createWebgpuView(16, 16, { role: VIEW_ROLE.aside })
  const pools = flownPools(rt)
  for (const flying of pools) flying.add(viewKey(side.gpu))
  releaseWebgpuView(rt, side)
  assert.deepEqual(
    pools.map((flying) => flying.size),
    [0, 0, 0],
  )
})

// Mutants, each red: `drawnNoMore` blind to the asks that had no image, the loop asks images for ever; the count begun again by a new try in
// flight, a view drawn slower than some 0.24 images a second is awaited for ever, fewer than 61 asks between two tries (256 s at most).
for (const rate of [60, 1, 0.2])
  test(`a view whose targets the device refuses is awaited no more, though it is asked ${rate} times a second`, async (t) => {
    const from = performance.now()
    let elapsed = 0
    t.mock.method(performance, 'now', () => from + elapsed)
    const { rt, gpu } = await drawnQuad()
    const { view: side } = await addWebgpuView(rt, { rect: SIDE, scheduled: true })
    const make = gpu.device.createTexture.bind(gpu.device)
    gpu.device.createTexture = (descriptor: GPUTextureDescriptor) => {
      if (gpu.scopes.length && descriptor.label === 'Trillion3D display color')
        raiseOutOfMemory(gpu.scopes, 'Out of memory')
      return make(descriptor)
    }
    const [flying] = flownPools(rt)
    flying.add(viewKey(side.gpu))
    let images = 0
    while (images < 200 && flying.size) {
      rt.views.mainImages++
      elapsed += 1000 / rate
      endLeftFlights(rt)
      renderWebgpuView(rt, side, awayCamera(), 0)
      await side.gpu.targetGrant?.done
      images++
    }
    assert.ok(images > 60 && images < 90, `${images} images`)
  })

// Mutant: a scheduled view let go as any other, red. Its turn is its host's: however rare, it comes.
test('a view its host draws at its turn keeps its flight between two images, and through its first refusals', () => {
  const { rt, beside, asked, pools } = besideHeld()
  Object.assign(beside, { scheduled: true })
  pools[0].add(viewKey(beside.gpu))
  for (let turn = 0; turn < 3; turn++) {
    for (let k = 0; k < 120; k++) assert.equal(asked(), false)
    beside.drawnBeside = rt.views.mainImages
    noteAnswer(beside, turn > 0 ? 'targetsAwaited' : 'drawn')
  }
  assert.equal(pools[0].size, 1)
})

// Mutant: the flight ended whatever the frame is held on, red: a camera that turns as the canvas is resized would trace every probe twice.
test('a view held on the targets it waits for keeps its flight', () => {
  const { rt, asked, pools } = besideHeld()
  pools[0].add(viewKey(rt.gpu))
  const gpu = rt.gpu as { targetGrant?: unknown }
  gpu.targetGrant = { mode: 'held' }
  asked()
  assert.equal(pools[0].size, 1, 'no image shown yet')
  gpu.targetGrant = undefined
  asked()
  assert.equal(pools[0].size, 0, 'held on its image: over')
})

// Mutant: the flight ended with the view's targets alone, red: they wait for what the device still grants.
test('a view removed flies no more at once, though its targets are still awaited', async () => {
  const { rt } = await drawnQuad()
  const side = createWebgpuView(16, 16, { role: VIEW_ROLE.aside })
  rt.views.persistent.push(side)
  const pools = flownPools(rt)
  for (const flying of pools) flying.add(viewKey(side.gpu))
  const removed = removeWebgpuView(rt, side)
  assert.deepEqual(
    pools.map((flying) => flying.size),
    [0, 0, 0],
  )
  await removed
})
