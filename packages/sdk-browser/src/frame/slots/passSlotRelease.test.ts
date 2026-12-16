// A module behind a row of the pass slots stopped (`releasePassSlot`, reached outside any frame by
// `Engine.releasePassSlot`): what the row's code gave back and retired is destroyed at once, held
// back only where an encoder still open may name it, so a page that draws no more, or starts the
// module again before its next image, keeps none of it alive nor counted; a session closing gives
// back what every arrived code holds of it, in one step of the close, every row asked whatever
// another threw; and every turn of the word draws the views again, held or not — the code never
// arrived, refused or holding nothing —, since a still image's predicates read the row's word, while
// a session told as it opens with the module off (`mark` false) writes no setting where none was
// held. Any row's code: a stand-in served under the occlusion's family (and the decals', a row after
// it).
import test from 'node:test'
import assert from 'node:assert/strict'
import { openEncoder, retire } from '../../gpu/core/frameRetire.ts'
import { settingsRevision, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { PassSlotCode } from './passSlot.ts'
import { passSlotEngine, releaseSlotsHeld } from './run.ts'
import { servedFamily, servedOcclusion } from './passSlot.fixture.ts'

/** A row's stand-in code whose release runs `released` and says whether it held something. */
const standIn = (released: () => boolean): PassSlotCode => ({
  release: released,
})

test("a stop destroys at once what the row's code retired, but what an open encoder may name", async () => {
  const device = {} as GPUDevice
  const rt = { gpu: { device }, context: {} } as unknown as WebgpuPagesRuntime
  const destroyed: string[] = []
  let gives = (): boolean => false
  const served = servedOcclusion(async () => ({ passSlot: standIn(() => gives()) }))
  served.open()
  try {
    await served.demand.load()
    assert.equal(
      passSlotEngine(rt).releasePassSlot('ambientOcclusion'),
      false,
      'nothing held: nothing to do',
    )
    gives = () => (retire(device, { destroy: () => void destroyed.push('first') }), true)
    assert.equal(passSlotEngine(rt).releasePassSlot('ambientOcclusion'), true)
    assert.deepEqual(destroyed, ['first'], 'destroyed at the stop itself, no image submitted')
    // An image still being encoded may name what the next stop retires: kept until it settles.
    openEncoder(device, () => ({}) as GPUCommandEncoder)
    gives = () => (retire(device, { destroy: () => void destroyed.push('second') }), true)
    passSlotEngine(rt).releasePassSlot('ambientOcclusion')
    assert.deepEqual(destroyed, ['first'])
  } finally {
    served.restore()
  }
})

/** A row's code that holds nothing of `rt`, naming it on `released` when asked to give it back. */
const releasing = (rt: WebgpuPagesRuntime, released: unknown[]) => async () => ({
  passSlot: standIn(() => (released.push(rt), false)),
})

test("a session's close asks every arrived row's code to give back what it holds of the session", async () => {
  const rt = { gpu: { device: {} }, context: {} } as unknown as WebgpuPagesRuntime
  const released: unknown[] = []
  const served = servedOcclusion(releasing(rt, released))
  served.open()
  try {
    releaseSlotsHeld(rt)
    assert.deepEqual(released, [], 'a code not arrived holds nothing: never asked')
    await served.demand.load()
    releaseSlotsHeld(rt)
    assert.deepEqual(released, [rt])
  } finally {
    served.restore()
  }
})

test("a row's release that throws at the close leaves no later row's holdings", async () => {
  const rt = { gpu: { device: {} }, context: {} } as unknown as WebgpuPagesRuntime
  const released: unknown[] = []
  const first = servedOcclusion(async () => ({
    passSlot: standIn(() => {
      throw new Error('the first row failed to give back')
    }),
  }))
  const later = servedFamily('decals', releasing(rt, released))
  first.open()
  later.open()
  try {
    await Promise.all([first.demand.load(), later.demand.load()])
    assert.throws(() => releaseSlotsHeld(rt), /the first row failed/, 'the error is still said')
    assert.deepEqual(released, [rt], 'the row after it gave back what it holds')
  } finally {
    first.restore()
    later.restore()
  }
})

test('a stop draws the views again where the code held nothing, and where it never arrived', async () => {
  const rt = { gpu: { device: {} }, context: trackSettings({}) } as unknown as WebgpuPagesRuntime
  const engine = passSlotEngine(rt)
  let written = settingsRevision(rt.context)
  assert.equal(engine.releasePassSlot('volumes'), false, 'its code never arrived: none held')
  assert.notEqual(settingsRevision(rt.context), written, 'the views drawn again all the same')
  const served = servedOcclusion(async () => ({ passSlot: standIn(() => false) }))
  served.open()
  try {
    await served.demand.load()
    written = settingsRevision(rt.context)
    assert.equal(engine.releasePassSlot('ambientOcclusion'), false, 'holding nothing')
    assert.notEqual(settingsRevision(rt.context), written, 'the views drawn again all the same')
  } finally {
    served.restore()
  }
})

test('a session told as it opens with the module off marks its views only where the code held some', async () => {
  const rt = { gpu: { device: {} }, context: trackSettings({}) } as unknown as WebgpuPagesRuntime
  const engine = passSlotEngine(rt)
  const written = settingsRevision(rt.context)
  assert.equal(engine.releasePassSlot('volumes', false), false, 'its code never arrived')
  const served = servedOcclusion(async () => ({ passSlot: standIn(() => false) }))
  served.open()
  try {
    await served.demand.load()
    assert.equal(engine.releasePassSlot('ambientOcclusion', false), false, 'holding nothing')
    assert.equal(settingsRevision(rt.context), written, 'no setting written at the opening')
  } finally {
    served.restore()
  }
  const holding = servedOcclusion(async () => ({ passSlot: standIn(() => true) }))
  holding.open()
  try {
    await holding.demand.load()
    assert.equal(engine.releasePassSlot('ambientOcclusion', false), true)
    assert.notEqual(settingsRevision(rt.context), written, 'held: the views drawn again')
  } finally {
    holding.restore()
  }
})
