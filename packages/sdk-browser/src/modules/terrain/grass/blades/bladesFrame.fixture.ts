// The blades of an image on the tests' device (`bladesFrame.ts`): a session's runtime over a fake
// device, a variety of blades on the hills, a camera over them, the programs made ready.
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { trackSettings } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { engineCameraAt } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { createGraphFrame } from '../../../../frame/render/graphFrame.ts'
import { stampMainImage } from '../../../../frame/prepare/timing.ts'
import { hizSceneDepthPipelines } from '../../../../visibility/hiz/gpu/pipelines.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { GrassBladesEntry, GrassBladesStore } from '../bladesStore.ts'
import type { Terrain } from '../../terrain.ts'
import { createMeadowPushers } from './pushersApi.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { bladeSeedStages } from './seedPass.ts'
import { bladeDrawPrograms } from './bladePass.ts'
import { BLADE_CARD_RANGE } from './seedWgsl.ts'

export const blades = checkedGrass({ layer: 'grass', varieties: [{ blades: {} } as never] }, [
  { name: 'rock' },
  { name: 'grass' },
]).blades[0] as CheckedBlades

/** A camera 2 m over the hills' middle, pitched a little down. */
export function camera() {
  const a = -0.3
  const world = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0]
  return engineCameraAt([...world, 24, 8, 30, 1], {
    fov: 60,
    aspect: 4 / 3,
    near: 0.1,
    far: 1000,
    zoom: 1,
  })
}

/** A session's runtime over a fake device: the world's blades `store`, its clock, the surfaces
 *  with a thin layer, the pyramid's level 0 their size. */
export function session(store: GrassBladesStore) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const texture = (format: GPUTextureFormat, layers: number) =>
    device.createTexture({
      size: [64, 48, layers],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
  const colours = texture('rgba16float', 4),
    words = texture('r32uint', 1),
    level0 = texture('r32float', 2),
    depthTexture = texture('depth32float', 1)
  const surfaceViews = [0, 1, 2].map((layer) =>
    colours.createView({ dimension: '2d', baseArrayLayer: layer }),
  )
  surfaceViews.push(words.createView({ dimension: '2d', baseArrayLayer: 0 }))
  const levels = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM })
  const builds: string[] = []
  const depthView = depthTexture.createView()
  const depth = {
    resources: [
      level0.createView({ dimension: '2d-array' }),
      level0.createView(),
      { buffer: levels },
    ],
  }
  const clock = new Float64Array([10])
  const shown = {}
  const rt = {
    // Tracked, as a session's is: a setting is read once a write, not at each read.
    context: trackSettings({ grassBlades: store, worldClock: clock, windSpeed: 3 }),
    run: {
      frame: 1,
      images: 1,
      viewImages: 1,
      diagnostic: 'beauty',
      hizPyramidFresh: true,
      gpuDrawCalls: 0,
    },
    timing: { clock: { images: 1, startMs: 0 }, mainImage: 0 },
    // One view, the main: what a session's close walks (`releaseEveryView`).
    views: { active: shown, main: shown, persistent: [] },
    gpu: {
      // The session's handle: what its close gives the blades' own back on (`releaseSlotsHeld`).
      device,
      viewKey: {},
      surfaces: {
        width: 64,
        height: 48,
        colours,
        words,
        layers: 3 << 8,
        hasSubsurface: true,
        views: () => surfaceViews,
        subsurfaceView: colours.createView({ dimension: '2d', baseArrayLayer: 3 }),
      },
      depthView,
      targetSize: [64, 48],
      reflection: undefined,
    },
    vis: {
      // The graph frame the fifth range's and the tufts' pixels are cut by.
      graphFrame: createGraphFrame(),
      gpuHiz: {
        level0,
        depth: () => depth,
        // The build over the scene's depth, named by what it reads and the layers it builds.
        encodeFromDepth: (
          open: { pass: GPUComputePassEncoder },
          view: GPUTextureView,
          full: boolean,
        ) => {
          builds.push(
            view !== depthView ? 'another view' : full ? 'full over depth' : 'pyramid over depth',
          )
          open.pass.dispatchWorkgroups(1)
          return true
        },
      },
    },
  } as unknown as WebgpuPagesRuntime
  stampMainImage(rt)
  return { fake, device, rt, clock, builds }
}

/** The world's next image, as its frame stamps it before any view (`stampMainImage`). */
export function nextImage(rt: WebgpuPagesRuntime) {
  ;(rt.timing.clock as { images: number }).images++
  // The view's counted images, as a drawn image counts them (`advanceImageNumber`).
  rt.run.images++
  rt.run.viewImages++
  stampMainImage(rt)
}

export function grassOn(samples = hillsTerrain(1.5, 4)) {
  // A material as a terrain always has: the lay reads its relief (`reliefOf`, `normalScale`).
  const land = Object.assign(new Group(), {
    material: material.meshStandard(),
  }) as unknown as Terrain
  const entry: GrassBladesEntry = {
    land,
    samples,
    layer: 1,
    grass: 'meadow',
    variety: blades,
    pushers: createMeadowPushers(),
    covered: true,
  }
  const store: GrassBladesStore = { entries: [entry], revision: 1, pushers: null }
  return { store, entry }
}

/** Every program an image of the blades binds made, the tufts' cards' among them where `tufts`. */
export async function ready(device: GPUDevice, tufts = true) {
  const draw = bladeDrawPrograms(device)
  const seal = hizSceneDepthPipelines(device)
  const ranges = draw.ranges.filter((_, r) => tufts || r !== BLADE_CARD_RANGE)
  await Promise.all(
    [...bladeSeedStages(device), ...ranges, draw.push, seal.build, seal.full].map((p) =>
      p.prepare(),
    ),
  )
}
