// The view probes' history begins with its inputs ready: the shadows landed, the textures whole, the cache's lighting begun — not established:
// a moving camera never settles it — so that two worlds of one scene, whose inputs came at other instants, end on the same history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DISPLAY_STEPS, followHistory, imagesToForget, probeInputsReady } from './historyReady.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

const world = (over: { pending?: number; begun?: boolean; converging?: boolean } = {}) =>
  ({
    lights: {
      store: { count: 0, unlit: false, shadowedSuns: 0, shadowedLocals: 0 },
      pagedShadow: undefined,
    },
    vis: {
      textures: { counters: { pending: over.pending ?? 0, pendingCoarse: over.pending ?? 0 } },
    },
    run: { textureConverging: over.converging ?? false },
    context: {},
    gpu: {},
    // A cache still busy or settling is no input: only its lighting's latch is (`begun`).
    surfaceAtlas: { busy: true, lighting: { begun: over.begun ?? true, settle: 40 } },
  }) as unknown as WebgpuPagesRuntime

test("the inputs are ready when no texture is pending and the cache's lighting has begun, though the cache is busy and its light settling", () => {
  assert.equal(probeInputsReady(world()), true)
})

test('a pending texture, or a cache whose lighting has not begun, is an input not ready', () => {
  assert.equal(probeInputsReady(world({ pending: 2 })), false)
  assert.equal(probeInputsReady(world({ converging: true })), false)
  assert.equal(probeInputsReady(world({ begun: false })), false)
})

test('a session with no surface atlas or no texture streamer waits for neither', () => {
  const rt = world() as unknown as { surfaceAtlas?: unknown; vis: { textures?: unknown } }
  rt.surfaceAtlas = undefined
  rt.vis.textures = undefined
  assert.equal(probeInputsReady(rt as unknown as WebgpuPagesRuntime), true)
})

test('the history begins at the image its inputs are ready, and is not dropped after', () => {
  const view = { history: true, frame: 7, begun: false }
  followHistory(view, false)
  assert.deepEqual(view, { history: false, frame: 0, begun: false })
  followHistory(view, false)
  assert.deepEqual(
    view,
    { history: false, frame: 0, begun: false },
    'nothing carried before the inputs',
  )
  followHistory(view, true)
  followHistory(view, true)
  assert.deepEqual(view, { history: true, frame: 2, begun: true })
  followHistory(view, false)
  assert.deepEqual(
    view,
    { history: true, frame: 3, begun: true },
    'begun, a lost input drops nothing: the light changes, it is not unlit',
  )
})

test('a history forgets a change to under a display step after the images this counts', () => {
  // An exponential average of `most + 1` frames keeps `most / (most + 1)` of what it held at each image.
  const kept = (most: number, images: number) => (most / (most + 1)) ** images
  for (const most of [1, 4, 10, 30]) {
    const n = imagesToForget(most)
    assert.ok(kept(most, n) <= 1 / DISPLAY_STEPS, `${most}: ${n} images`)
    assert.ok(kept(most, n - 1) > 1 / DISPLAY_STEPS, `${most}: ${n - 1} images are too few`)
  }
  assert.equal(imagesToForget(0), 0, 'a history of no image has nothing to forget')
})
