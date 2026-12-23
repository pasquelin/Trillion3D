// The water out of the image costs it nothing: with its surface behind the camera no pass of it is encoded, the sky is held for
// none and a quiet view is not drawn again for its ripples; the caustics stay while the floor they light is in the image; and the
// image it is back in, or first in, has every pass of an image of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnUntil, servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { addWebgpuView, renderWebgpuView } from '../../frame/backend/state/persistentView.ts'
import { releaseWebgpuView } from '../../frame/backend/state/viewSwitch.ts'
import { camera, flushedImage } from '../../frame/backend/testScenes.fixture.ts'
import {
  WATER_CAUSTICS_PASS,
  WATER_DEPTH_PASS,
  WATER_PASS,
  WATER_RIPPLES_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { blendNodeOf } from '../../placement/hidden.ts'
import { jitteredFrustumPlanes } from '../../post/taa/jitter.ts'
import { wavesAt } from './caustics/plan.fixture.ts'
import { ripplesMoving } from './ripples/ripples.ts'
import { fieldViewOf, loadShadowsCode } from '../shadows/kit.fixture.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { openWaterFrame } from './passes/waterFrame.ts'
import { waterBytes } from './waterBytes.ts'
import { waterSession } from './waterSession.fixture.ts'
import { waterViewOf } from './waterView.ts'

type Session = ReturnType<typeof waterSession>
type Eye = ReturnType<typeof camera>
const EVERY = { thinWaterRipples: true, thinWaterCaustics: true, thinWaterCausticsDepth: 20 }

/** The front camera, turned its back on the scene. */
function away() {
  const eye = camera()
  eye.rotation.y = Math.PI
  eye.updateMatrixWorld()
  return eye
}

/** The passes of the water, and the front layer's, that one image under `eye` encodes, in order. */
async function passesUnder({ backend, gpu }: Session, eye: Eye) {
  const from = gpu.commands.length
  await flushedImage(backend, eye)
  return gpu.commands
    .slice(from)
    .filter((name) => /Trillion3D water|front/i.test(name) && !name.includes(WATER_CAUSTICS_PASS))
}
const drew = (passes: readonly string[], label: string) => passes.includes(`render ${label}`)

/** Runs `use` over the grid's water carried by waves at the height it lies at, prepared and not drawn. */
async function overWater(use: (session: Session) => Promise<void>) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession(EVERY)
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    const item = session.rt.blendState.waterItems[0]!
    const waves = wavesAt(item.bounds![4]!)
    ;(blendNodeOf(item) as { waves?: unknown }).waves = waves
    await use(session)
  })
}
/** Draws under `eye` until the water's ripples are made, then lets what compiles land. */
async function settled(session: Session, eye: Eye) {
  const made = () => session.gpu.commands.includes(`compute ${WATER_RIPPLES_PASS}`)
  for (let k = 0; k < 60 && !made(); k++) await flushedImage(session.backend, eye)
  assert.ok(made(), 'the ripples made')
  for (let k = 0; k < 10; k++) await flushedImage(session.backend, eye)
}

test('behind the camera no pass of the water is encoded; back in the image, each is, at once', async () => {
  await overWater(async (session) => {
    await settled(session, camera())
    const wet = await passesUnder(session, camera())
    assert.ok(drew(wet, WATER_PASS) && drew(wet, WATER_DEPTH_PASS))
    assert.equal(waterViewOf(session.rt).stage, 'after')
    const { blendState, run, gpu } = session.rt
    assert.deepEqual(
      blendState.blendPlanes,
      jitteredFrustumPlanes(new Float64Array(24), run.gate.cam.viewProjection, gpu.targetSize),
      'the verdict on the GPU judges by the same planes',
    )
    const made = session.gpu.textures.length,
      told = () => waterBytes(session.rt, ...session.rt.gpu.allocatedSize),
      held = told()
    assert.ok(held > 0)
    for (let k = 0; k < 3; k++) assert.deepEqual(await passesUnder(session, away()), [])
    assert.equal(told(), held, 'what it keeps meanwhile is still counted')
    assert.equal(waterViewOf(session.rt).stage, 'none', 'the sky and the clouds wait for no water')
    assert.deepEqual(await passesUnder(session, camera()), wet, 'whole in the image it is back in')
    assert.ok(
      !session.gpu.textures.slice(made).some(({ label }) => label?.startsWith('Trillion3D water')),
      'its textures kept meanwhile',
    )
  })
})

test('never in the image until now: the first image that shows the water has every pass of it', async () => {
  await overWater(async (session) => {
    await settled(session, away())
    const first = await passesUnder(session, camera())
    assert.ok(drew(first, WATER_PASS))
    for (let k = 0; k < 10; k++) await flushedImage(session.backend, camera())
    assert.deepEqual(first, await passesUnder(session, camera()))
  })
})

test('the caustics are encoded while the floor they light is in the image, though the surface is not', async () => {
  await overWater(async (session) => {
    const { gpu, rt, backend } = session
    const caustics = () => gpu.commands.filter((name) => name === `render ${WATER_CAUSTICS_PASS}`)
    await drawnUntil(session, () => caustics().length > 0, 60)
    const { bounds } = rt.blendState.waterItems[0]!,
      waves = (blendNodeOf(rt.blendState.waterItems[0]!) as { waves?: ReturnType<typeof wavesAt> })
        .waves!
    // Under the surface — the grid's stands upright, from its box's top down —, looking down at the floor the light still reaches.
    const under = camera()
    under.position.set(
      (bounds![0]! + bounds![3]!) / 2,
      bounds![1]! - 1,
      (bounds![2]! + bounds![5]!) / 2,
    )
    under.rotation.set(-Math.PI / 2, 0, 0)
    under.updateMatrixWorld()
    await flushedImage(backend, under)
    waves.setTime(3)
    const before = caustics().length
    assert.deepEqual(await passesUnder(session, under), [], 'no pass of the surface')
    assert.ok(caustics().length > before, 'the map follows the waves')
    waves.setTime(4)
    assert.equal(ripplesMoving(rt), true, 'and a quiet view is drawn again for it')
  })
})

test('a quiet view with neither the water nor its floor is not drawn again for the ripples', async () => {
  await overWater(async (session) => {
    const { rt, backend } = session
    await settled(session, camera())
    const node = blendNodeOf(rt.blendState.waterItems[0]!) as { waves?: ReturnType<typeof wavesAt> }
    node.waves!.setTime(3)
    assert.equal(ripplesMoving(rt), true)
    await flushedImage(backend, away())
    node.waves!.setTime(4)
    assert.equal(ripplesMoving(rt), false)
  })
})

test('a view beside the main one that shows no water leaves it the targets it draws the water with', async () => {
  await overWater(async (session) => {
    const { rt, backend, gpu } = session
    await settled(session, camera())
    const { view: side } = await addWebgpuView(rt, { rect: { x: 0, y: 0, width: 16, height: 8 } })
    const beside = async () => {
      renderWebgpuView(rt, side, away(), 0)
      await flushedImage(backend, camera())
    }
    for (let k = 0; k < 10; k++) await beside()
    const held = rt.blendState.waterTargets,
      from = gpu.commands.length
    assert.ok(held)
    renderWebgpuView(rt, side, away(), 0)
    assert.equal(rt.blendState.waterTargets, held, 'kept by the view turned away')
    assert.ok(gpu.commands.length > from, 'which drew its image')
    await flushedImage(backend, camera())
    assert.equal(rt.blendState.waterTargets, held, 'and read by the main view')
  })
})

test('a main view turned away leaves the targets to the view beside it that draws the water: none is made again', async () => {
  await overWater(async (session) => {
    const { rt, backend, gpu } = session
    await settled(session, camera())
    const { view: side } = await addWebgpuView(rt, { rect: { x: 0, y: 0, width: 16, height: 8 } })
    const beside = async () => {
      renderWebgpuView(rt, side, camera(), 0)
      await flushedImage(backend, away())
    }
    for (let k = 0; k < 10; k++) await beside()
    const held = rt.blendState.waterTargets,
      from = gpu.commands.length
    for (let k = 0; k < 3; k++) await beside()
    assert.ok(drew(gpu.commands.slice(from), WATER_PASS), 'the view beside draws the water')
    assert.equal(rt.blendState.waterTargets, held)
    await flushedImage(backend, camera())
    assert.notEqual(
      rt.blendState.waterTargets,
      held,
      'the main one back over the water takes its size',
    )
  })
})

test('the view beside that drew the water is let go: the main one, turned away, takes the targets back to its size', async () => {
  await overWater(async (session) => {
    const { rt, backend } = session
    await settled(session, camera())
    const { width, height } = rt.blendState.waterTargets!
    const { view: side } = await addWebgpuView(rt, { rect: { x: 0, y: 0, width: 16, height: 8 } })
    for (let k = 0; k < 10; k++) {
      renderWebgpuView(rt, side, camera(), 0)
      await flushedImage(backend, away())
    }
    assert.notEqual(rt.blendState.waterTargets!.width, width, 'at the size of the view beside')
    rt.views.persistent.splice(rt.views.persistent.indexOf(side), 1)
    releaseWebgpuView(rt, side)
    await flushedImage(backend, away())
    const { waterTargets } = rt.blendState
    assert.deepEqual([waterTargets!.width, waterTargets!.height], [width, height])
  })
})

test('the field shadow turned off while the water is out of view: its mask is given back', async () => {
  await loadShadowsCode()
  await overWater(async (session) => {
    const { rt, gpu, backend } = session
    await settled(session, camera())
    await flushedImage(backend, away())
    const device = rt.gpu.device!,
      texture = device.createTexture({
        label: 'field water mask',
        size: [64, 32, 1],
        format: 'r32float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      }),
      held = fieldViewOf(rt.gpu, device)
    held.waterMask = { device, texture, view: texture.createView() }
    // The water's own step alone: the grid runs no cascade, whose own release would hide this one.
    assert.equal(openWaterFrame(rt, device, device.createCommandEncoder()), undefined)
    assert.equal(held.waterMask, undefined)
    for (let k = 0; k < 4; k++) await flushedImage(backend, away())
    assert.ok(gpu.destroyed.includes(texture as never), 'its bytes are the device’s again')
  })
})
