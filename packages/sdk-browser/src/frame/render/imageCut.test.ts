// A cold image cut at its heavy stages (`imageCut.ts`, `cutImage`): each part a command buffer of its
// own, all submitted once the image is whole, in the order they were opened, one submit each; an
// image that is not cold submits one command buffer, as it always did. Red at the base: `cutImage`,
// `imagePart` and `cutColdImage` do not exist there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { commitOnSubmit } from '../../gpu/core/frameRetire.ts'
import {
  abandonFrameEncoder,
  abandonPart,
  createImagePart,
  cutImage,
  imagePart,
  openFrameEncoder,
  submitColorCopy,
} from './encoder.ts'
import { nothingOpen, submitting } from './encoder.fixture.ts'
import { cutColdImage } from './imageCut.ts'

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

test('an image that is not cold is one command buffer, one submit, as before', () => {
  const { device, sent } = partsDevice()
  const { rt, settled, first } = openedFrame(device)
  // Every cut point of the image passes it by: no part is opened.
  for (let point = 0; point < 4; point++) assert.equal(cutColdImage(rt, device, first), first)
  assert.equal(imagePart(rt, first), first)
  submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
  assert.deepEqual(sent, ['part 0'])
  assert.deepEqual(settled, [true])
  assert.equal(nothingOpen(device), true)
})

test('a cold image leaves in its parts, one submit each, in the order they were opened, once it is whole', () => {
  const { device, sent } = partsDevice()
  const { rt, settled, first } = openedFrame(device)
  const committed: string[] = []
  commitOnSubmit(first, () => committed.push('geometry'))
  // Withheld: the view still loads, every cut point cuts.
  Object.assign(rt.run, { imageWithheld: true })
  const fields = cutColdImage(rt, device, first)
  commitOnSubmit(fields, () => committed.push('fields'))
  const shadows = cutImage(rt, device, fields)
  commitOnSubmit(shadows, () => committed.push('shadows'))
  const last = cutImage(rt, device, shadows)
  commitOnSubmit(last, () => committed.push('lighting'))
  assert.equal(rt.timing.frameEncoder, last, 'the frame names its last part')
  for (const part of [first, fields, shadows, last])
    assert.equal(imagePart(rt, part), last, 'every part goes on in the last')
  assert.deepEqual(sent, [], 'nothing leaves before the image is whole')
  submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
  assert.deepEqual(sent, ['part 0', 'part 1', 'part 2', 'part 3'])
  assert.deepEqual(committed, ['geometry', 'fields', 'shadows', 'lighting'])
  assert.deepEqual(settled, [true], 'the selection of the first part left')
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.equal(nothingOpen(device), true)
})

test('a part the queue does not take stops the image there: the parts after it never leave, all are settled', () => {
  // The queue refuses the second submit alone: what it would take after is never asked.
  const { device, sent } = partsDevice([1])
  const { rt, settled, first } = openedFrame(device)
  const committed: string[] = []
  commitOnSubmit(first, () => committed.push('geometry'))
  const second = cutImage(rt, device, first)
  commitOnSubmit(second, () => committed.push('fields'))
  const third = cutImage(rt, device, second)
  commitOnSubmit(third, () => committed.push('shadows'))
  const last = cutImage(rt, device, third)
  commitOnSubmit(last, () => committed.push('lighting'))
  submitColorCopy(rt, device, imagePart(rt, first), 1, 1, true)
  assert.deepEqual(sent, ['part 0'])
  assert.deepEqual(committed, ['geometry'], 'only the part the queue took commits')
  assert.deepEqual(settled, [false])
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.equal(nothingOpen(device), true)
})

test('an image abandoned after its cuts drops every part: none leaves, none stays open', () => {
  const { device, sent } = partsDevice()
  const { rt, settled, first } = openedFrame(device)
  cutImage(rt, device, cutImage(rt, device, first))
  abandonFrameEncoder(rt)
  assert.deepEqual(sent, [])
  assert.deepEqual(settled, [false])
  assert.equal(nothingOpen(device), true)
})

test('an encoder that is not the frame’s is never cut', () => {
  const { device, sent } = partsDevice()
  const rt = submitting(device)
  const aside = createImagePart(rt, device)
  assert.equal(cutImage(rt, device, aside), aside)
  Object.assign(rt.run, { imageWithheld: true })
  assert.equal(cutColdImage(rt, device, aside), aside)
  assert.equal(rt.timing.frameEncoder, undefined)
  abandonPart(rt, aside)
  assert.deepEqual(sent, [])
  assert.equal(nothingOpen(device), true)
})

/** A shadow plan that draws two maps. */
const DRAWS = { overflow: false, projectionCount: 2 }

/** Whether a frame is cut at a cut point (`cutColdImage`) in a world of the withheld image, the
 *  shadows' cache and the image's shadow plan (`null`: none yet, before the light lists make it). */
function cutsIn(
  withheld: boolean,
  cache?: { cacheEnabled: boolean; prevFrame: object | null },
  plan: { overflow: boolean; projectionCount: number } | null = DRAWS,
) {
  const { device } = partsDevice()
  const rt = submitting(device)
  Object.assign(rt.run, { imageWithheld: withheld })
  Object.assign(rt.lights, { vsm: cache && { state: { cache }, plan: plan ?? undefined } })
  const first = openFrameEncoder(rt, device)
  const cut = cutColdImage(rt, device, first) !== first
  abandonFrameEncoder(rt)
  return cut
}

test('an image is cold while it is withheld, or while its shadow plan fills a cache that holds no frame', () => {
  assert.equal(cutsIn(true), true, 'withheld: the view still loads')
  assert.equal(cutsIn(false), false, 'no shadow maps')
  const empty = { cacheEnabled: true, prevFrame: null }
  assert.equal(cutsIn(false, empty), true, 'the first fill of the shadow pages')
  assert.equal(cutsIn(false, empty, null), false, 'before the image plans them')
  const held = { cacheEnabled: true, prevFrame: { mapCount: 3, sunBase: 0 } }
  assert.equal(cutsIn(false, held), false, 'a cache that holds a frame: settled')
  const off = { cacheEnabled: false, prevFrame: null }
  assert.equal(cutsIn(false, off), false, 'no cache: every image alike')
  const overflowed = { overflow: true, projectionCount: 2 }
  assert.equal(cutsIn(false, empty, overflowed), false, 'an overflow keeps no frame')
  const none = { overflow: false, projectionCount: 0 }
  assert.equal(cutsIn(false, empty, none), false, 'a plan that draws no map')
})

test('a cold image is cut before the distance fields and after them, the cards and the shadow maps, and submitted from its last part', () => {
  const lights = readFileSync(new URL('./encodeLights.ts', import.meta.url), 'utf8')
  const direct = lights.slice(lights.indexOf('export function encodeDirectLights'))
  const at = (from: number, text: string) => direct.indexOf(text, from)
  const cut = 'encoder = cutColdImage(rt, device, encoder)'
  const before = at(0, cut),
    fields = at(0, 'encodeDistanceFields('),
    afterFields = at(fields, cut),
    cards = at(0, 'encodeSurfaceCache('),
    afterCards = at(cards, cut),
    shadows = at(0, 'encodeVsmFrame('),
    afterShadows = at(shadows, cut),
    lit = at(0, 'lightSurfaceCards(')
  assert.ok(before >= 0 && before < fields, 'the geometry leaves alone')
  assert.ok(afterFields > fields && afterFields < cards, 'the fields leave alone')
  assert.ok(afterCards > cards && afterCards < shadows, 'the cards leave with the air and lists')
  assert.ok(afterShadows > shadows && afterShadows < lit, 'the shadow maps leave alone')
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
