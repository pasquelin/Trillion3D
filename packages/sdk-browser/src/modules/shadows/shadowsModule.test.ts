// The shadows module's word (`shadowsRun`, folded into `shadowsWanted` and the frame's one gate
// `shadowsOn`): off, no light takes a shadow and the row wants nothing — the image of
// `shadowQuality: 0`; before the first image the word alone decides, as the preparation waits for
// the code; after it, the shadows swap in only once the code landed the maps' programs, and a stop
// forgets them; a preparation whose view may draw a shadow lands them, any other session's code's
// ask lands them off the frame once they are made.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import {
  landShadows,
  shadowsAsked,
  shadowsLanded,
  shadowsOn,
  shadowsWanted,
  unlandShadows,
} from '../../lighting/shadows/vsm/frame/vsmGates.ts'
import { SHADOWS_SLOT, prepareReserveShadowPipelines } from './engine.ts'
import { createShadowsGate } from './world/engine.ts'
import { askShadowPrograms } from './life.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { prepareShadowPipelines } from '../../frame/prepare/lights.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A session as the gate reads it: its world's word, its shadow quality, its view's mode, its
 *  lights' state and its own handle of the device. */
function runtimeOf(drawn = true, shadowQuality = 3) {
  const shadowsGate = createShadowsGate()
  shadowsGate.drawn = drawn
  const device = {} as GPUDevice
  return {
    context: { shadowQuality, shadowsGate },
    run: { diagnostic: 'beauty' },
    lights: { pageLayout: {} },
    gpu: { device },
  } as unknown as WebgpuPagesRuntime
}

test('the module off: no light takes a shadow and the row wants no image, whatever the quality', () => {
  const off = runtimeOf(false)
  assert.equal(shadowsWanted(off), false)
  assert.equal(shadowsAsked(off), false)
  assert.equal(shadowsOn(off), false)
  assert.equal(SHADOWS_SLOT.wanted(off), false)
  const on = runtimeOf(true)
  assert.equal(shadowsOn(on), true, 'the module on: the quality decides')
  assert.equal(SHADOWS_SLOT.wanted(on), true)
  assert.equal(shadowsOn(runtimeOf(true, 0)), false, 'shadowQuality 0')
})

test("before the first image the word alone decides; after it, the maps' programs landed by the code", () => {
  const rt = runtimeOf()
  assert.equal(shadowsOn(rt), true, 'the preparation: the word, nothing landed')
  noteFirstImage(rt.gpu.device!)
  assert.equal(shadowsOn(rt), false, 'after the first image: nothing landed')
  landShadows(rt.lights)
  assert.equal(shadowsOn(rt), true, 'swapped in once they landed')
  assert.equal(shadowsOn(runtimeOf(false)), false, 'the module off')
  unlandShadows(rt.lights)
  assert.equal(shadowsOn(rt), false, 'a stop forgets them')
})

test("the code's ask asks none where the view draws no shadow; before the first image, a session its preparation did not land is landed off the frame", async () => {
  const raw = runtimeOf()
  ;(raw.run as { diagnostic: string }).diagnostic = 'clusters'
  askShadowPrograms(raw, raw.gpu.device!)
  assert.equal(shadowsLanded(raw.lights), false, 'a raw view asks none')
  const off = runtimeOf(false)
  askShadowPrograms(off, off.gpu.device!)
  assert.equal(shadowsLanded(off.lights), false, 'the module off asks none')
  // Opened with the module off, turned on while it loads: its preparation made no program.
  const rt = runtimeOf()
  Object.assign(rt.run, { gate: { resourcesChanged: () => {} } })
  askShadowPrograms(rt, rt.gpu.device!)
  assert.equal(shadowsLanded(rt.lights), false, 'not landed before its programs')
  await new Promise((done) => setImmediate(done))
  assert.equal(shadowsLanded(rt.lights), true, 'landed once they were made')
})

test("a preparation whose view may draw a shadow lands the maps' programs it made; one whose view draws none lands none", async () => {
  const served = servedFamily('shadows', async () => ({ passSlot: {}, prepareVsmPipelines: () => [] }))
  try {
    served.open()
    await served.demand.load()
    const raw = runtimeOf()
    ;(raw.run as { diagnostic: string }).diagnostic = 'clusters'
    await prepareShadowPipelines(raw, raw.gpu.device!)
    assert.equal(shadowsLanded(raw.lights), false, 'a raw view')
    const rt = runtimeOf()
    await prepareShadowPipelines(rt, rt.gpu.device!)
    assert.equal(shadowsLanded(rt.lights), true)
  } finally {
    served.restore()
  }
})

test("an ask after the first image whose programs cannot be listed lands all the same, off the frame, told once: the frames ask them where they are first used", async () => {
  const rt = runtimeOf()
  const told: number[] = []
  Object.assign(rt.run, { gate: { resourcesChanged: (cause: number) => told.push(cause) } })
  noteFirstImage(rt.gpu.device!)
  // A lights' state with no store: the list of the maps' programs throws, as a device without compute pipelines does.
  askShadowPrograms(rt, rt.gpu.device!)
  assert.equal(shadowsLanded(rt.lights), false, 'off the frame')
  await new Promise((done) => setImmediate(done))
  assert.equal(shadowsLanded(rt.lights), true)
  assert.deepEqual(told, [CAUSE.programLanded])
})

test("a session closed while its preparation waited for the shadows' code compiles none of the maps' programs", async () => {
  const asked: string[] = []
  const served = servedFamily('shadows', async () => ({
    passSlot: {},
    prepareVsmPipelines: () => (asked.push('maps'), []),
    prepareReserveVsmPipelines: () => (asked.push('reserve'), []),
  }))
  try {
    const rt = runtimeOf()
    const closing = new AbortController()
    Object.assign(rt, { signal: closing.signal })
    const reserve = prepareReserveShadowPipelines(rt, rt.gpu.device!)
    closing.abort(new Error('SESSION_CLOSED'))
    served.open()
    await served.demand.load()
    await reserve
    // The code arrived, the session closed: its step resumes after the wait.
    await prepareShadowPipelines(rt, rt.gpu.device!)
    assert.deepEqual(asked, [], 'nothing compiled')
  } finally {
    served.restore()
  }
})

/** A session as the gate reads it whose preparation made no page group: `null` the page group not
 *  decided yet, else the reason it was refused. */
function pageGroupOf(reason: string | null) {
  const rt = runtimeOf()
  Object.assign(rt, { lights: { shadowReason: reason } })
  Object.assign(rt.run, { gate: { resourcesChanged: () => {} } })
  return rt
}

test("the code's ask waits for the page group's decision; a page group refused lands with no map, as the preparation lands it", async () => {
  const undecided = pageGroupOf(null)
  askShadowPrograms(undecided, undecided.gpu.device!)
  await new Promise((done) => setImmediate(done))
  assert.equal(shadowsLanded(undecided.lights), false, 'nothing landed before the preparation decides')
  const refused = pageGroupOf('shadow raster unavailable: refused')
  askShadowPrograms(refused, refused.gpu.device!)
  await new Promise((done) => setImmediate(done))
  assert.equal(shadowsLanded(refused.lights), true, 'the ask lands it with no map')
  const served = servedFamily('shadows', async () => ({ passSlot: {}, prepareVsmPipelines: () => [] }))
  try {
    served.open()
    await served.demand.load()
    const prepared = pageGroupOf('shadow raster unavailable: refused')
    await prepareShadowPipelines(prepared, prepared.gpu.device!)
    assert.equal(shadowsLanded(prepared.lights), true, 'the preparation lands it the same way')
  } finally {
    served.restore()
  }
})
