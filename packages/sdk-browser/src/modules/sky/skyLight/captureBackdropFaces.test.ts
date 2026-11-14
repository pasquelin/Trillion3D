// The sky module's backdrop is the sky of the real-time capture's faces where the frame hands its
// picture, as a sky material's mesh is Unreal's: drawn in the place of the atmosphere, its turn and
// intensity in each face's block, the lower hemisphere and the clouds laid over it in the same pass;
// the air where none is handed; the scene's sky meshes laid over it, as the image's sky pass draws
// them over it; the capture waits for its program rather than draw the air in its place; and a
// picture handed, moved or taken back owes the view the cube that shows it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createSkyLightCapture } from './capture.ts'
import { createFaceDrawer, skyCompiled } from './captureFaces.ts'
import { groupsFor, type FaceHolds } from './captureGroups.ts'
import type { SkyLightBackdrop, SkyLightInputs } from './captureInputs.ts'
import { FACE_LAYOUT } from './faceWgsl.ts'
import { BLOCK_STRIDE, CUBE_FACES } from './layout.ts'
import { createSkyLightPipelines } from './pipelines.ts'
import { createSkyMeshes } from './skyMeshes.ts'
import { commitSubmitted } from '../../../gpu/core/frameRetire.ts'
import { KEEP_ALPHA, LIGHT_THROUGH } from '../../../materials/surface/materialBlending.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightTargets } from './targets.ts'

/** A turn of the loop the programs compile in. */
const settle = () => new Promise((done) => setImmediate(done))

function setUp() {
  const kit = fakeDevice()
  const { device } = kit
  const made = createSkyLightPipelines(device, () => {}, DEFAULT_AIR_SHAPE)
  const view = (usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT) =>
    device
      .createTexture({ size: { width: 8, height: 4 }, format: 'rgba16float', usage })
      .createView()
  const UNIFORM = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  const face = device.createBuffer({ size: BLOCK_STRIDE * CUBE_FACES, usage: UNIFORM })
  const t = {
    width: 4,
    cloudSide: 2,
    blocks: { face, skyFrame: device.createBuffer({ size: BLOCK_STRIDE, usage: UNIFORM }) },
    // The sky table is written by its builder, then read by the faces, as the capture's own (`createSkyView`).
    skyViewView: view(GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING),
    faceTargets: Array.from({ length: CUBE_FACES }, () => view()),
    // The group of each face's clouds, its layer, which the lower hemisphere's composition binds.
    groups: { clouds: Array.from({ length: CUBE_FACES }, () => ({})) },
  } as unknown as SkyLightTargets
  const base = skyLightInput(device, {})
  const light = { ...base.part.light, lowerHemisphereIsSolidColor: true }
  const input = (backdrop?: SkyLightBackdrop) =>
    ({
      ...base,
      position: [0, 0, 0],
      atmosphere: true,
      part: { ...base.part, light },
      backdrop,
    }) as unknown as SkyLightInputs
  const picture = (scale = 3): SkyLightBackdrop => ({
    view: view(),
    version: 1,
    turn: [1, 0],
    scale,
  })
  return { kit, made, t, input, picture, view, faces: createFaceDrawer(device, made), face }
}

test('a backdrop handed is the sky of every face, its turn and intensity in the block, the lower hemisphere laid over it', async () => {
  const { kit, made, t, input, picture, faces, face } = setUp()
  const shown = picture(3)
  const encoder = () => kit.device.createCommandEncoder()
  assert.equal(skyCompiled(made, input(shown)), false, 'its program asked: the capture waits')
  for (let tries = 0; tries < 20 && !skyCompiled(made, input(shown)); tries++) await settle()
  assert.equal(skyCompiled(made, input(shown)), true)
  kit.draws.length = 0
  faces.draw(encoder(), t, 0, CUBE_FACES, true, true, input(shown))
  const drawn = kit.draws.map((draw) => draw.fragment)
  assert.equal(drawn.filter((entry) => entry === 'backdropFaceMain').length, CUBE_FACES)
  assert.ok(!drawn.includes('skyFaceMain'), 'no air drawn under it')
  assert.ok(
    drawn.indexOf('composeFaceMain') > drawn.indexOf('backdropFaceMain'),
    'the lower hemisphere laid over it',
  )
  const { at } = FACE_LAYOUT
  const bytes = kit.writes.filter((write) => write.buffer === face).at(-1)!.data as Uint8Array
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, FACE_LAYOUT.words)
  assert.deepEqual([...floats.subarray(at.backdrop, at.backdrop + 3)], [1, 0, 3])
  // None handed: the air, as before.
  kit.draws.length = 0
  faces.draw(encoder(), t, 0, CUBE_FACES, true, true, input())
  assert.ok(!kit.draws.some((draw) => draw.fragment === 'backdropFaceMain'))
})

test('the sky meshes are laid over the backdrop in each face, letting through what they leave uncovered, as the image draws them over it', async () => {
  const { kit, made, t, input, picture, view, faces } = setUp()
  const { device } = kit
  const meshes = createSkyMeshes(device, 4, false)
  const lit = view()
  for (let tries = 0; tries < 20 && !meshes.ready; tries++) {
    const encoder = device.createCommandEncoder()
    for (let face = 0; face < CUBE_FACES; face++) meshes.copyIn(encoder, face, lit, [4, 4], [4, 4])
    commitSubmitted(encoder)
    await settle()
  }
  assert.equal(meshes.ready, true, 'every face held, its draw compiled')
  const shown = picture(3)
  const meshed = (backdrop?: SkyLightBackdrop) =>
    ({ ...input(backdrop), skyMeshes: meshes }) as unknown as SkyLightInputs
  for (let tries = 0; tries < 20 && !skyCompiled(made, meshed(shown)); tries++) await settle()
  /** Each face's pass: its load and the programs it draws, in order. */
  const facePasses = (backdrop?: SkyLightBackdrop) => {
    kit.draws.length = 0
    const first = kit.passes.length
    faces.draw(device.createCommandEncoder(), t, 0, CUBE_FACES, true, true, meshed(backdrop))
    return kit.passes.slice(first).filter((pass) => pass.label === 'Trillion3D sky light face')
  }
  const passes = facePasses(shown)
  assert.equal(passes.length, CUBE_FACES, 'one pass a face: the meshes in it, no pass of their own')
  const byPass = new Map<number, string[]>()
  for (const draw of kit.draws)
    byPass.set(draw.pass, [...(byPass.get(draw.pass) ?? []), draw.fragment ?? ''])
  const drawn = [...byPass.values()].filter((list) => list.includes('skyMeshMain'))
  assert.equal(drawn.length, CUBE_FACES)
  for (const list of drawn)
    assert.deepEqual(
      list.slice(0, 2),
      ['backdropFaceMain', 'skyMeshMain'],
      'the backdrop first, the meshes over it',
    )
  const laid = kit.draws.find((draw) => draw.fragment === 'skyMeshMain')!
  assert.deepEqual(
    laid.blend,
    { color: LIGHT_THROUGH, alpha: KEEP_ALPHA },
    'what they let through of it',
  )
  assert.ok(
    passes.every((pass) => pass.colors[0]!.loadOp === 'load'),
    'the backdrop writes every pixel',
  )
  // No backdrop: the meshes over a clear black, as before.
  const bare = facePasses()
  assert.ok(bare.every((pass) => pass.colors[0]!.loadOp === 'clear'))
  assert.ok(!kit.draws.some((draw) => draw.fragment === 'backdropFaceMain'))
  assert.equal(kit.draws.filter((draw) => draw.fragment === 'skyMeshMain').length, CUBE_FACES)
  meshes.dispose()
})

test('the faces let go of the group of a picture taken back, holding none of a picture freed', () => {
  const { kit, made, t, input, picture } = setUp()
  const holds: FaceHolds = {}
  const shown = picture()
  groupsFor(kit.device, made, holds, t, input(shown))
  assert.equal(holds.backdropGroup?.for, shown.view)
  groupsFor(kit.device, made, holds, t, input())
  assert.equal(holds.backdropGroup, undefined)
})

test('a world that shows no backdrop compiles no program of it', () => {
  const { kit, made, t, input, faces } = setUp()
  skyCompiled(made, input())
  faces.draw(kit.device.createCommandEncoder(), t, 0, CUBE_FACES, true, true, input())
  const labels = kit.renderPipelines.map((pipeline) => pipeline.label ?? '')
  assert.ok(!labels.includes('Trillion3D sky light backdrop'), labels.join())
})

test('a backdrop handed or moved owes the view the cube that shows it, its intensity carried meanwhile; at rest nothing is owed', async () => {
  const { device } = fakeDevice()
  const capture = createSkyLightCapture(
    device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
  )
  const base = skyLightInput(device, {})
  const part = {
    ...base.part,
    light: { ...base.part.light, realTimeCapture: true, mobility: 'movable' },
    quality: {
      ...base.part.quality,
      skyLightRealTimeCapture: true,
      skyLightTimeSlicing: true,
      skyLightFacesPerFrame: 6,
      skyLightCloudDivider: 2,
    },
  }
  const picture = device
    .createTexture({
      size: { width: 8, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const shown: SkyLightBackdrop = { view: picture, version: 1, turn: [0, 1], scale: 1 }
  const frame = async (backdrop: SkyLightBackdrop) => {
    const input = { ...base, width: 16, position: [0, 0, 0], atmosphere: true, part, backdrop }
    capture.encode(device.createCommandEncoder(), input as unknown as SkyLightInputs)
    await settle()
  }
  /** `count` frames of `backdrop`, or fewer once `until` holds. */
  const frames = async (backdrop: SkyLightBackdrop, count: number, until = () => false) => {
    for (let at = 0; at < count && !until(); at++) await frame(backdrop)
  }
  await frames(shown, 40, () => capture.ready)
  // Two whole cubes, then sliced ones of twelve steps: the first owed cubes made long since.
  await frames(shown, 40)
  assert.equal(capture.owed, false, 'at rest: nothing owed')
  await frame({ ...shown, version: 2 })
  assert.equal(capture.owed, true, 'a write of the picture: the next cube owed')
  await frames(shown, 40)
  assert.equal(capture.owed, false, 'shown, then at rest again')
  assert.equal(capture.read()!.scale, 1, 'at rest: its light as drawn')
  const brighter = { ...shown, scale: 2 }
  await frame(brighter)
  assert.equal(capture.read()!.scale, 2, 'an intensity dragged: its light in the frame it moves in')
  await frames(brighter, 40)
  assert.equal(capture.read()!.scale, 1, 'at rest: the cube drawn at it, exact')
  capture.dispose()
})
