// The visibility raster's lots of the second FPS train (#1339, track A), on a real world runtime on Dawn, on a device without the
// 64-bit atomic maximum (`inWorld`, `ownDepthPage.ts`: Chrome's path, the only one the lots act on): a world drawn as the lots draw
// it, against the same world drawn without one of their steps — its cutout clusters unordered (`unordered`, `depthBucketing` off),
// or a module the engine makes given back the text a step replaced (`REWRITES`: each the step's text and the one before it, put
// back as the module is made) —, and against itself (the witness). The scene (`populateCutouts`), its surfaces the software raster
// draws tiled as the own-depth proof's are (`ownDepthScene.ts`, `mosaic`: tiles of six centimetres a gap apart, which the cut keeps
// at rest where a finely cut plane rests on its exact root): the wall and the floor; software against hardware in one plane — a
// cutout strip and an opaque one laid exactly on the floor, a cutout sheet laid exactly on the wall —, where a fragment of each
// raster meets the other's at the same depth; three cutout sheets one before the other (stripes of three widths, so each lets the
// ones behind it through), an opaque sheet through them, a sheet whose graph pushes its depth through the nearest one; the
// own-depth proof's tie, the pushed sheet on a sheet of its plane; a coarse cutout sheet near the camera that the hardware raster
// draws; and one continuous surface both rasters draw, along edges its halves share (`seamSheet.ts`: a relief the cut keeps, the
// software raster's, beside a fan of long flat triangles, the hardware raster's), where each world counts what each raster won and
// the cracks between them (`seamCounts`). The depth buckets are spread over the scene's few metres (the default span starts at
// ten: every sheet would share the first bucket). Each world is drawn until its cut is at rest, then its targets and the cut its
// held image shows are read back (`heldTargets`).
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { heldTargets, inWorld, raised, type CutReading } from './ownDepthPage.ts'
import { mosaic, place, pushed, strip, surface } from './ownDepthScene.ts'
import type { TargetReading } from './readings.ts'
import { restTerms, type RestTerms } from './restTerms.ts'
import { SEAM_AT, seamBox, seamCounts, seamSheet, type SeamCounts } from './seamSheet.ts'

/** A world's variant: drawn as the lots draw (`lot`), or without one of their steps: the cutout
 *  clusters unordered (`unordered`), an opaque row's depth read before its write (`readsOpaque`),
 *  the identifier phase's test an atomic load of the plane of keys (`atomicIds`), the plane of keys
 *  not seeded with the hardware raster's depth (`unseeded`: the seed's kernel writes nothing); or
 *  without them all at once, as before the lots (`before`). */
export type RasterVariant =
  'lot' | 'unordered' | 'readsOpaque' | 'atomicIds' | 'unseeded' | 'before'

/** What a world read: its targets, the cut its held image shows and what it rests on (`restTerms`), what each raster won about
 *  the seam of the surface both draw and its cracks (`seamCounts`); how many modules of the software raster its device made, how
 *  many rewrites took and the ones whose step's text a module lacked; how many times a compute pass set the hardware depth's
 *  seed; its errors. */
export type RasterReading = TargetReading & {
  cut: CutReading
  rest: RestTerms
  seam: SeamCounts
  modules: number
  rewritten: number
  missing: string[]
  seeds: number
  errors: string[]
}

/** A rewrite of the modules the engine makes under `label`: the step's text `lot`, given back the text `before` it replaced. */
type Rewrite = { label: string; lot: string; before: string }
/** The software raster's module label (`../../../packages/sdk-browser/src/visibility/raster/raster.ts`), and the hardware depth's
 *  seed's, its module's and its pipeline's (`depthSeed.ts` there). */
const RASTER_MODULE = 'Trillion3D software raster',
  DEPTH_SEED_LABEL = 'Trillion3D software depth seed'

/** The steps a module's text holds, each given back the text it replaced: an opaque row's blind write, the identifier phase's
 *  read of level 0, the seed's store. */
const READS_OPAQUE: Rewrite = {
    label: RASTER_MODULE,
    lot: '(ids||cutout)&&!rasterPasses(offset,pixel,key,ids)',
    before: '!rasterPasses(offset,pixel,key,ids)',
  },
  ATOMIC_IDS: Rewrite = {
    label: RASTER_MODULE,
    lot: 'if(ids){return textureLoad(finalDepth,pixel,0).r==bitcast<f32>(key);}',
    before: '',
  },
  UNSEEDED: Rewrite = {
    label: DEPTH_SEED_LABEL,
    lot: 'work[pixelOffset(p)]=bitcast<u32>(textureLoad(hwDepth,vec2i(p),0))&0x7fffffffu;',
    before: '',
  }

/** Each variant's rewrites: none for the lots themselves, nor for the unordered world, which turns a setting off; every one for
 *  the world as before the lots, which turns that setting off too. */
const REWRITES: Record<RasterVariant, readonly Rewrite[]> = {
  lot: [],
  unordered: [],
  readsOpaque: [READS_OPAQUE],
  atomicIds: [ATOMIC_IDS],
  unseeded: [UNSEEDED],
  before: [READS_OPAQUE, ATOMIC_IDS, UNSEEDED],
}
/** The variants whose cutout clusters are drawn unordered (`depthBucketing` off). */
const UNORDERED: readonly RasterVariant[] = ['unordered', 'before']

/** The rewrites of the world opening now, and what its device made and set. */
let rewriting: readonly Rewrite[] = []
const tally = { modules: 0, rewritten: 0, missing: [] as string[], seeds: 0 }
hookAfter(GPUComputePassEncoder.prototype as unknown as Proto, 'setPipeline', (_, [pipeline]) => {
  if ((pipeline as GPUComputePipeline).label.includes(DEPTH_SEED_LABEL)) tally.seeds++
})
{
  const device = GPUDevice.prototype as unknown as Proto
  const original = device.createShaderModule!
  device.createShaderModule = function (this: object, ...args: never[]) {
    const descriptor = args[0] as GPUShaderModuleDescriptor
    const label = descriptor.label ?? ''
    if (label.includes(RASTER_MODULE)) tally.modules++
    let { code } = descriptor
    for (const { label: of, lot, before } of rewriting) {
      if (!label.includes(of)) continue
      if (!code.includes(lot)) {
        tally.missing.push(`${of}: ${lot}`)
        continue
      }
      code = code.split(lot).join(before)
      tally.rewritten++
    }
    if (code === descriptor.code) return original.apply(this, args)
    return original.call(this, { ...descriptor, code } as never)
  }
}

/** Stripes along the first texture axis, `count` of them, a third of each cut away. */
const stripes = (count: number) =>
  surface('#e0e040', (g) =>
    g.output(
      'opacityMask',
      g.frac(g.multiply(g.componentMask(g.texCoord(), 'r'), g.constant(count))),
    ),
  )

/** The cutout sheets one before the other: where, turned how far about the vertical, how many stripes. */
const SHEETS: [number, number, number, number, number][] = [
  [-0.3, 0.1, -2.2, 0.2, 5],
  [0.1, -0.1, -1.6, -0.2, 7],
  [-0.1, 0.2, -1.0, 0.3, 4],
]
/** Where the own-depth proof's tie lies, and how it is turned. */
const TIE: [[number, number, number], [number, number, number]] = [
  [0.9, -0.2, -1.6],
  [-0.3, -0.3, 0],
]

/** The cutout scene (above), its clusters ordered by depth bucket unless `unordered`. */
export function populateCutouts(world: ReturnType<typeof createWorld>, unordered: boolean) {
  world.depthBucketsMinZ = 0.5
  world.depthBucketsMaxZ = 20
  world.depthBucketing = !unordered
  place(world, geometry.plane(9, 7), surface('#8090a0'), [0, 0, -3])
  place(world, geometry.plane(30, 30).rotateX(-HALF_PI), surface('#606060'), [0, -1.2, 0])
  // Software against hardware in one plane: a fragment of each at the same depth. The strip is the own-depth proof's
  // (`ownDepthScene.ts`), from under the camera to the wall: the software raster draws it past its first metres.
  place(world, strip(), stripes(24), [0.6, -1.2, -3])
  place(world, strip(), surface('#40e0e0', undefined, true), [-0.9, -1.2, -3])
  place(world, mosaic(2.4, 1.8, 32, 24), stripes(9), [1.2, 0.8, -3])
  for (const [x, y, z, turn, count] of SHEETS)
    place(world, mosaic(1.6, 1.2, 20, 15), stripes(count), [x, y, z], [0, turn, 0])
  place(world, mosaic(1.2, 0.9, 16, 12), surface('#e0a040'), [0.5, 0, -1.9], [0, -0.9, 0])
  place(world, mosaic(1, 1, 13, 13), pushed(), [-0.5, -0.1, -1.0], [-0.4, 0.2, 0])
  place(world, geometry.plane(1.4, 1.4), surface('#e040e0'), ...TIE)
  place(world, geometry.plane(1.4, 1.4), pushed(), ...TIE)
  place(world, geometry.plane(1.2, 0.8), stripes(3), [0.6, 0.3, 1.2], [0.1, -0.3, 0])
  place(world, seamSheet(), surface('#a0c060'), SEAM_AT)
  world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#404040', intensity: 1 }))
  world.camera.set({ position: [0.3, 0.4, 3], target: [-0.1, 0, -1], fov: 50 })
}

/** One world of `variant`, held, its targets read. */
export async function shot(variant: RasterVariant): Promise<RasterReading> {
  const errors = raised.length
  tally.modules = tally.rewritten = tally.seeds = 0
  tally.missing = []
  rewriting = REWRITES[variant]
  try {
    return await inWorld(false, async (world) => {
      populateCutouts(world, UNORDERED.includes(variant))
      const { ids, depth, visibility, size, cut } = await heldTargets(world)
      const rest = restTerms(world)
      const seam = seamCounts({ ids, depth, visibility, size }, seamBox(world, size))
      const made = { ...tally, errors: raised.slice(errors) }
      return { ids, depth, visibility, size, cut, rest, seam, ...made }
    })
  } finally {
    rewriting = []
  }
}

/** Every variant of `variants`, one world after the other. */
export async function run(variants: RasterVariant[]) {
  const readings: RasterReading[] = []
  for (const variant of variants) readings.push(await shot(variant))
  return readings
}
