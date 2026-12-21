import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import { SHADE_UNIFORM } from '../../../visibility/shader/uniformLayout.ts'
import { SHADE_UNIFORM_BYTES } from '../../../visibility/shader/request.ts'
import { createShadeBins, type ShadeBins } from '../../../materials/classes/shadeBins.ts'
import { createSurfaceBuffer } from '../../../materials/surface/surfaceAllocation.ts'
import {
  SURFACE_BYTES_PER_PIXEL,
  type SurfaceBuffer,
} from '../../../materials/surface/surfaceBuffer.ts'
import { SUBSURFACE_TARGET } from '../../../materials/surface/subsurface.ts'
import { PHYSICAL_LOBES_TARGET } from '../../../materials/surface/physicalLobes.ts'
import { shadeBindEntries, type ShadeBindResources } from '../../../gpu/bind/bindEntries.ts'
import { createWebgpuBindIdentity, entriesReady } from '../../../gpu/bind/bindIdentity.ts'
import { liveResources } from '../../../gpu/bind/liveEntries.ts'
import { shadeResources } from '../../../gpu/bind/shadeBindings.ts'
import type { OpenPass } from '../../../gpu/core/lazyComputePass.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { classesLanded } from '../../deferred/fullscreen.ts'
import { imprintClassesCompiled } from './imprintClasses.ts'
import type { ShadeClasses } from '../../../visibility/passes/shadePipelines.ts'
import type { ImprintImage } from './raster.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/**
 * THE SHADING OF A CAPTURE: the engine's material classes shade the surfaces an imprint raster drew
 * (`raster.ts`) as they shade the image's — one compute stage a class over the texels of its bin —,
 * into surfaces of the capture atlas's size: the base colour and metalness, the normal and
 * roughness, the emission, the thin sheets' transmission colour, the lobes (a clear coat's weight and roughness, which the
 * imprint's colour takes the haze of its coat from). What the classes need beside is the capture's own, a second set of what
 * the image's shading holds: its identifiers (`ids`) in the place of the image's visibility buffer, its
 * page table, its view as the resolve's uniform and its bins. The geometry, the
 * materials, the textures and the graphs are the scene's, bound as the image's own group binds them.
 *
 * The capture's classes write the emission layer whether the image's do or not (`imprints`):
 * an imprint keeps the emission of its surface. The texture feedback is not written: a capture asks
 * for no texture a view would not. The shading places a texel on its triangle by the view of its row
 * (`IMPRINT_VIEWS`, `../../../visibility/shader/pixelTriangleWgsl.ts`): the records of the views are
 * in the rows of the identifier texture past the image (`imprintRasterWgsl.ts`), so the pages of every
 * view of the image are shaded in one go.
 */

/** The group 0 of the classes over an image's identifiers and rows, made again when what it binds moved. */
function createShadeGroup(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  uniform: GPUBuffer,
  surfaces: SurfaceBuffer,
) {
  const current: { ids?: GPUTextureView; rows?: GPUBuffer } = {}
  const base = shadeResources(rt)
  const resources = liveResources<ShadeBindResources>({
    visView: () => current.ids,
    cache: () => base.cache,
    position: () => base.position,
    uv: () => base.uv,
    normal: () => base.normal,
    pageTable: () => current.rows,
    textures: () => base.textures,
    sampler: () => base.sampler,
    uniform: () => uniform,
    material: () => base.material,
    lobes: () => surfaces.lobesView,
    voxelSteps: () => base.voxelSteps,
    frame: () => base.frame,
  })
  const identity = createWebgpuBindIdentity()
  let group: GPUBindGroup | undefined
  return (image: ImprintImage, ids: GPUTextureView) => {
    current.ids = ids
    current.rows = image.rows
    const layout = rt.vis.shadeBindGroupLayout
    if (!layout) return undefined
    const entries = (identity.entries[0] ??= shadeBindEntries(resources))
    if (identity.entriesMoved(layout)) group = undefined
    if (!group && entriesReady(entries)) group = device.createBindGroup({ layout, entries })
    return group
  }
}

/** The resolve's uniform for `image` into `words`: the image's own words, the page count its, and a
 *  capture of imprints: each row is placed by its own view, on the atlas's side. */
function writeUniform(
  rt: WebgpuPagesRuntime,
  words: Float32Array,
  ints: Uint32Array,
  image: ImprintImage,
  side: number,
) {
  const at = SHADE_UNIFORM.at
  words.set(rt.vis.shadeUniPacked)
  words[at.viewport] = words[at.viewport + 1] = side
  words[at.pixelRatio] = 1
  words[at.mipBias] = 0
  ints[at.pageCount] = image.rowCount
  ints[at.mode] = 0
  ints[at.feedback] = 0
}

/** The uniform buffer of the resolve. */
const createResolveUniform = (device: GPUDevice) =>
  uniformBuffer(device, 'Trillion3D imprint capture resolve uniform', SHADE_UNIFORM_BYTES)

/** Each class of `classes` over `keys` shaded over its bin of `bins`, in `pass`: one the device
 *  refused skipped, its imprints unshaded, as the image's surfaces are (`materialPasses.ts`). */
function dispatchClasses(
  pass: GPUComputePassEncoder,
  classes: ShadeClasses,
  bins: ShadeBins,
  keys: ImprintImage['classKeys'],
) {
  for (let at = 0; at < keys.length; at++) {
    const stage = classes.of(keys[at]!)
    if (!stage.ready) continue
    pass.setPipeline(stage.get()!)
    bins.dispatch(pass, at)
  }
}

/** The surfaces the classes write for a capture atlas of `side` texels: the emission and occlusion, the subsurface and the lobes. */
const createShadeSurfaces = (device: GPUDevice, side: number): SurfaceBuffer =>
  createSurfaceBuffer(device, side, side, { emissiveAo: true, subsurface: true, lobes: true })

/** The capture's bins, compiled off the frame: the capture shades once they are ready; what
 *  stopped them, none while they are or are being made. Bins that land once the shading is
 *  disposed (`dispose`), as an atlas remade while they compiled, are disposed as they land.
 *  @internal */
export function shadeBinsAhead(
  device: GPUDevice,
  create: (device: GPUDevice) => Promise<Pick<ShadeBins, 'dispose'>> = createShadeBins,
) {
  const made: { bins?: ShadeBins; failure?: unknown; disposed?: boolean } = {}
  void create(device).then(
    (bins) => {
      if (made.disposed) bins.dispose()
      else made.bins = bins as ShadeBins
    },
    (error: unknown) => void (made.failure = error),
  )
  return made
}

/** The capture's shading, made for a capture atlas of `side` texels. */
export function createImprintShading(rt: WebgpuPagesRuntime, device: GPUDevice, side: number) {
  const made = shadeBinsAhead(device)
  const surfaces = createShadeSurfaces(device, side)
  const uniform = createResolveUniform(device)
  const words = new Float32Array(SHADE_UNIFORM.words)
  const ints = new Uint32Array(words.buffer)
  const groupOf = createShadeGroup(rt, device, uniform, surfaces)
  const classesCompiled = imprintClassesCompiled(rt, device)
  return joined({
    /** The bytes the surfaces hold: what the budget is asked for beside the atlases. */
    bytes: surfaces.allocationBytes,
    /** The surfaces the classes write, which the resolve reads. */
    surfaces,
    /** Whether the capture can be shaded now: its bins are compiled, the group layout of the shade
     *  is made and its classes landed (`imprintClassesCompiled`), started meanwhile, no frame held
     *  on them. */
    get ready() {
      const landed = classesCompiled()
      return !!made.bins && !!rt.vis.shadeBindGroupLayout && landed
    },
    /** What stopped the bins from being made, none while they are or are being. */
    get failure() {
      return made.failure
    },
    /**
     * Shades the texels of `image`, drawn into `ids` — the surfaces written where `ids` is not 0 —, as
     * dispatches of `open`: the bins of its classes, each class over its bin. False when the capture
     * cannot be shaded yet.
     */
    shade(open: OpenPass, image: ImprintImage, ids: GPUTextureView) {
      const own = made.bins
      if (!own || !rt.vis.shadeClasses) return false
      const g = groupOf(image, ids)
      if (!g || !image.classKeys.length) return false
      // The classes of the capture compile off the frame, none asked: one still compiling holds
      // the whole shade back, one refused is skipped (`dispatchClasses`).
      const classes = rt.vis.shadeClasses.imprints()
      if (!classesLanded(classes, image.classKeys)) return false
      writeUniform(rt, words, ints, image, side)
      device.queue.writeBuffer(uniform, 0, words)
      own.assign(image.classKeys, false)
      own.layFor(side, side)
      own.encodeFromIds(open, ids, image.rows, uniform, side, side)
      const pass = open.pass
      pass.setBindGroup(0, g)
      pass.setBindGroup(1, own.outputs(surfaces, undefined))
      dispatchClasses(pass, classes, own, image.classKeys)
      return true
    },
    dispose() {
      surfaces.dispose()
      retire(device, uniform)
      made.disposed = true
      made.bins?.dispose()
      made.bins = undefined
    },
  })
}

/** The capture's shading (`createImprintShading`). */
export type ImprintShading = ReturnType<typeof createImprintShading>

/** The bytes the surfaces of a capture atlas of `side` texels hold, before they are made: what the
 *  budget is asked for beside the atlases. */
export const imprintShadingBytes = (side: number) =>
  side * side * SURFACE_BYTES_PER_PIXEL +
  SUBSURFACE_TARGET.bytes(side, side, true) +
  PHYSICAL_LOBES_TARGET.bytes(side, side, true)
