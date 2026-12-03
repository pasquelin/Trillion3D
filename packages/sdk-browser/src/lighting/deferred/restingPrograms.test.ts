import test from 'node:test'
import assert from 'node:assert/strict'
import { createRestingPrograms, RESTING_BINDS } from './restingPrograms.ts'
import { createDeferredLighting } from './deferred.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'

/** A program that counts its releases. */
const program = () => ({
  released: 0,
  release() {
    this.released++
  },
})

test('a program no longer lent gives its groups back once it rested, never while two views take turns', () => {
  const resting = createRestingPrograms<ReturnType<typeof program>>()
  const [a, b] = [program(), program()]
  let lent: ReturnType<typeof program> | undefined
  const bind = (next: typeof lent) => {
    resting.lend(lent, next)
    lent = next
  }
  // Two views on the shared lighting, each lit by its own program, a tick after the other.
  for (let tick = 0; tick < 4 * RESTING_BINDS; tick++) {
    bind(a)
    bind(b)
  }
  assert.deepEqual([a.released, b.released], [0, 0], 'programs taking turns keep their groups')
  for (let k = 1; k < RESTING_BINDS; k++) bind(b)
  assert.equal(a.released, 0, 'resting, not yet released')
  bind(b)
  assert.deepEqual([a.released, b.released], [1, 0], 'released once it rested its binds')
  for (let k = 0; k < 2 * RESTING_BINDS; k++) bind(b)
  assert.equal(a.released, 1, 'and once only')
  bind(undefined)
  for (let k = 0; k < RESTING_BINDS; k++) bind(undefined)
  assert.equal(b.released, 1, 'an unlit view rests the program it left too')
})

/** A frame's surfaces, of nothing but their identity. */
function surfaceOf() {
  const views = [0, 1, 2, 3].map(() => ({}) as GPUTextureView)
  return {
    views: () => views,
    stores: () => [views[0], views[3]],
    subsurfaceView: {} as GPUTextureView,
    lobesView: {} as GPUTextureView,
  } as unknown as SurfaceBuffer
}

test('a lit program the lighting stopped lending lets go of the surfaces it was last bound to', async () => {
  const gpu = fakeDevice(),
    { device } = gpu
  const lighting = await createDeferredLighting(device)
  const encoder = device.createCommandEncoder()
  const view = {} as GPUTextureView,
    lights = {} as GPUBuffer
  const frame = (surface: SurfaceBuffer, narrow: boolean) => {
    lighting.bind(surface, view, view, true, { lights, narrow })
    if (lighting.usesContract) lighting.light(encoder, view)
    return lighting.usesContract
  }
  frame(surfaceOf(), true)
  await lighting.settle()
  // A narrow scene's frame, on the surfaces of the size before a resize.
  const before = new WeakRef(
    (() => {
      const surfaces = surfaceOf()
      assert.equal(frame(surfaces, true), true, 'lit by the narrow program')
      return surfaces
    })(),
  )
  // The scene grows past the narrow lists: the wide twin lights it, on the new surfaces.
  const after = surfaceOf()
  for (let k = 0; k <= RESTING_BINDS; k++) assert.equal(frame(after, false), true)
  assert.ok(
    await collectUntil(() => !before.deref()),
    'the surfaces the narrow program last named are no longer reached',
  )
  assert.equal(frame(after, true), true, 'the narrow program lent again lights at once')
  lighting.dispose()
})
