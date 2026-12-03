// A world let go of is collected at once: nothing it armed outlives its disposal. Its first-frame
// watch (`../openWatch.ts`) armed a 10 s timer whose callback held the world's runtime and state,
// and kept a disposed world for as long; it ends with the world. A world refused as it is made
// takes nothing: its share of the engine's one device (`sharedDevice.ts`) kept the device past the
// last world's disposal, for good; its hearing of the families' refusals kept the world; an `auto`
// world refused for a group's level ran the hardware benchmark all the same; one refused for its
// `'avatar'` controls had started its physics, whose session opened on a world nobody held.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { families, familyNotices, familyRefusals } from '../host/families.ts'
import { createWorld } from './world.ts'

/** A canvas in no document, and a page's device that is never lost: no session opens on them, as
 *  none is asked — the world is made and let go of. */
const canvas = () =>
  Object.assign(new EventTarget(), {
    ...{ nodeName: 'CANVAS', width: 64, height: 64, clientWidth: 64, clientHeight: 64 },
    ...{ style: {}, getContext: () => null },
    ownerDocument: Object.assign(new EventTarget(), { defaultView: null }),
  }) as unknown as HTMLCanvasElement
const device = { lost: new Promise(() => {}) } as unknown as GPUDevice

test('a disposed world is collected at once: its first-frame watch ends with it', async () => {
  const worlds = (() =>
    Array.from({ length: 3 }, () => {
      const world = createWorld(canvas(), {
        interactive: false,
        device,
        quality: { preset: 'fine' },
      })
      world.dispose()
      return new WeakRef(world)
    }))()
  // Twenty turns of a few milliseconds: far short of the watch's ten seconds.
  assert.ok(await collectUntil(() => worlds.every((world) => !world.deref()), 20, 5))
})

/** The page's WebGPU, counted: each read of `navigator.gpu`, and each adapter asked of it, which
 *  never comes — a device asked stays asked, held by the worlds that share it. */
function countedGpu(t: TestContext) {
  const asked = { reads: 0, adapters: 0 }
  const gpu = {
    wgslLanguageFeatures: { has: () => true },
    requestAdapter: () => (asked.adapters++, new Promise(() => {})),
  }
  Object.defineProperty(navigator, 'gpu', { configurable: true, get: () => (asked.reads++, gpu) })
  t.after(() => Reflect.deleteProperty(navigator, 'gpu'))
  return asked
}

/** A few turns of the event loop: what a world asks once made, asked. */
async function turns() {
  for (let turn = 0; turn < 3; turn++) await new Promise(setImmediate)
}

/** The delays of the timers armed while `make` runs. */
function timersArmedBy(make: () => void) {
  const armed: number[] = []
  const { setTimeout } = globalThis
  globalThis.setTimeout = ((run: () => void, ms?: number) => (
    armed.push(ms ?? 0),
    setTimeout(run, ms)
  )) as typeof setTimeout
  try {
    make()
  } finally {
    globalThis.setTimeout = setTimeout
  }
  return armed
}

test('a world refused as it is made holds nothing: refused before its device is asked, it reads no navigator.gpu and runs no benchmark; after, it gives back its share of the device and its hearing of the families’ refusals, and the next world once the last is gone asks the device anew', async (t) => {
  const asked = countedGpu(t)
  const hearing = familyRefusals.size,
    noticing = familyNotices.size
  // Its preset, a group's level: under `auto`, its default, a world looks for its benchmark as it is made.
  const early = [
    [{ preset: 'nope' as never }, /^Error: QUALITY_PRESET: no preset nope$/],
    [{ groups: { shadows: 'ultra' as never } }, /^Error: QUALITY_LEVEL: no level ultra$/],
  ] as const
  for (const [quality, refused] of early) {
    const make = () => createWorld(canvas(), { interactive: false, quality })
    assert.deepEqual(
      timersArmedBy(() => assert.throws(make, refused)),
      [],
      'nothing armed',
    )
  }
  await turns()
  assert.deepEqual(asked, { reads: 0, adapters: 0 }, 'refused before its device is asked')
  // A preset of its own: an `auto` world would read its kept benchmark on a device never granted.
  const made = { interactive: false, quality: { preset: 'fine' } } as const
  const resolution = { ...made.quality, resolution: { mode: 'nope' as never } }
  assert.throws(() => createWorld(canvas(), { ...made, physics: { step: 0 } }), /physics\.step/)
  assert.throws(() => createWorld(canvas(), { ...made, quality: resolution }), /QUALITY_RESOLUTION/)
  await turns()
  assert.equal(asked.adapters, 2, 'each refused once its device was asked, and gave it back')
  assert.equal(familyRefusals.size, hearing, 'neither hears the families’ refusals still')
  assert.equal(familyNotices.size, noticing, 'nor those told as notices')
  for (const adapters of [3, 4]) {
    createWorld(canvas(), made).dispose()
    await turns()
    assert.equal(asked.adapters, adapters, 'the device asked anew: no world kept it')
  }
})

test("a world refused for its 'avatar' controls, none in hand before it exists, asks no device and starts no physics", async (t) => {
  const asked = countedGpu(t)
  // Its physics started, a session would open on a world nobody holds, never disposed.
  const physics = t.mock.method(families.physics, 'load', () => new Promise(() => {}))
  const make = () =>
    createWorld(canvas(), { interactive: false, controls: 'avatar', physics: true })
  assert.throws(make, { code: 'NO_AVATAR' })
  await turns()
  assert.deepEqual(asked, { reads: 0, adapters: 0 }, 'refused before its device is asked')
  assert.equal(physics.mock.callCount(), 0, 'and before its physics starts')
})

test('a world refused once its loading exists gives it back: no indicator is mounted (no veil, so no timer)', async (t) => {
  // Mutant: the loading left out of what a refused world gives back (`taken`) — its indicator
  // arrives, a veil "Asking for the graphics device" over the page's canvas, its timer for ever.
  countedGpu(t)
  const mounted: unknown[] = []
  t.mock.method(families.loadingIndicator, 'load', async () => ({
    mountLoading: (...args: unknown[]) => (mounted.push(args), { show() {} }),
  }))
  const shown = Object.assign(canvas(), {
    ownerDocument: Object.assign(new EventTarget(), { defaultView: {} }),
  })
  const made = { interactive: false, quality: { preset: 'fine' }, physics: { step: 0 } } as const
  assert.throws(() => createWorld(shown, made), /physics\.step/)
  await turns()
  assert.equal(mounted.length, 0, 'no indicator mounted')
})
