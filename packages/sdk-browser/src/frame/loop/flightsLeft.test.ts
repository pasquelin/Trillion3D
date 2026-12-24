// A view that flies keeps the still ones beside it from the light its flight changes (`modules/bounce/pool/poolWaits.ts`): it is over at the
// view's release, or once its host draws it no more, in each of the three pools, though no pass runs to say so (#1773).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { heldImage, quietRt } from './holdFrame.fixture.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { createWebgpuView } from '../backend/state/view.ts'
import { releaseWebgpuView } from '../backend/state/viewSwitch.ts'
import { removeWebgpuView } from '../backend/state/persistentView.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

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
  const beside = { gpu: {}, every: 1, drawnBeside: 0, parked: false }
  Object.assign(rt.views, { mainImages: 0, persistent: [beside] })
  /** An image asked of the main view: whether the loop rests after it. */
  const asked = () => {
    rt.views.mainImages++
    assert.equal(holdWebgpuFrame(rt, device), true, 'the main view holds')
    return rt.run.frameHeld
  }
  return { rt, beside, asked, pools: flownPools(rt) }
}

// Mutants, each red: `viewLeft` never asked; the loop left to rest while a flight may still be left; one pool forgotten.
test('the flight of a view its host draws no more ends in each pool, the loop asking images till then', () => {
  const { beside, asked, pools } = besideHeld()
  assert.equal(asked(), true, 'nothing flies')
  for (const flying of pools) {
    flying.add(viewKey(beside.gpu))
    beside.drawnBeside++
    assert.equal(asked(), false, 'flying: its next image is awaited')
    assert.equal(asked(), false)
    assert.equal(flying.size, 1)
    assert.equal(asked(), true, 'past its rhythm: over')
    assert.equal(flying.size, 0)
    beside.drawnBeside += 2
  }
  pools[0].add(viewKey(beside.gpu))
  beside.parked = true
  assert.equal(asked(), true)
  assert.equal(pools[0].size, 0, 'parked: over at once')
})

// Mutant: a held view's own flight left (`endUnwantedFlight` doing nothing), red: its lamps are off, no pass of it will settle the light.
test('a view that holds waits no more for a light it does not want', () => {
  const { rt, asked, pools } = besideHeld()
  pools[1].add(viewKey(rt.gpu))
  assert.equal(asked(), true)
  assert.equal(pools[1].size, 0)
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

// Mutant: the slack left to the view's rhythm alone, red: a panel shown once an hour has the loop ask thousands of images.
test('a view rarely drawn is let go within a bounded run of images', () => {
  const { beside, asked, pools } = besideHeld()
  beside.every = 3600
  pools[0].add(viewKey(beside.gpu))
  let images = 0
  while (images < 100 && !asked()) images++
  assert.ok(images > 30 && images < 70, `${images} images`)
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
