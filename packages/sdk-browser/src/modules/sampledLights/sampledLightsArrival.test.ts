// The sampled lighting's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family
// served by the test behind a gate: a session that wants it from its opening ends its preparation once
// the code arrived, its first images drawn with it; a view that comes to want it later draws on
// without it, no frame held, its lights walked — the lit contract's cut off — and lights with it from
// an image after the code lit a pass, never an image with the cut on and the sampled light absent; a
// code refused keeps the view drawing, told once per round; a view that never wants it never loads
// it; and its stop gives back what it holds of every view, so the first image after a start reads
// nothing of before the stop. The world's gate on its sessions (`createSampledLightsGate`) is written as the
// module's hooks write it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  directLightResources,
  heldDirectLightResources,
} from '../../frame/prepare/contractLight.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import {
  draw,
  litSession,
  preparationWaiting,
  readWaitsForCode,
  refusedRound,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { pipelineLabel } from '../../lighting/deferred/compileLedger.ts'
import { loadSampledLightsCode } from './kit.fixture.ts'
import { findRecord } from './release.ts'
import { createSampledLightsGate } from './world/engine.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'sampledLights code'

/** A lit session under the sun, the directional lights sampled too (with a sun alone and the
 *  directional lights left out, the sampled lighting lights nothing), the world's gate on it shut. */
function sampledSession() {
  const gate = createSampledLightsGate()
  const session = litSession({ sampledLightsDirectional: true, sampledLightsGate: gate })
  return { ...session, gate, sampled: () => session.passes('Trillion3D sampled') }
}

/** The lit pass's key and resources as the last image left them: its cut on only where the light
 *  the sampled lighting left is there to bind. */
function assertNoCutWithoutLight() {
  const resources = heldDirectLightResources()
  assert.ok(!resources.sampled || resources.sampledLight !== undefined, 'the cut on, no light left')
}

test('a session that wants the sampled lighting ends its preparation once its code arrived, and draws it', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  const session = sampledSession()
  session.gate.drawn = true
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await draw(session.backend, 3)
    assert.ok(session.sampled() > 0, 'the sampled lighting is drawn')
    assert.equal(heldDirectLightResources().sampled, true, 'the local lights left to it')
    assertNoCutWithoutLight()
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that comes to want it draws on without it, its lights walked, and lights with it once the code lit a pass', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  const session = sampledSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0, 'the gate shut: nothing fetched')
    session.gate.drawn = true
    await readWaitsForCode(session, served, CODE, () => {
      assert.equal(heldDirectLightResources().sampled, false, 'its code absent: the lights walked')
      assert.equal(session.sampled(), 0, 'drawn without it while it is on its way')
    })
    for (let image = 0; image < 3; image++) {
      session.backend.render(cameraAt(0.2 + image * 0.02, 5))
      await session.backend.flush()
      assertNoCutWithoutLight()
    }
    assert.ok(session.sampled() > 0, 'the image read is drawn with it')
    assert.equal(heldDirectLightResources().sampled, true, 'the local lights left to it')
  } finally {
    session.close()
    served.restore()
  }
})

// Fails where the lit pass took the sampled cuts from the last image: the first image a lighting
// that was ready could not light bound the program that adds its light, over the black stand-in.
// Its local lights walked instead, by a lit program: the image is never drawn unlit either.
test('an image the sampled lighting could not light walks its local lights, never draws them black', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const session = sampledSession()
  session.gate.drawn = true
  const { rt, backend } = session
  try {
    await backend.prepare()
    await draw(backend, 3)
    const deferred = rt.gpu.deferred!
    // What each draw of the lit image binds: a lit program, its cut, and the light the image left.
    const drawn: { lit: boolean; cut: boolean; light: boolean }[] = []
    const light = deferred.light
    deferred.light = (...args) => {
      const program = deferred.litProgram
      const left = heldDirectLightResources().sampledLight !== undefined
      drawn.push({ lit: !!program, cut: !!program?.hair.key.sampled, light: left })
      return light(...args)
    }
    // The light power's pass makes no ratios for one image, as while its kernel compiles: the
    // sampled lighting, ready the image before, lights nothing that image.
    const { power } = findRecord(rt.gpu, rt.gpu.device!)!.power!
    const measure = power.encode
    let skip = true
    power.encode = (...args) => (skip ? ((skip = false), undefined) : measure.apply(power, args))
    backend.render(cameraAt(0.3, 5))
    await backend.flush()
    assert.equal(skip, false, 'the image ran the light power pass')
    const [unlit] = drawn
    assert.deepEqual(unlit, { lit: true, cut: false, light: false }, 'its local lights walked')
    await draw(backend, 3)
    assert.ok(
      drawn.every(({ cut, light }) => !cut || light),
      'no image binds the cut without the light',
    )
    assert.ok(drawn.at(-1)!.cut, 'lit with it again once it lights an image')
  } finally {
    session.close()
    served.restore()
  }
})

// Fails where the image after the first one the sampled lighting lit bound the cut its program
// lacked: no image before had asked that program, none lent it, so that image drew the unlit stand-in
// and the frames after it were held empty on its compile (the census's S6, 8 images held empty).
test('the image after the first one the sampled lighting lit walks its lights while the program with the cut compiles, no frame held', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const session = sampledSession()
  session.gate.drawn = true
  const { rt, gpu, backend } = session
  // The lit programs with the sampled cut compile held apart until the test lets them land, as a
  // slower compile would; every other program lands as it comes.
  let release = () => {}
  const apart = new Promise<void>((done) => (release = done))
  const build = gpu.device.createRenderPipelineAsync.bind(gpu.device)
  gpu.device.createRenderPipelineAsync = async (descriptor) => {
    if (/^(DIRECT|BOUNCE)\w*_SAMPLED_/.test(pipelineLabel(descriptor))) await apart
    return build(descriptor)
  }
  try {
    await backend.prepare()
    const deferred = rt.gpu.deferred!
    // What each draw of the lit image binds: a lit program, its cut, and the light the image left.
    const drawn: { lit: boolean; cut: boolean; light: boolean }[] = []
    const light = deferred.light
    deferred.light = (...args) => {
      const program = deferred.litProgram
      const left = heldDirectLightResources().sampledLight !== undefined
      drawn.push({ lit: !!program, cut: !!program?.hair.key.sampled, light: left })
      return light(...args)
    }
    // Images drawn from a camera that moves, never flushed (a page's read waits for the program
    // held apart), until two follow the first the sampled lighting lit, or forty of them.
    const firstLit = () => drawn.findIndex(({ light }) => light)
    for (let at = 0; at < 40 && (firstLit() < 0 || drawn.length - firstLit() < 3); at++) {
      backend.render(cameraAt(at * 0.02, 5))
      await new Promise((land) => setTimeout(land, 1))
    }
    assert.ok(firstLit() >= 0, 'the sampled lighting lit an image')
    assert.ok(drawn.length - firstLit() >= 3, 'images drawn after it')
    assert.equal(rt.run.imagesHeldEmpty, 0, 'no frame held empty on its compile')
    assert.deepEqual(
      drawn.filter(({ lit, cut }) => !lit || cut),
      [],
      'every image lit, its lights walked, while the program with the cut compiles',
    )
    // A page's read waits for it, and ends on the image lit with it.
    let ended = false
    const read = backend.flush().then(() => void (ended = true))
    for (let turn = 0; turn < 100 && !ended; turn++) await new Promise((next) => setImmediate(next))
    assert.equal(ended, false, 'the read waits for the program with the cut')
    release()
    await read
    assert.deepEqual(drawn.at(-1), { lit: true, cut: true, light: true }, 'lit with it once landed')
    assert.equal(rt.run.imagesHeldEmpty, 0, 'none held empty after it either')
  } finally {
    release()
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing with its lights walked, the refusal told once per round', async () => {
  const served = servedFamily('sampledLights', () => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const session = sampledSession()
  const before = stillClock(1000)
  try {
    const drawn = await refusedRound(session, served, () => void (session.gate.drawn = true))
    await draw(session.backend, 3)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(session.sampled(), 0)
    assert.equal(heldDirectLightResources().sampled, false, 'the lights walked')
    assert.ok(session.drawnImages() > drawn, 'the view draws on after the refusal')
  } finally {
    before()
    session.close()
    served.restore()
  }
})

test('a view that never wants it runs its frames and never loads its code', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const session = sampledSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.equal(session.sampled(), 0)
  } finally {
    session.close()
    served.restore()
  }
})

test('a stop gives back every history it holds, and the first image after a start reads none of before', async () => {
  const served = servedFamily('sampledLights', loadSampledLightsCode)
  served.open()
  const session = sampledSession()
  session.gate.drawn = true
  const { rt, gpu, backend } = session
  /** The surfaces' kit state of the drawn view, none where it holds no record. */
  const stateOf = () => findRecord(rt.gpu, rt.gpu.device!)?.surface?.state
  /** The sampled lighting's textures the device made, in order. */
  const made = () => gpu.textures.filter((texture) => texture.label?.includes('Trillion3D sampled'))
  try {
    await backend.prepare()
    await draw(backend, 3)
    const lit = stateOf()
    const held = made()
    assert.ok(lit && held.length > 0, 'its histories made')
    assert.ok(heldDirectLightResources().sampledLight, 'the light it left the lit pass')
    session.gate.drawn = false
    assert.equal(backend.releasePassSlot('sampledLights'), true, 'the stop held something')
    assert.equal(stateOf(), undefined, 'no record of the view kept')
    assert.equal(
      directLightResources(rt).sampledLight,
      undefined,
      'the next resolve of the lit resources fills no light it gave back',
    )
    const destroyed = new Set(gpu.destroyed)
    assert.deepEqual(
      held.filter((texture) => !destroyed.has(texture)).map((texture) => texture.label),
      [],
      'every texture it made destroyed',
    )
    session.gate.drawn = true
    backend.passSlotStarted()
    backend.render(cameraAt(0.3, 5))
    assert.equal(
      heldDirectLightResources().sampled,
      false,
      'the first image after: no light of before',
    )
    // That image asked again the programs the stop let go with the view's records — the light
    // power's pass among them —, drawing without them, never held: images are drawn, a millisecond
    // apart so what they asked lands, until one lights the view with its histories made again, or
    // fifty of them.
    await backend.flush()
    const remade = () => {
      const again = stateOf()
      return !!again && again !== lit && made().length > held.length
    }
    for (let at = 0; at < 50 && !remade(); at++) {
      await draw(backend, 1)
      await new Promise((land) => setTimeout(land, 1))
    }
    const again = stateOf()
    assert.ok(again && again !== lit, 'the view lit by a state made at the start')
    assert.ok(made().length > held.length, 'its histories made again')
    await draw(backend, 2)
    assert.equal(heldDirectLightResources().sampled, true, 'lit with it again once it lit a pass')
  } finally {
    session.close()
    served.restore()
  }
})
