// The hardware raster's stage that writes no depth (`VIS_OWN_DEPTH_FRAGMENT`), on a real world runtime on Dawn, on a device without
// the 64-bit atomic maximum (the page address's switch, `trillion3dGpuFeaturesOff`): the hardware raster then writes its identifiers
// and the scene's depth itself. The scenes (`populate`): a posed world with overdraw — a wall, a floor whose triangles cross the near
// plane, two opaque boxes before the wall, one through the other —, a cutout sheet before them (a graph's `opacityMask`, stripes along
// its first texture axis) and the edges of the near box as lines (coplanar layer 1, their depth raised over the faces they outline);
// with a sheet through the far box whose graph wires a `pixelDepthOffset` (`offset`); with tiled sheets the software raster draws
// at rest (`software`, `ownDepthScene.ts`'s `mosaic`); a world built to tie where something separates the surfaces, the pushed
// sheet on a sheet of its plane and a strip cut by both rasters (`tie`); and coplanar sheets of the software raster over hardware
// ones (`fight`), whose ties the export gives to the greater identifier, a row the cull's appends number. Each world is drawn
// until its cut is at rest (`cutAtRest`), then its targets are read back: the hardware raster's identifiers, the scene's depth and
// the visibility (both rasters merged).
// Two crossed sheets of one plane with nothing between them, hardware against hardware, are measured apart
// (`ownDepthCoplanarPage.ts`), on the worlds this page opens (`inWorld`, `heldTargets`); the scenes are `ownDepthScene.ts`'s.
// `kept` opens the world with every own-depth pipeline the engine asks made with the stage that writes its depth key instead
// (`VIS_FRAGMENT`, the same constants): the slots draw as before the stage existed.
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { FEATURE } from '../../../packages/sdk-browser/src/gpu/core/gpuCaps.ts'
import {
  VIS_FRAGMENT,
  VIS_OWN_DEPTH_FRAGMENT,
} from '../../../packages/sdk-browser/src/visibility/shader/visWgsl.ts'
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { openedSession, settleBy } from '../world/proofWorld.ts'
import { populate, type OwnDepthScene } from './ownDepthScene.ts'
import { inTurn } from '../../kit/turns.ts'
import { PROOF_QUALITY } from '../../kit/device/proofQuality.ts'

/** The longest a world's cut is given to come to rest (`cutAtRest`), in milliseconds. */
const REST_MS = 120_000

/** A world's case: its scene, and the own-depth stages drawn or not (`kept`: their slots draw with the stage that writes its key). */
export type OwnDepthCase = { scene: OwnDepthScene; kept: boolean }

/** What a world read: its three targets as words (row-major, render size), the own-depth pipelines the device made while it opened
 *  (none in a `kept` world: the engine asked them, the page made them with the stage that writes its key), whether its device had the
 *  64-bit word, and the errors it raised. */
export type OwnDepthReading = {
  ids: Uint32Array
  depth: Uint32Array
  visibility: Uint32Array
  size: [number, number]
  ownDepth: { opaque: number; cutout: number }
  wide: boolean
  errors: string[]
}

/** The page address's test switch that opens the session's device without the 64-bit atomic maximum (`gpuFeaturesOff`). */
const WITHOUT_WIDE_ATOMICS = `?trillion3dGpuFeaturesOff=${FEATURE.wideAtomics}`
/** What the devices made and raised, whichever world asked them (one device may serve two worlds in turn): the own-depth pipelines
 *  (their fragment's entry point), an opaque slot's (its mask test compiled out) and a cutout slot's; the newest texture of each
 *  label; the errors. Hooked on the prototypes: an adapter asked for before this page loaded opens its devices the same way. While
 *  a `kept` world opens (`keeping`), an own-depth pipeline asked is made with the stage that writes its key, its constants kept. */
const made = { opaque: 0, cutout: 0 }
const textures = new Map<string, GPUTexture>()
export const raised: string[] = []
let keeping = false
/** The world opening now, counted from 1; 0 between two worlds. */
let opening = 0,
  worlds = 0
{
  const device = GPUDevice.prototype as unknown as Proto
  // The device keeps its pipelines across the worlds it serves, keyed by their modules' text (`pipelineCache.ts`): a kept world's
  // own-depth pipelines, made with the other stage, would be served to the next world, and one world's to the next counted none.
  // Each world's visibility module is its own text — a comment naming it, written into the descriptor the engine notes —, so no
  // world binds another's pipelines.
  const createModule = device.createShaderModule!
  device.createShaderModule = function (this: object, ...args: never[]) {
    const descriptor = args[0] as GPUShaderModuleDescriptor
    if (opening && descriptor.code.includes(VIS_OWN_DEPTH_FRAGMENT))
      descriptor.code += `\n// own-depth proof world ${opening}`
    return createModule.apply(this, args)
  }
  for (const name of ['createRenderPipeline', 'createRenderPipelineAsync']) {
    const original = device[name]
    device[name] = function (this: object, ...args: never[]) {
      const descriptor = args[0] as GPURenderPipelineDescriptor
      const { fragment } = descriptor
      if (fragment?.entryPoint !== VIS_OWN_DEPTH_FRAGMENT) return original.apply(this, args)
      if (keeping)
        return original.call(this, {
          ...descriptor,
          fragment: { ...fragment, entryPoint: VIS_FRAGMENT },
        } as never)
      if (fragment.constants?.MASKED === 0) made.opaque++
      else made.cutout++
      return original.apply(this, args)
    }
  }
  hookAfter(device, 'createTexture', (_, [descriptor], texture) => {
    const label = (descriptor as GPUTextureDescriptor).label
    if (label) textures.set(label, texture as GPUTexture)
  })
  hookAfter(
    GPUAdapter.prototype as unknown as Proto,
    'requestDevice',
    (_, __, granted) =>
      void (granted as Promise<GPUDevice>).then((d) =>
        d.addEventListener('uncapturederror', (event) => raised.push(event.error.message)),
      ),
  )
}

/** The words of `ids` (r32uint), `depth` (depth32float) and `visibility` (r32uint), read by one compute pass into a copyable buffer. */
async function readTargets(
  device: GPUDevice,
  ids: GPUTexture,
  depth: GPUTexture,
  visibility: GPUTexture,
) {
  const [width, height] = [ids.width, ids.height]
  const module = device.createShaderModule({
    code: `@group(0) @binding(0) var ids:texture_2d<u32>;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var vis:texture_2d<u32>;
@group(0) @binding(3) var<storage,read_write> out:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) p:vec3u){
 let size=textureDimensions(ids);
 if(p.x>=size.x||p.y>=size.y){return;}
 let i=p.y*size.x+p.x;let n=size.x*size.y;
 out[i]=textureLoad(ids,p.xy,0).r;
 out[n+i]=bitcast<u32>(textureLoad(depth,p.xy,0));
 out[2u*n+i]=textureLoad(vis,p.xy,0).r;
}`,
  })
  const words = Uint32Array.from(
    await computeReadback(
      device,
      await device.createComputePipelineAsync(autoKernel(module)),
      3 * 4 * width * height,
      [ceilDiv(width, 8), ceilDiv(height, 8)],
      { inputs: [ids.createView(), depth.createView(), visibility.createView()], words: 'u32' },
    ),
  )
  const n = width * height
  return {
    ids: words.slice(0, n),
    depth: words.slice(n, 2 * n),
    visibility: words.slice(2 * n),
    size: [width, height] as [number, number],
  }
}

/** A world opened on a device without the 64-bit word, drawn as before the stage (`kept`) or with it, on a black background, handed
 *  to `body`, then disposed. */
export async function inWorld<T>(
  kept: boolean,
  body: (world: ReturnType<typeof createWorld>) => Promise<T>,
) {
  const address = location.search
  keeping = kept
  opening = ++worlds
  location.search = WITHOUT_WIDE_ATOMICS
  // The bench's display size.
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const world = createWorld(canvas, {
    quality: PROOF_QUALITY,
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
  })
  try {
    await world.ready
    world.scene.background = math.color('#000000')
    return await body(world)
  } finally {
    keeping = false
    opening = 0
    location.search = address
    world.dispose()
    canvas.remove()
  }
}

/** A frame of `world` asked (`world.render`), and its metrics where the world decided an image for it — drawn, or held still,
 *  which moves the world's image number on —; null where the frame was put off till the world can draw it, the metrics then the
 *  last image's. An engine that numbers no image is read as before, each frame its own. */
function decided(world: ReturnType<typeof createWorld>) {
  const before = lastFrameOf(world)?.image
  world.render()
  const metrics = lastFrameOf(world)
  return metrics && (metrics.image == null || metrics.image !== before) ? metrics : null
}

/** What a held image shows of its cut: its clusters and triangles, the pages resident and the pages loaded so far. */
export type CutReading = Pick<
  FrameMetrics,
  'clusters' | 'selectedTriangles' | 'residentPages' | 'pageLoads'
>
const cutOf = (m: FrameMetrics): CutReading => ({
  clusters: m.clusters,
  selectedTriangles: m.selectedTriangles,
  residentPages: m.residentPages,
  pageLoads: m.pageLoads,
})
const cutShown = (m: FrameMetrics) => Object.values(cutOf(m)).join()

/**
 * `world` drawn until its cut is at rest, the metrics of its held image: the pages its view reads resident (`awaitPages`), three
 * images in a row held still (`settleBy`) with no page loading and no request the streaming still walks, then the pages awaited
 * once more and the next image held still on the same cut. A count of still images alone is not a rest: the first world of a scene
 * was counted still and read with a surface at a coarser level, drawn by the hardware raster, where the next worlds of the scene
 * drew its finer one in software. A world that never comes to rest, or whose page budget holds its cut coarser than
 * it asks, is no image to compare: refused by name. The wait for the pages is the world's own, its meshes' coarser levels landed
 * (`world.awaitPages`): a world read with a mesh still on its one level rests on another cut than one read after. A rest is the
 * world's own: that two worlds rest on one cut is the comparing proof's to hold.
 */
async function cutAtRest(world: ReturnType<typeof createWorld>, device: GPUDevice) {
  const start = performance.now()
  while (performance.now() - start < REST_MS) {
    await world.awaitPages()
    const held = await settleBy(device, () => decided(world), 3)
    // Held by no frame of the settle's: the auto exposure adapts by the clock, which a quick device's frames outrun; the world
    // is drawn on till it rests, within the rest's time.
    if (!held) continue
    if (held.coverageBudgetLimited) throw new Error('the page budget holds the cut coarser')
    if (held.pagesLoading || held.residencyRequestsWalked) continue
    await world.awaitPages()
    const again = await settleBy(device, () => decided(world), 1)
    if (again && cutShown(again) === cutShown(held)) return again
  }
  throw new Error(`the world never came to rest in ${REST_MS / 1000} s`)
}

/** `world` drawn until it opens and its cut is at rest (`cutAtRest`), its targets read, its device, and the cut its held image
 *  shows. */
export async function heldTargets(world: ReturnType<typeof createWorld>) {
  const device = (await openedSession(world, { waitFirst: true })).gpuDevice
  if (!device) throw new Error('the world holds no device')
  const rest = await cutAtRest(world, device)
  await device.queue.onSubmittedWorkDone()
  const target = (label: string) => {
    // A label carries its session's mark (`@t3d:n`): the newest session's comes last.
    const texture = [...textures].findLast(([name]) => name.split(' @')[0] === label)?.[1]
    if (!texture)
      throw new Error(
        `no ${label} target (64-bit word ${device.features.has(FEATURE.wideAtomics)}; made: ${[...textures.keys()].join(', ')})`,
      )
    return texture
  }
  const read = await readTargets(
    device,
    target('Trillion3D hardware raster identifiers'),
    target('Trillion3D opaque depth'),
    target('Trillion3D visibility'),
  )
  return { ...read, device, cut: cutOf(rest) }
}

/** One world of `scene`, held, its targets read. */
export async function shot({ scene, kept }: OwnDepthCase): Promise<OwnDepthReading> {
  const before = { ...made },
    errors = raised.length
  return inWorld(kept, async (world) => {
    populate(world, scene)
    const { device, ...read } = await heldTargets(world)
    return {
      ...read,
      ownDepth: { opaque: made.opaque - before.opaque, cutout: made.cutout - before.cutout },
      wide: device.features.has(FEATURE.wideAtomics),
      errors: raised.slice(errors),
    }
  })
}

/** Every case of `cases`, one world after the other. */
export const run = (cases: OwnDepthCase[]) => inTurn(cases, shot)
