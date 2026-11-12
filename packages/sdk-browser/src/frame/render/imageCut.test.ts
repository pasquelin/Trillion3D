// An image cut at its fills (`imageCut.ts`, `cutImage`): each part a command buffer of its own, all
// submitted once the image is whole, in the order they were opened, one submit each, and counted
// (`FrameMetrics.imagesCut`, `imageCutParts`); an image that fills nothing — its view still loading
// or not — submits one command buffer, as it always did. Red at the base: `cutAtFill`, `shadowsFill`
// and the counts do not exist there, and a view still loading was cut at every point whatever it drew.
// The shadows fill per view: a view's first image beside another that kept a frame is cut too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { commitOnSubmit } from '../../gpu/core/frameRetire.ts'
import { VsmCacheManager } from '../../lighting/shadows/vsm/cacheManager.ts'
import {
  abandonFrameEncoder,
  abandonPart,
  createImagePart,
  imagePart,
  openFrameEncoder,
  submitColorCopy,
} from './encoder.ts'
import { nothingOpen, submitting } from './encoder.fixture.ts'
import { cutAtFill, shadowsFill } from './imageCut.ts'
import { heldFrame } from '../loop/holdMetrics.fixture.ts'
import { metricsOf } from '../io/metrics.ts'

/** A device whose encoders are named by the order they were made (`part 0`, `part 1`, …) and whose
 *  queue takes every submit but the attempts `refused` names (counted from 0), listing each it took
 *  by the buffers it held (`sent`). */
function partsDevice(refused: readonly number[] = []) {
  const sent: string[] = []
  let made = 0,
    asked = 0,
    submits = 0
  const device = {
    createCommandEncoder: () => {
      const id = `part ${made++}`
      return { finish: () => ({ id }) } as unknown as GPUCommandEncoder
    },
    queue: {
      get submits() {
        return submits
      },
      submit: (buffers: readonly { id: string }[]) => {
        if (refused.includes(asked++)) return
        submits++
        sent.push(buffers.map(({ id }) => id).join(' + '))
      },
    },
  } as unknown as GPUDevice
  return { device, sent }
}

/** The frame's encoder opened with a selection riding in it, its settles listed in `settled`. */
function openedFrame(device: GPUDevice) {
  const rt = submitting(device)
  const settled: boolean[] = []
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  return { rt, settled, first: openFrameEncoder(rt, device) }
}

/** The images the run counts cut, and their parts the queue took. */
const counted = ({ run }: ReturnType<typeof submitting>) => [run.imagesCut, run.imageCutParts]

/** An image cut at its three edges of a fill — after the field, before and after the shadow maps —,
 *  each part marked by what it commits once submitted (`committed`). */
function cutAtEveryFill(rt: ReturnType<typeof submitting>, device: GPUDevice) {
  const committed: string[] = []
  const first = rt.timing.frameEncoder!
  commitOnSubmit(first, () => committed.push('geometry and field'))
  const lists = cutAtFill(rt, device, first, true)
  commitOnSubmit(lists, () => committed.push('lists and cards'))
  const shadows = cutAtFill(rt, device, lists, true)
  commitOnSubmit(shadows, () => committed.push('shadow maps'))
  const last = cutAtFill(rt, device, shadows, true)
  commitOnSubmit(last, () => committed.push('lighting'))
  return { committed, parts: [first, lists, shadows, last], last }
}

test('an image that fills nothing is one command buffer, one submit, as before — its view still loading too', () => {
  for (const imageWithheld of [false, true]) {
    const { device, sent } = partsDevice()
    const { rt, settled, first } = openedFrame(device)
    Object.assign(rt.run, { imageWithheld })
    // Every edge of a fill passes it by: no part is opened.
    for (let edge = 0; edge < 3; edge++) assert.equal(cutAtFill(rt, device, first, false), first)
    assert.equal(imagePart(rt, first), first)
    submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
    assert.deepEqual(sent, ['part 0'])
    assert.deepEqual(settled, [true])
    assert.deepEqual(counted(rt), [0, 0], 'nothing cut')
    assert.equal(nothingOpen(device), true)
  }
})

test('an image cut at its fills leaves in its parts, one submit each, in the order they were opened, once it is whole', () => {
  const { device, sent } = partsDevice()
  const { rt, settled, first } = openedFrame(device)
  const { committed, parts, last } = cutAtEveryFill(rt, device)
  assert.equal(rt.timing.frameEncoder, last, 'the frame names its last part')
  for (const part of parts)
    assert.equal(imagePart(rt, part), last, 'every part goes on in the last')
  assert.deepEqual(sent, [], 'nothing leaves before the image is whole')
  submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
  assert.deepEqual(sent, ['part 0', 'part 1', 'part 2', 'part 3'])
  assert.deepEqual(committed, ['geometry and field', 'lists and cards', 'shadow maps', 'lighting'])
  assert.deepEqual(settled, [true], 'the selection of the first part left')
  assert.deepEqual(counted(rt), [1, 4], 'one image cut, four parts')
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.equal(nothingOpen(device), true)
})

test('a part the queue does not take stops the image there: the parts after it never leave, all are settled', () => {
  // The queue refuses the second submit alone: what it would take after is never asked.
  const { device, sent } = partsDevice([1])
  const { rt, settled, first } = openedFrame(device)
  const { committed } = cutAtEveryFill(rt, device)
  submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
  assert.deepEqual(sent, ['part 0'])
  assert.deepEqual(committed, ['geometry and field'], 'only the part the queue took commits')
  assert.deepEqual(settled, [false])
  assert.deepEqual(counted(rt), [1, 1], 'the image counts the one part the queue took')
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.equal(nothingOpen(device), true)
})

test('a cut image whose first part the queue does not take counts nothing', () => {
  const { device, sent } = partsDevice([0])
  const { rt, first } = openedFrame(device)
  cutAtEveryFill(rt, device)
  submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
  assert.deepEqual(sent, [])
  assert.deepEqual(counted(rt), [0, 0])
  assert.equal(nothingOpen(device), true)
})

test('the images cut and their parts are the frame’s metrics, as the run counts them', () => {
  const { rt } = heldFrame()
  Object.assign(rt.run, { imagesCut: 2, imageCutParts: 7 })
  const metrics = metricsOf(rt)
  assert.deepEqual([metrics.imagesCut, metrics.imageCutParts], [2, 7])
})

test('an image abandoned after its cuts drops every part: none leaves, none stays open, none counts', () => {
  const { device, sent } = partsDevice()
  const { rt, settled } = openedFrame(device)
  cutAtEveryFill(rt, device)
  abandonFrameEncoder(rt)
  assert.deepEqual(sent, [])
  assert.deepEqual(settled, [false])
  assert.deepEqual(counted(rt), [0, 0])
  assert.equal(nothingOpen(device), true)
})

test('an encoder that is not the frame’s is never cut', () => {
  const { device, sent } = partsDevice()
  const rt = submitting(device)
  const aside = createImagePart(rt, device)
  assert.equal(cutAtFill(rt, device, aside, true), aside)
  assert.equal(rt.timing.frameEncoder, undefined)
  abandonPart(rt, aside)
  assert.deepEqual(sent, [])
  assert.equal(nothingOpen(device), true)
})

/** A shadow plan that draws two maps, and the frame it keeps. */
const DRAWS = { overflow: false, projectionCount: 2 }
const KEPT = { mapCount: 2, sunBase: 0 }

/** A shadows' cache in which each view of `kept` kept a frame in turn (`keepFrameForNext`), then
 *  the frame of `view` set up (`beginFrame`); `cacheEnabled` false, a cache turned off. */
function cacheOf(kept: readonly string[], view = '', cacheEnabled = true) {
  const cache = new VsmCacheManager({ cacheEnabled })
  for (const one of kept) {
    cache.beginFrame(cache.frameStamp + 1, one)
    cache.keepFrameForNext(KEPT)
  }
  cache.beginFrame(cache.frameStamp + 1, view)
  return cache
}

/** Whether the shadow maps of `view` fill (`shadowsFill`) in a world of the shadows' `cache` and
 *  the image's shadow plan (`null`: none yet, before the light lists make it); no cache, no shadow
 *  maps. */
function fills(
  cache?: VsmCacheManager,
  plan: { overflow: boolean; projectionCount: number } | null = DRAWS,
  view = '',
) {
  const vsm = cache && { state: { cache }, plan: plan ?? undefined }
  return shadowsFill(vsm as unknown as Parameters<typeof shadowsFill>[0], view)
}

test('the shadow maps fill while their plan draws maps into a cache that holds no frame of the view', () => {
  assert.equal(fills(), false, 'no shadow maps')
  assert.equal(fills(cacheOf([])), true, 'the first fill of the shadow pages')
  assert.equal(fills(cacheOf([]), null), false, 'before the image plans them')
  const held = cacheOf([''])
  assert.equal(fills(held), false, 'a view that kept a frame: a turning sun redraws its own maps')
  assert.equal(fills(cacheOf([], '', false)), false, 'no cache: every image alike')
  const overflowed = { overflow: true, projectionCount: 2 }
  assert.equal(fills(cacheOf([]), overflowed), false, 'an overflow keeps no frame')
  const none = { overflow: false, projectionCount: 0 }
  assert.equal(fills(cacheOf([]), none), false, 'a plan that draws no map')
  const beside = cacheOf(['view1'])
  assert.equal(fills(beside), true, "another view's frame holds none of this view's own clipmaps")
})

/** The images of `views` drawn in turn as the engine draws their shadows: the plan set up for the
 *  view (`beginFrame`), the image cut on either side of the maps where they fill (`shadowsFill`,
 *  `cutAtFill`), submitted, then the frame end kept (`keepFrameForNext`). The run's images cut. */
function drawViews(
  rt: ReturnType<typeof submitting>,
  device: GPUDevice,
  cache: VsmCacheManager,
  views: readonly string[],
) {
  const vsm = { state: { cache }, plan: DRAWS } as unknown as Parameters<typeof shadowsFill>[0]
  for (const view of views) {
    cache.beginFrame(cache.frameStamp + 1, view)
    const first = openFrameEncoder(rt, device)
    const filling = shadowsFill(vsm, view)
    cutAtFill(rt, device, cutAtFill(rt, device, first, filling), filling)
    submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
    cache.keepFrameForNext(KEPT)
  }
  return rt.run.imagesCut
}

/** The mirrored view first, then the main one, as a page with a mirror draws them every frame. */
const MIRROR_THEN_MAIN = ['view1', '']

test("a view's first image is cut at its shadow fill though another view kept a frame before it, and each view once again once the cache begins again", () => {
  const { device, sent } = partsDevice()
  const rt = submitting(device)
  const cache = new VsmCacheManager()
  assert.equal(drawViews(rt, device, cache, MIRROR_THEN_MAIN), 2, 'the mirror and the main view')
  assert.equal(sent.length, 6, 'three parts each')
  assert.equal(drawViews(rt, device, cache, MIRROR_THEN_MAIN), 2, 'both settled: none cut')
  cache.invalidate()
  assert.equal(drawViews(rt, device, cache, MIRROR_THEN_MAIN), 4, 'the cache began again: both')
  assert.equal(drawViews(rt, device, cache, MIRROR_THEN_MAIN), 4)
  assert.equal(nothingOpen(device), true)
})

test('a settled pair of views cuts no image: one submit an image, as before the cut', () => {
  const { device, sent } = partsDevice()
  const cache = new VsmCacheManager()
  drawViews(submitting(device), device, cache, MIRROR_THEN_MAIN)
  sent.length = 0
  const rt = submitting(device)
  for (let frame = 0; frame < 3; frame++) drawViews(rt, device, cache, MIRROR_THEN_MAIN)
  assert.deepEqual([rt.run.imagesCut, rt.run.imageCutParts], [0, 0], 'no image cut')
  assert.equal(sent.length, 6, 'one submit an image')
})

test('a field composited whole ends its part, shadow maps that fill are cut on either side, and the image leaves from its last part', () => {
  const lights = readFileSync(new URL('./encodeLights.ts', import.meta.url), 'utf8')
  const direct = lights.slice(lights.indexOf('export function encodeDirectLights'))
  const at = (from: number, text: string) => direct.indexOf(text, from)
  const filling = 'encoder = cutAtFill(rt, device, encoder, filling)'
  const fields = at(0, 'const whole = encodeDistanceFields('),
    afterFields = at(0, 'encoder = cutAtFill(rt, device, encoder, whole)'),
    lists = at(0, 'encodeLightLists('),
    cards = at(0, 'encodeSurfaceCache('),
    planRead = at(0, 'const filling = lit && shadowsFill(lights.vsm, rt.views.active.id)'),
    shadows = at(0, 'encodeVsmFrame('),
    before = at(planRead, filling),
    after = at(shadows, filling),
    lit = at(0, 'lightSurfaceCards(')
  assert.ok(fields >= 0 && afterFields > fields, 'the field’s fill ends its part')
  assert.ok(afterFields < lists, 'before the light lists')
  assert.ok(planRead > lists && planRead > cards, 'the plan read once made, after the cards')
  assert.ok(before > planRead && before < shadows, 'the part closes before the maps')
  assert.ok(after > shadows && after < lit, 'and after them')
  assert.equal(direct.split('cutAtFill(').length - 1, 3, 'no other cut')
  const rule = readFileSync(new URL('./imageCut.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(rule, /imageWithheld/, 'the view’s state cuts nothing')
  const surface = readFileSync(new URL('./surfaceLighting.ts', import.meta.url), 'utf8')
  assert.match(
    surface,
    /encodeDirectLights\([^)]*\)\n[^\n]*\n\s*encoder = imagePart\(rt, encoder\)/,
  )
  assert.match(surface, /prepareLighting\([^)]*\)\n[^\n]*\n\s*encoder = imagePart\(rt, encoder\)/)
  for (const caller of ['./encodeVis.ts', './encodeVisSetup.ts']) {
    const source = readFileSync(new URL(caller, import.meta.url), 'utf8')
    assert.match(source, /submitColorCopy\(rt, device, imagePart\(rt, encoder\),/, caller)
  }
})
