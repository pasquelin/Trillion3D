// The suns' disks (`pagedShadow.projection.disks`) soften a shadow the filtered read already draws: while their pass
// compiles, or where the device refuses it, every image keeps its shadows; a set made again waits for them only where a
// sun of a disk casts, at the settings asked. Red where the frames asked them as their own pipelines: every shadow went out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, turn } from '../../frame/slots/passSlot.fixture.ts'
import { PAGED_SHADOW_SUN_DISKS_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { rootSource } from '../../placement/hidden.ts'
import { shadowsLanded } from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  firstImageDrawnOff,
  shadowed,
  shadowedWorld,
  type Session,
} from './shadowedWorld.fixture.ts'
import { levelThree } from './shadowsSetMove.fixture.ts'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

const ofDisks = (label = '') => label.startsWith(PAGED_SHADOW_SUN_DISKS_PASS)

/** Draws image `at` of `session`, its shadows on it. */
async function shadowedImage(session: Session, at: number) {
  session.backend.render(cameraAt(0.12 + at * 0.02, 5))
  await turn()
  assert.equal(shadowed(session), true, `image ${at} shadowed`)
}

/** Images of `session` until another set than `held` stands, each shadowed. */
async function untilMade(session: Session, held: object) {
  const made = () => session.rt.lights.pagedShadow !== held
  await stepUntil(made, 50, shadowedImage, session, 9)
  assert.ok(made(), 'the set made again')
}

/** The compiles of the suns' disks of `session` refused from now on; the labels of every compile asked. */
function disksRefused({ gpu }: Session) {
  const { device } = gpu
  const asked: string[] = []
  const compile = device.createComputePipelineAsync
  device.createComputePipelineAsync = async (descriptor) => {
    asked.push(descriptor.label ?? '')
    if (ofDisks(descriptor.label)) throw new Error('refused')
    return compile.call(device, descriptor)
  }
  return asked
}

test('the suns’ rays turned on with a setting that makes the set again: no shadow goes out for the disks nobody asked', async (t) => {
  const before = { shadowPrefilteredDistant: false }
  const { session, held, hold, land } = await levelThree(t, before, ofDisks)
  hold()
  Object.assign(session.rt.context, {
    shadowPrefilteredDistant: true,
    shadowRayCountDirectional: 1,
  })
  for (let at = 0; at < 3; at++) await shadowedImage(session, at)
  land()
  await untilMade(session, held)
  for (let at = 3; at < 7; at++) await shadowedImage(session, at)
})

test('classic maps made virtual while a count of the mask waits: the disks are waited for, no shadow goes out', async (t) => {
  const before = { shadowVirtualEnable: false }
  const { session, held, hold, land, landApart } = await levelThree(t, before, ofDisks)
  const { rt } = session
  hold()
  Object.assign(rt.context, { shadowOnePassProjectionMaxLightsPerPixel: 8 })
  await shadowedImage(session, 0)
  Object.assign(rt.context, { shadowVirtualEnable: true })
  for (let at = 1; at < 3; at++) await shadowedImage(session, at)
  land()
  for (let at = 3; at < 8; at++) {
    await shadowedImage(session, at)
    assert.ok(rt.lights.pagedShadow === held, `image ${at}: the disks not compiled`)
  }
  landApart()
  await untilMade(session, held)
  for (let at = 8; at < 11; at++) await shadowedImage(session, at)
})

test('a set made again whose suns’ disks are refused takes its place, shadowed', async (t) => {
  const { session, held } = await levelThree(t, { shadowPrefilteredDistant: false })
  const asked = disksRefused(session)
  Object.assign(session.rt.context, { shadowPrefilteredDistant: true })
  await untilMade(session, held)
  assert.ok(asked.some(ofDisks), 'the disks asked')
  for (let at = 0; at < 3; at++) await shadowedImage(session, at)
})

for (const angularRadius of [undefined, 0])
  test(`a sun of ${angularRadius === 0 ? 'no disk asks none' : 'a disk the device refuses'}: its shadows land`, async (t) => {
    const world = shadowedWorld(t)
    const { session, land } = await firstImageDrawnOff(world)
    land()
    const { store } = session.rt.lights
    if (angularRadius === 0) store.light(store.ids[0]!)!.angularRadius = 0
    const asked = disksRefused(session)
    world.modules.page.set('shadows', true)
    session.backend.render(cameraAt(0.1, 5))
    await stepUntil(() => world.served.demand.arrived, 2000, turn)
    await draw(session.backend, 1)
    await stepUntil(() => shadowsLanded(session.rt.lights), 200, turn)
    assert.equal(shadowsLanded(session.rt.lights), true)
    assert.equal(asked.some(ofDisks), angularRadius !== 0)
    await draw(session.backend, 2)
    for (let at = 0; at < 3; at++) await shadowedImage(session, at)
  })

/** Draws image `at` of `session`: the pipeline that read the suns' disks, by its constants (`none` where they were not read), and
 *  whether the suns held a first-person clipmap. */
async function disksRead(session: Session, at: number) {
  const { rt, gpu } = session
  const passes = gpu.computePasses.length
  await shadowedImage(session, at)
  const bound = gpu.computePasses
    .slice(passes)
    .flatMap(({ commands }) => commandArgs(commands, 'setPipeline'))
    .map(([pipeline]) => pipeline as GPUProgrammableStage)
    .find(({ entryPoint }) => entryPoint === 'pagedShadowProjectSunDisks')
  return {
    disks: bound ? (bound.constants?.PAGED_SHADOW_FIRST_PERSON === 0 ? 'plain' : 'whole') : 'none',
    firstPerson: rt.lights.pagedShadow!.state.maps.firstPerson!.active,
  }
}

/** Every object of `session` made one that stands for a first-person one, or no more. */
function standIns({ rt }: Session, stands: boolean) {
  rt.layout.selectionRoots.forEach((root, rank) => {
    rootSource(root)!.firstPersonWorldSpaceRepresentation = stands
    rt.lights.mobility.touch(rank)
  })
}

const PLAIN = { disks: 'plain', firstPerson: false }
const WHOLE = { disks: 'whole', firstPerson: true }

test('a first-person object that enters in play: no penumbra goes out, its clipmap taken once the disks beside it are compiled', async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  assert.deepEqual(await disksRead(session, 0), PLAIN)
  hold()
  standIns(session, true)
  for (let at = 1; at < 4; at++) assert.deepEqual(await disksRead(session, at), PLAIN, `${at}`)
  land()
  await turn()
  assert.deepEqual(await disksRead(session, 4), WHOLE, 'landed')
  // Gone, then back: both programs are kept.
  standIns(session, false)
  assert.deepEqual(await disksRead(session, 5), PLAIN, 'gone')
  standIns(session, true)
  assert.deepEqual(await disksRead(session, 6), WHOLE, 'back')
  assert.equal(session.rt.lights.pagedShadow, held)
})

test('a first-person object whose disks the device refuses keeps its shadow', async (t) => {
  const { session } = await levelThree(t)
  const asked = disksRefused(session)
  standIns(session, true)
  await disksRead(session, 0)
  await turn()
  assert.deepEqual(await disksRead(session, 1), { disks: 'none', firstPerson: true })
  assert.ok(asked.some(ofDisks), 'the disks asked')
})

test('a set made again while a first-person object stands waits for the disks it reads: no image without them', async (t) => {
  const { session, held } = await levelThree(t, { shadowPrefilteredDistant: false })
  standIns(session, true)
  await disksRead(session, 0)
  await turn()
  assert.deepEqual(await disksRead(session, 1), WHOLE)
  Object.assign(session.rt.context, { shadowPrefilteredDistant: true })
  for (let at = 2; at < 12; at++) assert.deepEqual(await disksRead(session, at), WHOLE, `${at}`)
  assert.notEqual(session.rt.lights.pagedShadow, held, 'the set made again')
})
