// The froxel marking also marks the thin water's surface (`froxelMarking.ts`): once the
// scene's froxels are marked, a second pass of the same kernels runs over the froxels of the pixels the
// water drew over, a grid and a list of its own, the suns' pages alone (`markLocalLights` off). The pass
// runs where the view drew the water's depth before the marking (`PagedShadowMarkingView.water`). Its buffers
// are held while the marking is from the froxels and the view keeps its size.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writtenBytes } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import type { PagedShadowMarkingFrame } from '../markingPass.ts'
import { markingView, oneBinFrame, recordingMarking } from '../markingRecorder.fixture.ts'
import {
  FROXEL_ARGS_ENTRY,
  FROXEL_BUILD_ENTRY,
  FROXEL_SCENE_BINDING,
  froxelBuildWgsl,
} from './froxelBuildWgsl.ts'
import { FROXEL_MARK_ENTRY } from './froxelMarkWgsl.ts'

const FROXEL_STEPS = [FROXEL_BUILD_ENTRY, FROXEL_ARGS_ENTRY, FROXEL_MARK_ENTRY]
/** The word of the grid that says whether its froxels mark the local lights' pages: after the matrix, the
 *  tile scale and bias, the depth words, the room and the rect (36 words in). */
const MARK_LOCAL_LIGHTS_WORD = 36

async function marking(settings: Partial<typeof PAGED_SHADOW_DEFAULT_SHADOWS>) {
  const { fake, device, marking: marked, steps, passWith } = recordingMarking()
  const depth = () =>
    device
      .createTexture({
        size: [16, 16],
        format: 'depth32float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView()
  const uniform = device.createBuffer({
    size: 256,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const storage = () => device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  const scene = depth(),
    water = depth()
  const frame = (
    withWater: boolean,
    size: number,
    override: Partial<typeof PAGED_SHADOW_DEFAULT_SHADOWS>,
    mapCount: number,
  ) =>
    ({
      ...oneBinFrame(mapCount),
      settings: { ...PAGED_SHADOW_DEFAULT_SHADOWS, ...settings, ...override },
      view: {
        ...markingView(size, storage),
        depth: scene,
        water: withWater ? water : undefined,
        view: uniform,
      },
    }) as unknown as PagedShadowMarkingFrame
  const pass = passWith({ dispatchWorkgroups() {}, dispatchWorkgroupsIndirect() {} })
  /** The froxel kernels one encoding of the marking runs, after the pipelines had their turn to compile. */
  const encode = async (
    withWater: boolean,
    {
      size = 16,
      maps = 1,
      settings: override = {},
    }: { size?: number; maps?: number; settings?: typeof settings } = {},
  ) => {
    const f = frame(withWater, size, override, maps)
    marked.encode(pass, f)
    await pipelinesSettled(device)
    steps.length = 0
    marked.encode(pass, f)
    return steps.filter((step) => FROXEL_STEPS.includes(step))
  }
  const grids = () => fake.buffers.filter((b) => b.label === 'pagedShadow.froxel.grid')
  const localLights = (grid: unknown) => {
    const last = fake.writes.filter((w) => w.buffer === grid).at(-1)!
    const bytes = writtenBytes(last)
    return new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)[
      MARK_LOCAL_LIGHTS_WORD
    ]
  }
  return { fake, marked, encode, grids, localLights, scene }
}

test('with froxels on and a water depth drawn, the water’s froxel pass is encoded once, after the scene’s, the suns’ pages alone', async () => {
  const m = await marking({ shadowMarkPagesUseFroxels: true })
  assert.deepEqual(await m.encode(false), FROXEL_STEPS, 'the scene alone')
  assert.equal(m.grids().length, 1)
  assert.deepEqual(await m.encode(true), [...FROXEL_STEPS, ...FROXEL_STEPS], 'then the water’s')
  const [sceneGrid, waterGrid] = m.grids()
  assert.equal(m.grids().length, 2, 'a grid and a list of its own')
  assert.equal(m.localLights(sceneGrid), 1, 'the scene marks the local lights')
  assert.equal(m.localLights(waterGrid), 0, 'the water marks the suns alone')
  // The water's build reads the water's depth and the scene's, to keep the pixels the water drew over.
  const group = m.fake.bindGroups.find((g) => g.label === 'pagedShadow.buildWaterFroxels')!
  assert.deepEqual(
    [...group.entries].map((e) => e.binding),
    [0, 1, 2, FROXEL_SCENE_BINDING],
  )
  assert.equal((group.entries as GPUBindGroupEntry[])[FROXEL_SCENE_BINDING]!.resource, m.scene)
})

test('the water’s buffers are held while the marking is from the froxels, drawn water or not', async () => {
  const m = await marking({ shadowMarkPagesUseFroxels: true })
  await m.encode(true)
  const waterGrid = m.grids()[1]!
  assert.deepEqual(await m.encode(false), FROXEL_STEPS, 'an image without water: the scene alone')
  assert.deepEqual(await m.encode(true), [...FROXEL_STEPS, ...FROXEL_STEPS])
  assert.equal(m.grids().length, 2, 'no buffer made again')
  assert.ok(!m.fake.destroyed.includes(waterGrid as never))
})

test('the water’s buffers go with the view’s size, the marking from the froxels and the marking', async () => {
  const gone = (m: Awaited<ReturnType<typeof marking>>, grid: unknown) =>
    m.fake.destroyed.includes(grid as never)
  // A view resized, even by an image without water.
  const resized = await marking({ shadowMarkPagesUseFroxels: true })
  await resized.encode(true)
  const [sceneGrid, waterGrid] = resized.grids()
  await resized.encode(false, { size: 8 })
  assert.ok(gone(resized, sceneGrid) && gone(resized, waterGrid), 'the buffers of the size before')
  assert.equal(resized.grids().length, 3, 'the scene’s made again, the water’s not')
  // The marking no longer from the froxels (here, no page marked at all).
  const off = await marking({ shadowMarkPagesUseFroxels: true })
  await off.encode(true)
  const held = off.grids()
  assert.deepEqual(await off.encode(true, { settings: { shadowMarkPixelPages: false } }), [])
  assert.ok(held.every((grid) => gone(off, grid)))
  // The marking no longer from the froxels, in a frame without a map.
  const empty = await marking({ shadowMarkPagesUseFroxels: true })
  await empty.encode(true)
  const heldEmpty = empty.grids()
  await empty.encode(true, { maps: 0, settings: { shadowMarkPagesUseFroxels: false } })
  assert.ok(heldEmpty.every((grid) => gone(empty, grid)))
  // The marking released.
  const released = await marking({ shadowMarkPagesUseFroxels: true })
  await released.encode(true)
  released.marked.destroy()
  assert.ok(released.grids().every((grid) => gone(released, grid)))
})

test('with no page marked for the view, no froxel kernel runs, whatever water was drawn', async () => {
  const m = await marking({ shadowMarkPixelPages: false, shadowMarkPagesUseFroxels: true })
  assert.deepEqual(await m.encode(true), [])
  assert.equal(m.grids().length, 0, 'no froxel buffer made')
})

test('a pixel has a water froxel where the water is nearer than the scene alone, in an orthographic view too', () => {
  const water = froxelBuildWgsl(true)
  assert.ok(water.includes('if(froxelWaterAt(deviceZ,'), 'the build asks it')
  const [, told] = /fn froxelWaterAt\(deviceZ:f32,at:vec2i\)->bool\{return (.*);\}/.exec(water)!
  assert.ok(!told!.includes('isOrtho'), 'the same rule in both views')
  const seen = new Function(
    'deviceZ',
    'scene',
    `return ${told!.replace('textureLoad(froxelScene,at,0)', 'scene')}`,
  ) as (deviceZ: number, scene: number) => boolean
  assert.equal(seen(0.5, 0.2), true, 'the water before the scene')
  assert.equal(seen(0.2, 0.2), false, 'the scene on the tiles of the water')
  assert.equal(seen(0.1, 0.2), false, 'water behind a hill')
  assert.equal(seen(0, 0.2), false, 'away from the tiles')
  assert.equal(seen(0, 0), false, 'the sky, whose depth an orthographic view does not leave out')
  assert.ok(!froxelBuildWgsl(false).includes('froxelScene'), 'the build of the scene reads none')
})
