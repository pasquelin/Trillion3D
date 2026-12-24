// The views of the reflections' state (#1598) on the screen: an image that draws one composes into the display colour, presented once the
// view is drawn over it (`reflectionDebugDrawn`, `composesOnCanvas`) — composed onto the canvas alone, or kept for its slot, the view's pass
// wrote a display colour nobody showed, and the stages' colours seen were the reflections' own light, carried through the denoiser's
// history; and each view paints only what this image wrote (`debugViewWgsl.ts`, the shipped WGSL run as JavaScript by `shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { presentationOf } from '../../frame/render/surfaceLighting.ts'
import { presentedRt } from '../../frame/render/presentedRt.fixture.ts'
import { REFLECTION_DEBUG_WGSL, REFLECTION_FRONT_DEBUG_WGSL } from './debugViewWgsl.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { turns, stepUntil } from '../../../../../tests/kit/turns.ts'
import { valid } from '../../gpu/core/wgslNames.fixture.ts'
import { createReflectionGrids } from './grids.ts'
import { encodeReflectionDebug } from './debugView.ts'
import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { gpuDeviceLedgerOf, installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { namesNoSession, sessionHandle } from '../../gpu/core/sessionHandle.ts'

test('an image that draws a view of the reflections composes offscreen; one whose grids no trace made, or that draws none, onto the canvas (kills: the views left out of the image’s target)', () => {
  const canvas = { canvas: true } as unknown as GPUTextureView
  const target = (diagnostic: string, gridsMade = true) =>
    presentationOf(
      presentedRt(canvas, diagnostic, null, {
        reflection: { traced: { peekGrids: () => (gridsMade ? {} : undefined) } },
      }),
      false,
    )
  assert.equal(target('beauty'), canvas, 'nothing over it')
  assert.equal(target('reflection-stages'), undefined, 'the stages over it')
  assert.equal(target('reflection-history'), undefined, 'the histories over it')
  assert.equal(target('reflection-history', false), canvas, 'no grid: no view is drawn')
})

/** The views' textures by their names in the program, each a stand-in its load reads from `textures`. */
const TEXTURES = ['reflectionFreshTexels', 'reflectionKeptHistory', 'reflectionLastHistory']

/** The views' painting of a render pixel (`reflectionStageAt`, `reflectionHistoryAt`), the texels each texture holds read from `textures`
 *  at the call, a block of one pixel, the setting's twelve images, the ray generation's test of the picked pixel answered `casts`. */
function views(textures: Record<string, unknown>, casts = true) {
  return shaderRun<{
    freshPack: (...words: unknown[]) => number[]
    historyPack: (...words: unknown[]) => number[]
    reflectionStageAt: (pixel: number[]) => number[]
    reflectionHistoryAt: (pixel: number[]) => number[]
  }>(
    REFLECTION_DEBUG_WGSL,
    ['freshPack', 'historyPack', 'reflectionStageAt', 'reflectionHistoryAt'],
    {
      ...Object.fromEntries(TEXTURES.map((name) => [name, { name }])),
      textureLoad: (texture: { name: string }) => textures[texture.name],
      reflectionView: { denoise: [12, 0, 0, 0] },
      reflectionBlock: () => [1, 1],
      reflectionPickedPixel: (g: number[]) => g,
      surfaceFlagsAt: () => 1,
      surfaceReflects: () => casts,
      reflectionPixelTraces: () => true,
    },
  )
}

const PIXEL = [3, 2]
const painted = (run: ReturnType<typeof views>, history = false) =>
  Array.from(history ? run.reflectionHistoryAt(PIXEL) : run.reflectionStageAt(PIXEL))

test('the view of the stages paints a texel’s stage where it cast a ray this image, and the image where it cast none, its fresh texel the last image’s, valid still (kills: the ray generation’s test dropped, the validity unread)', () => {
  const textures: Record<string, unknown> = {}
  const casting = views(textures)
  textures.reflectionFreshTexels = casting.freshPack([0, 1, 0], 2, false)
  assert.deepEqual(painted(casting), [0, 1, 0, 1], 'cast: the meshes’ green')
  assert.deepEqual(painted(views(textures, false)), [0, 0, 0, 0], 'cast none this image')
  textures.reflectionFreshTexels = [0, 0, 0, 0]
  assert.deepEqual(painted(casting), [0, 0, 0, 0], 'never written')
})

test('the view of the histories tells a history handed on by its words, the ones the accumulation read there, and paints nothing where a clear left none (kills: the history read unread, a history written taken for one handed on)', () => {
  const textures: Record<string, unknown> = {}
  const run = views(textures)
  const half = run.historyPack([0.1, 0.2, 0.3], 7.5, 0.01, 6, false, 0)
  textures.reflectionKeptHistory = half
  textures.reflectionLastHistory = half
  assert.deepEqual(painted(run, true), [0, 0, 1, 1], 'handed on as it stood')
  textures.reflectionLastHistory = run.historyPack([0.1, 0.2, 0.3], 7.5, 0.01, 5, false, 0)
  assert.deepEqual(
    painted(run, true),
    [0.5, 0.5, 0.5, 1],
    'written anew: half the setting’s images',
  )
  textures.reflectionKeptHistory = [0, 0, 0, 0]
  assert.deepEqual(painted(run, true), [0, 0, 0, 0], 'none: the image shows')
})

/** A session on `device` that shows the view `diagnostic` over a view of 8 × 4 pixels, whose reflections traced the front surface or not (`front`). */
function tracedRt(device: GPUDevice, diagnostic: string, front: boolean) {
  const view = (format: GPUTextureFormat) =>
    device
      .createTexture({
        size: [8, 4],
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      })
      .createView()
  const surface = () => ({
    flags: view('r32uint'),
    normals: view('rgba16float'),
    lobes: view('r32uint'),
  })
  const uniform = (size: number) =>
    device.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const grids = createReflectionGrids(device, 'opaque', [8, 4], true)
  return {
    context: {},
    run: { diagnostic },
    gpu: {
      targetSize: [8, 4],
      displaySize: [8, 4],
      displayView: view(DISPLAY_FORMAT),
      deferred: { uniform: uniform(256) },
      reflection: {
        uniform: uniform(1024),
        traced: { peekGrids: () => grids, grids, inputs: surface(), trace: { parity: 0 } },
        frame: { front: front ? {} : undefined },
        front: { grids: createReflectionGrids(device, 'front', [8, 4]), views: surface() },
      },
    },
  } as never
}

/** The passes an image of that session draws, each by its label. */
async function drawnViews(diagnostic: string, front: boolean) {
  const gpu = fakeDevice()
  const device = gpu.device as GPUDevice
  const rt = tracedRt(device, diagnostic, front)
  // The views' programs compiled off the frame: drawn by the image after they land.
  const drawn = () =>
    gpu.passDescriptors
      .map((pass) => pass?.label)
      .filter((label) => label?.startsWith('Trillion3D reflection views'))
  await stepUntil(
    () => {
      encodeReflectionDebug(rt, device, device.createCommandEncoder())
      return drawn().length > 0
    },
    40,
    turns,
    1,
  )
  await turns(4)
  const before = drawn().length
  encodeReflectionDebug(rt, device, device.createCommandEncoder())
  return drawn().slice(before)
}

test('the front surface’s program is the views’ own, compiled for its layer, and valid', () => {
  assert.ok(REFLECTION_FRONT_DEBUG_WGSL.includes('override REFLECTION_LAYER:u32=1u;'))
  assert.equal(
    REFLECTION_FRONT_DEBUG_WGSL.replace('REFLECTION_LAYER:u32=1u;', 'REFLECTION_LAYER:u32=0u;'),
    REFLECTION_DEBUG_WGSL,
  )
  valid(REFLECTION_FRONT_DEBUG_WGSL)
})

// Mutant (the views before #1342's): the opaque surface's state alone — a glass showed the stages and the history of the wall behind it,
// and a blob the front's resolve or history made could not be told from the opaque surface's.
for (const diagnostic of ['reflection-stages', 'reflection-history'])
  test(`${diagnostic}: an image that traced the front surface draws its state over the opaque one’s; one that traced none, the opaque one’s alone`, async () => {
    assert.deepEqual(await drawnViews(diagnostic, true), [
      `Trillion3D reflection views ${diagnostic}`,
      `Trillion3D reflection views ${diagnostic} front`,
    ])
    assert.deepEqual(await drawnViews(diagnostic, false), [
      `Trillion3D reflection views ${diagnostic}`,
    ])
  })

test('the views’ uniform a session’s device made is held by design: its close sweeps it as what it is there for, never as what its teardown forgot (kills: “a session’s teardown forgot 1 GPU resources, 16 B: Trillion3D reflection views” at every close of a page that drew the views)', () => {
  const gpu = fakeDevice()
  installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const handle = sessionHandle(gpu.device, '@t3d:1342')
  const session = installGpuDeviceLedger(handle.device, { base: gpuDeviceLedgerOf(gpu.device)! })
  const rt = tracedRt(gpu.device, 'reflection-stages', false)
  encodeReflectionDebug(rt, handle.device, handle.device.createCommandEncoder())
  const made = gpu.buffers.filter(({ label }) => label === 'Trillion3D reflection views')
  assert.equal(made.length, 1, 'the image made the views’ uniform')
  handle.release()
  assert.deepEqual(
    session.sweep().map(({ label }) => label),
    [],
  )
})
