// A render-size change remade the targets the held way — released, the frame held for the
// device's answer — a flicker as the camera started or stopped. At the display's size in place,
// they are made beside those, which the frames go on drawing into, and swapped in at a frame's entry.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from './prepare.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { disposeWebgpuPages } from '../io/metrics.ts'
import { renderAllocation } from '../scale/renderScaleOption.ts'
import { refusing } from './refusing.fixture.ts'
import { frameTargetsAwaited } from './targetGrant.ts'
import { asideTargets, swapAsideTargets } from './targetsAside.ts'
import { shownDisplay } from '../io/displayRead.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { appendWebgpuTexture } from '../io/appendTexture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'

installGpuGlobals()
const HDR = 'Trillion3D HDR lighting',
  HISTORY = 'Trillion3D TAA history'
const DISPLAY: [number, number] = [3456, 2234],
  ASKED = renderAllocation(DISPLAY[0], 0.75)

/** The quad at dynamic resolution on the display, its targets first made at the display's size (a
 *  maximum of 1: the default fraction of so dense a display is about half), on a device that
 *  refuses the `HDR` target `ASKED` wide `refusals` times, under a ledger whose limit `box` holds;
 *  `frames` draws and says, at each, whether a grant held it. */
async function session(refusals = 0) {
  const gpu = refusing(
    'createTexture',
    HDR,
    (raise, { size }) => {
      if (size?.width === ASKED && refusals-- > 0) raise('Out of memory')
    },
    { limits: { ...SHADOW_LIMITS, maxTextureDimension2D: 16384 } },
  )
  const box = { limit: 1e12 },
    ledger = installGpuDeviceLedger(gpu.device, { limit: () => box.limit })
  const scene = quadScene()
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: gpu.device,
    maxResidentPages: 2,
    viewport: [...DISPLAY],
    renderScale: { max: 1 },
  })
  const frames = async (count: number, seen: (asked: boolean) => void = () => {}) => {
    for (let k = 0; k < count; k++) {
      renderWebgpuPages(rt, camera())
      seen(frameTargetsAwaited(rt))
      await flushWebgpuPages(rt, { image: false })
    }
  }
  const live = (label: string) =>
    gpu.textures.filter((t) => !!t.label?.startsWith(label) && !gpu.destroyed.includes(t))
  const dispose = async () => {
    const closing = disposeWebgpuPages(rt)
    scene.geometry.dispose()
    scene.material.dispose()
    await closing
  }
  await prepareWebgpuBackend(rt, gpu.device)
  await frames(2)
  return { rt, gpu, box, ledger, frames, live, dispose }
}

test('a scale change with targets in place is made aside: never held, old ones freed at the swap', async () => {
  const s = await session()
  try {
    const [old] = s.live(HDR),
      oldSet = s.live(HDR),
      history = s.live(HISTORY),
      temporal = s.rt.gpu.temporal
    assert.equal(old.width, DISPLAY[0])
    assert.ok(history.length > 0)
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const asked: boolean[] = [],
      drawnIn: number[] = [],
      modes: (string | undefined)[] = []
    await s.frames(4, (held) => {
      asked.push(held)
      modes.push(s.rt.gpu.targetGrant?.mode)
      drawnIn.push(s.rt.gpu.allocatedSize[0])
      if (s.rt.gpu.allocatedSize[0] === DISPLAY[0])
        assert.equal(s.gpu.destroyed.includes(old), false)
    })
    assert.deepEqual(asked, [false, false, false, false], 'no frame waits for the grant')
    assert.equal(modes[0], 'aside', "the view's one grant record, asked aside")
    assert.equal(s.rt.gpu.targetGrant, undefined, 'gone once swapped in')
    assert.equal(drawnIn[0], DISPLAY[0], 'the frames draw in the targets in place meanwhile')
    assert.deepEqual(s.rt.gpu.allocatedSize, [ASKED, renderAllocation(DISPLAY[1], 0.75)])
    assert.ok(
      oldSet.every((target) => s.gpu.destroyed.includes(target)),
      'freed once swapped out',
    )
    // The two lit images that take turns: the frame's, and the one the reflection reads the last image from
    // (`lighting/reflections/litImage.ts`).
    assert.equal(s.live(HDR).length, 2, 'one set left')
    assert.ok(s.live(HDR).some((texture) => (texture as unknown) === s.rt.gpu.hdrTexture))
    assert.equal(s.rt.gpu.temporal, temporal)
    assert.deepEqual(s.live(HISTORY), history, 'the same history, at the same display size')
  } finally {
    await s.dispose()
  }
})

// The display in place holds the image the canvas shows: swapped out, it is kept and read in the
// place of the display swapped in, which holds none until an image composed for it is submitted
// (`displaySubmitted`); then it goes.
test('the display swapped out is read until a frame composed into the targets swapped in is submitted, then goes', async () => {
  const s = await session()
  try {
    const before = s.rt.gpu.displayTexture!
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    renderWebgpuPages(s.rt, camera())
    await asideTargets(s.rt)?.done
    assert.equal(swapAsideTargets(s.rt, s.gpu.device), true, 'swapped in before any frame')
    assert.notEqual(s.rt.gpu.displayTexture, before)
    assert.equal(shownDisplay(s.rt), before, 'read in the place of the display that holds none')
    assert.equal(s.gpu.destroyed.includes(before), false)
    await s.frames(1)
    assert.equal(s.rt.gpu.shownDisplay, undefined)
    assert.ok(s.gpu.destroyed.includes(before), 'gone once a frame composed into the new ones')
  } finally {
    await s.dispose()
  }
})

test('targets refused aside fall back to the held grant, then drawn at the size asked', async () => {
  const s = await session(1)
  try {
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const asked: boolean[] = []
    await s.frames(5, (held) => asked.push(held))
    assert.equal(asked[0], false, 'asked aside first')
    assert.ok(asked.includes(true), `refused there, the frame is held for the grant: ${asked}`)
    assert.equal(s.rt.gpu.allocatedSize[0], ASKED)
    assert.equal(s.live(HDR).length, 2, 'the two lit images of one set')
  } finally {
    await s.dispose()
  }
})

test('targets that do not fit beside those in place are made in the frame, those released first', async () => {
  const s = await session()
  try {
    // Room for an eighth more than what is held — the peak of targets made in the frame: them with the
    // temporal pass's analysis targets of the old render size, retired at the frame's submit and
    // counted until then, still beside them and the new ones (`ensureTaaTargets`; the pass's
    // analysis set is eleven targets of the render size and a ring of shading histories, which
    // the set's bytes do not count) —, never for a second set. Measured on this display: a sixteenth
    // is refused (the velocity target), an eighth held, a quarter fits a set made aside. (Not
    // `>> 3`: the bytes held pass 2 GiB, where a shift reads them as negative.)
    s.box.limit = s.ledger.bytes + Math.floor(s.ledger.bytes / 8)
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const asked: boolean[] = []
    await s.frames(3, (held) => asked.push(held))
    assert.equal(asked[0], false, 'drawn at once: nothing is made aside, nothing held')
    assert.equal(s.rt.gpu.allocatedSize[0], ASKED)
    assert.equal(s.ledger.refusal, undefined)
  } finally {
    await s.dispose()
  }
})

// A texture that comes while targets are made aside: its feedback variant is installed at the
// entry that swaps in a set made for the variant before it. The set swapped in has the target the
// pipelines in place write, or the resolve would bind none.
test('targets made aside under the old feedback variant take the target of the one installed since', async () => {
  const s = await session()
  try {
    assert.equal(s.rt.vis.writesFeedback, false, 'the quad wears no texture')
    const map = G.dataTexture(new Uint8Array(64), 4, 4)
    await appendWebgpuTexture(s.rt, map, 'color')
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const followed: boolean[] = []
    const follows = () => followed.push(!!s.rt.gpu.feedbackTexture === s.rt.vis.writesFeedback)
    // Asked aside, and the variant asked; both answered before the next entry.
    await s.frames(1, follows)
    await new Promise((settle) => setTimeout(settle))
    await s.frames(2, follows)
    assert.equal(s.rt.vis.writesFeedback, true, 'the variant that writes it is installed')
    assert.equal(s.rt.gpu.allocatedSize[0], ASKED, 'the targets made aside are in place')
    assert.deepEqual(followed, [true, true, true], 'each frame drew with the target it writes')
  } finally {
    await s.dispose()
  }
})
