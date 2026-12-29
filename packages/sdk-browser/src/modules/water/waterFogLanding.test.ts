// The fog behind thin water in the passes of an image (#1819): the water waits for its programs, the fog's own textures read no water an
// image did not draw, the fog of the beds covers the whole copy, and it reads the water's depth of its own image, drawn ahead or not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { WATER_DEPTH_PASS, WATER_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { encodeSkyAndClouds, waterFogWaits } from '../../frame/render/encodeClouds.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import {
  FRONT,
  commandsUnder,
  eye,
  over,
  times,
  write,
  type Session,
} from './waterOutOfView.fixture.ts'
import { waterFogCopy } from './passes/waterFogCopy.ts'
import { openWaterFrame, type WaterFrame } from './passes/waterFrame.ts'
import { encodeColourCopy } from './passes/waterPassPhases.ts'

/** Runs `use` over a view of the water under an atmosphere, warm, with the settings `settings`. */
const underAir = (settings: object, use: (session: Session) => Promise<void>) =>
  over([MEMBERS.water], FRONT, async (session) => {
    const { rt, backend } = session
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    write(session, settings)
    await backend.prepare()
    for (let k = 0; k < 6; k++) await commandsUnder(session, FRONT)
    await use(session)
  })

/** Gives the water the fog pass under another layout, its new programs of the fog behind the water held until the function returned is called. */
function holdPrograms({ rt }: Session) {
  const device = rt.gpu.device!,
    deferred = rt.gpu.deferred!,
    bound = deferred.fogBinding.bind(deferred)
  let land = () => {}
  const landing = new Promise<void>((resolve) => (land = resolve))
  device.createRenderPipelineAsync = async (descriptor) => {
    if (descriptor.label === 'Trillion3D water scene fog') await landing
    return device.createRenderPipeline(descriptor)
  }
  const layout = {} as GPUBindGroupLayout
  deferred.fogBinding = () => {
    const fog = bound()
    return fog && waterFogWaits(rt) ? { ...fog, layout } : fog
  }
  return land
}

/** The commands of one image, drawn while a program is held: a flush would wait for it. */
function drawnHeld({ backend, gpu }: Session, turn = FRONT) {
  const from = gpu.commands.length
  backend.render(eye(turn))
  return gpu.commands.slice(from)
}

test('the water waits for the programs of the fog behind it, as for its own', async () => {
  await underAir({}, async (session) => {
    const water = async () => times(await commandsUnder(session, FRONT), WATER_PASS)
    assert.equal(await water(), 1)
    const land = holdPrograms(session)
    assert.equal(
      times(drawnHeld(session), WATER_PASS),
      0,
      'no water without the fog of the sky it shows',
    )
    land()
    for (let k = 0; k < 4; k++) await water()
    assert.equal(await water(), 1)
  })
})

test('the fog’s own textures read the water only in an image that drew it', async () => {
  await underAir({ fogOwnComposite: 'on' }, async (session) => {
    const { gpu } = session.rt.gpu.fogSeparate!
    const compose = gpu.compose,
      read: boolean[] = []
    gpu.compose = (...args) => {
      read.push(args[5] !== undefined)
      return compose(...args)
    }
    await commandsUnder(session, FRONT)
    const land = holdPrograms(session)
    drawnHeld(session)
    land()
    assert.deepEqual(read, [true, false])
  })
})

/** The draws of the scene's copy, then of the fog on it, in the frame `frame` of water. */
function copyDraws(frame: WaterFrame) {
  const draws: string[] = []
  const pass = new Proxy({} as GPURenderPassEncoder, {
    get: (_, name: string) => () => void (name.startsWith('draw') && draws.push(name)),
  })
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  encodeColourCopy({ ...frame, encoder })
  return draws
}

test('the fog of the beds covers a whole copy, which a bent ray reads beyond the water; the sky’s the water’s tiles', async () => {
  await underAir({}, async ({ rt }) => {
    const device = rt.gpu.device!
    const opened = openWaterFrame(rt, device, device.createCommandEncoder())!
    assert.equal(opened.tiled, true, 'an image that fogs the sky alone copies no scene')
    const fogged = { ...opened, fogCopy: waterFogCopy(rt, device) }
    // The scene kept on the tiles, then the fog of the sky laid on the image itself.
    assert.deepEqual(copyDraws({ ...fogged, fogsBeds: false }), ['drawIndirect', 'drawIndirect'])
    const frame = { ...fogged, tiled: false, listed: true, prepass: true }
    const whole = { ...frame, tiledCopy: false }
    assert.deepEqual(copyDraws({ ...whole, fogsBeds: true }), ['draw', 'draw'])
    assert.deepEqual(copyDraws({ ...whole, fogsBeds: false }), ['draw', 'drawIndirect'])
    const halved = { ...whole, fogsBeds: false, targets: { ...frame.targets, factor: 2 } }
    assert.deepEqual(copyDraws(halved), ['draw', 'draw'], 'a read of a smaller copy mixes tiles')
    const tiled = { ...frame, tiledCopy: true, fogsBeds: true }
    assert.deepEqual(copyDraws(tiled), ['drawIndirect', 'drawIndirect'])
  })
})

test('the setting that fogs the beds asks for their fog in an image that lays one over the water', async () => {
  await underAir({}, async (session) => {
    const { rt } = session,
      device = rt.gpu.device!
    const beds = (asked: boolean) => {
      write(session, { thinWaterUnderwaterFogWhenCameraIsAboveWater: asked })
      const encoder = device.createCommandEncoder()
      encodeSkyAndClouds(rt, device, encoder, rt.run.gate.cam!, true)
      Object.assign(rt.gpu, { fogSphere: { plan: { count: 1 } } })
      const { fogsBeds, fogCopy, tiled } = openWaterFrame(rt, device, encoder)!
      assert.equal(tiled, !asked, 'the fog of the beds is laid on a whole copy')
      return [fogsBeds, !!fogCopy]
    }
    assert.deepEqual(beds(true), [true, true])
    assert.deepEqual(beds(false), [false, true], 'the sky’s alone')
  })
})

test('the shading that writes the sky’s share is asked by the fog’s own textures alone, and the water stays drawn until it lands', async () => {
  await underAir({}, async (session) => {
    const { rt } = session,
      device = rt.gpu.device!
    let land = () => {},
      asked = 0
    const landing = new Promise<void>((resolve) => (land = resolve))
    device.createRenderPipelineAsync = async (descriptor) => {
      if (descriptor.fragment?.constants?.WATER_SKY_SHARE) {
        asked++
        await landing
      }
      return device.createRenderPipeline(descriptor)
    }
    // Its first image is shown: a program asked from now on holds no image.
    noteFirstImage(device)
    let turn = FRONT
    /** Whether an image under a camera that moves draws the water, and whether that water writes the share. */
    const image = async () => {
      const drawn = times(drawnHeld(session, (turn += 0.001)), WATER_PASS)
      await new Promise((resolve) => setTimeout(resolve, 5))
      const encoder = device.createCommandEncoder()
      encodeSkyAndClouds(rt, device, encoder, rt.run.gate.cam!, true)
      return [drawn, openWaterFrame(rt, device, encoder)!.skyShare]
    }
    for (let k = 0; k < 4; k++) assert.deepEqual(await image(), [1, false])
    assert.equal(asked, 0, 'a fog laid at once asks none')
    write(session, { fogOwnComposite: 'on' })
    for (let k = 0; k < 8; k++) assert.deepEqual(await image(), [1, false])
    assert.ok(asked > 0, 'asked by the fog’s own textures')
    land()
    for (let k = 0; k < 4; k++) await image()
    assert.deepEqual(await image(), [1, true])
  })
})

test('without the depth pass, the water’s depth is drawn ahead of the fog behind it, and only for it', async () => {
  await underAir({}, async (session) => {
    const depths = async () => times(await commandsUnder(session, FRONT), WATER_DEPTH_PASS)
    write(session, { thinWaterDepthPrepass: false })
    await depths()
    assert.equal(await depths(), 1)
    session.rt.lights.store.setEnvironment({ exposure: 1 })
    await depths()
    assert.equal(waterFogWaits(session.rt), false)
    assert.equal(await depths(), 0, 'no fog: the shading alone writes it')
  })
})
