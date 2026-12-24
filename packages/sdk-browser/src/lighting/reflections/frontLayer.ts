/**
 * THE TRANSPARENTS' FRONT LAYER, the one producer of what the reflections know of the transparents.
 * Each pixel has two surfaces a ray or a reflection meets: the opaque one, and the nearest
 * transparent one. The front pass (`../../blend/frontPass.ts`) draws every transparent run once
 * more, before the depth pyramid and the trace, depth-tested and written over a copy of the opaque
 * depth, its fragment writing no colour (`../../blend/frontStageWgsl.ts`):
 *
 * - a fragment that covers its pixel (`REFLECTION_FRONT_COVERAGE`) writes its depth, a step behind
 *   the surface, into the front layer of the Hi-Z's level 0 (`GpuHiz.front`), which the full build
 *   folds in (`hizFrontDepth`): the same march, pyramid and radiance answer a pane as a wall, this
 *   very image's, for the reflections and the lights' screen rays alike;
 * - a fragment that reflects (lit, of the physical model) writes the surface the trace reads, as the
 *   surface buffer holds the opaque one's: its flags, its normal and roughness, its lobes — where the settings trace the front
 *   layer (`ReflectionSettings.frontLayer`, `reflectionFrontLayer`: on by default from the level `high`, always at
 *   `cinematic`); without it the pass writes the covering depth alone and no front surface is traced.
 *
 * The nearest of the fragments that do either is kept (its depth, `depth`); a device that holds fewer
 * colour bytes a sample than the lit layer's five targets take draws it in two passes, the base colour
 * in the second at depth equal (`FRONT_SPLIT_OUTPUTS`, `../../blend/frontStage.ts`). The trace answers the
 * front surface as the opaque one (`../../modules/reflections/trace/trace.ts`), on its own grids (`grids`) and history, through the
 * view's resolved pixels after the opaque one; its last pass (`bilateralWgsl.ts`) writes its radiance
 * here (`traced`), both lobes' on a shared exponent. A forward fragment whose depth
 * is the front depth, in an image whose trace answered the front (`reflectionView.front.x`), reads its
 * reflection there, one load; any other — a surface behind the front one — reads the chain without
 * the scene trace: the screen, the probes and the environment, never a ray.
 *
 * Made with the reflection (`gpu.ts`): its depth and flags at the view's size where the scene has
 * blends, a texel without; its normals, lobes, grids and radiance a texel until the first pass of a
 * transparent that reflects (`begin`), then the view's size, kept.
 *
 * Cost, for N pixels of the view, F transparent fragments drawn and T front pixels that reflect: the
 * front pass's 4N-byte depth copy, its N-texel clear of the Hi-Z front layer and its F fragments — the
 * base map's read, the material's where they reflect, no lighting —; the trace over the view, T pixels
 * traced, reused and accumulated as the opaque surface's (`../../modules/reflections/trace/trace.ts`), the rest a flag load each; a
 * forward fragment of the front layer, a depth texel and an 8-byte load. Worst case of
 * a fragment: a deeper one, the screen march (`reflectionScreenSteps` iterations) and the probes, no scene
 * ray. Floor: the opaque trace's own cost, on the T pixels the reflecting transparents cover.
 *
 * Bytes: 4 + 4 a pixel (depth, flags) with blends; 8 + 8 + 23 more (normals, radiance, the grid's 28
 * a texel, the meshes' fields stage's list's 4 and the history's 16 a pixel, a word a tile, `gridBytes`) once a transparent reflects, the
 * lobes target's once one carries a lobe; the normals' 8 alone where only the projection of the suns'
 * shadow on the layer reads it (`normalsOnly`, `../shadows/pagedShadow/frame/pagedShadowGates.ts`'s
 * `projectsFrontSuns`).
 */
import { storageTexture } from '../../gpu/core/storageTexture.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { SURFACE_FORMATS, holds } from '../../materials/surface/surfaceBuffer.ts'
import {
  PHYSICAL_LOBES_FORMAT,
  PHYSICAL_LOBES_TARGET,
} from '../../materials/surface/physicalLobes.ts'
import { texelBytesOf } from '../../gpu/core/textureBytes.ts'
import { HIZ_LEVEL0_FORMAT } from '../../visibility/hiz/gpu/level0.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { TRANSPARENT_FRONT_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  REFLECTION_GRID_FORMAT,
  createReflectionGrids,
  gridBytes,
  resolvedBytes,
  type ReflectionGrids,
} from './grids.ts'
import { storageTextureLayout } from '../../gpu/core/computeBindings.ts'
import { arrayView, layerView } from '../../gpu/core/textureViews.ts'
import { createFrontTiles, frontTileBytes, type FrontTiles } from './frontTiles.ts'
import { clearedAttachment } from '../../gpu/core/passTargets.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

/** The format of the front's traced radiance: the base's and the coat's words, then the bits of the front pass's depth at the pixel (`z`, written by
 *  the last pass, which the forward programs match a fragment's depth against: the front depth needs no texture of its own in their group), a word spare. */
export const FRONT_TRACED_FORMAT: GPUTextureFormat = 'rgba32uint'
/** How a fragment binds it: words, read by load alone, as a read-only storage texture (the blend's
 *  group, `loadOnlyTarget`): none of the sixteen sampled textures of the stage is spent on it. */
export const FRONT_TRACED_LAYOUT = storageTextureLayout(FRONT_TRACED_FORMAT)
/** The front pass's outputs in their locations' order, each written from the `FrontOutputs` it names
 *  on: the Hi-Z front layer's covering depth, the surface buffer's flags and normal, the lobes'. */
const FRONT_OUTPUT = {
  front: { wgsl: 'vec4f', format: HIZ_LEVEL0_FORMAT, from: 0 },
  flags: { wgsl: 'u32', format: SURFACE_FORMATS[3], from: 0 },
  normal: { wgsl: 'vec4f', format: SURFACE_FORMATS[1], from: 1 },
  lobes: { wgsl: 'vec4u', format: PHYSICAL_LOBES_FORMAT, from: 2 },
  base: { wgsl: 'vec4f', format: SURFACE_FORMATS[0], from: 3 },
} as const
/** The front layer's thin mark (`blend/frontStageWgsl.ts`, its shaded variant): a fragment whose surface is thin (a subsurface colour,
 *  its \`thinSurface\`) where the suns' shadow is projected onto the layer, a bit of the layer's flags that projection alone reads
 *  (\`PAGED_SHADOW_FRONT_LAYER\`) — no reflection, no sampled lighting, no surface flag of the opaque surfaces holds it. */
export const FRONT_THIN_FLAG = 1 << 30
/** What a front pass writes past the depth and the flags: nothing, the surface, it and its lobes, or those and the base colour and metalness (what the sampled lighting of the layer reads). */
export type FrontOutputs = (typeof FRONT_OUTPUT)[keyof typeof FRONT_OUTPUT]['from']
/** Each `FrontOutputs`' outputs in order: the stage's targets, `FrontOut` and attachments read them. */
export const FRONT_OUTPUTS = ([0, 1, 2, 3] as const).map((outputs) =>
  Object.entries(FRONT_OUTPUT)
    .filter(([, { from }]) => from <= outputs)
    .map(([name, output]) => ({ name: name as keyof typeof FRONT_OUTPUT, ...output })),
)
/** The lit layer's outputs (`FRONT_OUTPUTS[3]`, 40 colour bytes a sample) as a device that holds fewer
 *  draws them (`../../blend/frontStage.ts`), in two passes each within WebGPU's 32: the surface and its
 *  lobes — the outputs of `FrontOutputs` 2, 32 bytes, beside which the first marks the lit tiles —, then
 *  the base colour alone, 8. */
export const FRONT_SPLIT_OUTPUTS = [
  FRONT_OUTPUTS[2],
  FRONT_OUTPUTS[3].slice(FRONT_OUTPUTS[2].length),
] as const
const LABEL = 'Trillion3D reflection front layer'

/** The traced radiance's texture at `size`: written by the accumulation, read by the forward programs; labelled apart from the layer's history, which has its format. */
const createFrontTraced = (device: GPUDevice, size: GPUExtent3D) =>
  storageTexture(device, `${LABEL} traced`, size, FRONT_TRACED_FORMAT)

/** The front surface's grids over targets of `pixels`, and their bytes: with `meshes` the list of the rays the meshes' fields stage traces, none goes whole to the scene's triangles. */
const createFrontGrids = (device: GPUDevice, pixels: [number, number], meshes = false) =>
  createReflectionGrids(device, LABEL, pixels, meshes, false)
const frontGridBytes = ({ pixels, meshRays }: Pick<ReflectionGrids, 'pixels' | 'meshRays'>) =>
  gridBytes(pixels[0], pixels[1], !!meshRays, false)

/** Bytes of the front layer of a view at `width × height` as it is made: its depth and flags at that
 *  size where the scene has `blends`, a texel without; its normals, grids, radiance and lobes a texel. */
export const frontLayerBytes = (width: number, height: number, blends: boolean) =>
  (blends ? width * height : 1) *
    (texelBytesOf(DEPTH_FORMAT) + texelBytesOf(FRONT_OUTPUT.flags.format)) +
  texelBytesOf(FRONT_OUTPUT.normal.format) +
  gridBytes(1, 1) +
  texelBytesOf(FRONT_TRACED_FORMAT) +
  PHYSICAL_LOBES_TARGET.bytes(width, height, false)

/** The stamp of the image `frame` (`run.frame`, which starts at 0): what tells the front pass of this image, one past the number so that zero stays the stamp of no image
 *  and no two images share one (images 0 and 1 would, were zero mapped to one). */
export const frontStamp = (frame: number) => (frame + 1) >>> 0

/** The textures of a front layer, each held until the view needs it wider, and the views of them a pass and a program
 *  bind: made a texel big, but for the depth and flags of a scene that has blends. */
type FrontHeld = {
  depth: GPUTexture
  flags: GPUTexture
  normals: GPUTexture
  lobes: GPUTexture
  traced: GPUTexture
  /** The bands of the traced radiance (`growFrontBands`, the one rule of their places): the sampled lighting's and the suns'
   *  shadow's, −1 for none. */
  litBand: number
  shadowBand: number
  /** The front surface's own resolved pixels (`resolvedView`), made at the view's size with its normals: the opaque surface's accumulation reads its own after the front's resolve ran. */
  resolved?: GPUTexture
  /** The surface buffer the sampled lighting reads the layer as (`FrontSurface`), made at the view's size the first time a pass writes the base colour. */
  surface?: FrontSurface
  /** The tiles the layer lights (`FrontTiles`), made with the surface. */
  tiles?: FrontTiles
  grids: ReturnType<typeof createReflectionGrids>
  views: {
    depth: GPUTextureView
    flags: GPUTextureView
    normals: GPUTextureView
    lobes: GPUTextureView
    traced: GPUTextureView
    /** The front surface's resolved pixels, none until it first reflects: the opaque surface's are bound for it until then. */
    resolved?: GPUTextureView
  }
}

/**
 * The front layer as the buffer of an opaque surface is laid out, for the passes that light a surface: the base colour and metalness (layer 0) and the normal and roughness
 * (layer 1) of the layer, its flags, the base the front pass wrote and the rest copied after it (`FrontLayer.surfaceFrom`).
 */
interface FrontSurface {
  readonly colours: GPUTexture
  readonly words: GPUTexture
  readonly coloursView: GPUTextureView
  readonly wordsView: GPUTextureView
  /** The layer 0 of the colours, which the front pass draws the base colour into. */
  readonly baseView: GPUTextureView
}

const frontTexture = (
  device: GPUDevice,
  format: GPUTextureFormat,
  usage: number,
  size: GPUExtent3D,
) => device.createTexture({ label: LABEL, size, format, usage })

/** The usage of the layer's flags and normals: drawn by the front pass, read by the passes that read the layer, and copied into the
 *  lit layer's surface next to its base colour (`copyIntoSurface`), which a copy's source must allow. */
const copiedUsage = () => attachmentUsage() | GPUTextureUsage.COPY_SRC

/** The usage of the layer's lobes: drawn by the front pass, sampled by the trace, and read by load by the sampled lighting of the lit
 *  layer as it reads the opaque surfaces' (`PHYSICAL_LOBES_TARGET`: a read-only storage texture). */
const lobesUsage = () => attachmentUsage() | GPUTextureUsage.STORAGE_BINDING

/** The textures of a front layer at `width × height`, `blends` sizing its depth and flags. */
function createFrontHeld(
  device: GPUDevice,
  width: number,
  height: number,
  blends: boolean,
): FrontHeld {
  const full: [number, number] = [width, height],
    one: [number, number] = [1, 1]
  const depth = frontTexture(
      device,
      DEPTH_FORMAT,
      attachmentUsage() | GPUTextureUsage.COPY_DST,
      blends ? full : one,
    ),
    flags = frontTexture(device, FRONT_OUTPUT.flags.format, copiedUsage(), blends ? full : one),
    normals = frontTexture(device, FRONT_OUTPUT.normal.format, copiedUsage(), one),
    lobes = frontTexture(device, FRONT_OUTPUT.lobes.format, lobesUsage(), one),
    traced = createFrontTraced(device, one)
  const views = {
    depth: depth.createView(),
    flags: flags.createView(),
    normals: normals.createView(),
    lobes: lobes.createView(),
    traced: traced.createView(),
  }
  return {
    depth,
    flags,
    normals,
    lobes,
    traced,
    litBand: -1,
    shadowBand: -1,
    grids: createFrontGrids(device, one),
    views,
  }
}

function createFrontSurface(device: GPUDevice, width: number, height: number): FrontSurface {
  const colours = device.createTexture({
    label: LABEL,
    size: [width, height, 2],
    format: SURFACE_FORMATS[0]!,
    usage: attachmentUsage() | GPUTextureUsage.COPY_DST,
  })
  const words = device.createTexture({
    label: LABEL,
    size: [width, height, 1],
    format: SURFACE_FORMATS[3]!,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  return {
    colours,
    words,
    coloursView: arrayView(colours),
    wordsView: arrayView(words),
    baseView: layerView(colours, 0),
  }
}

/** `texture` at the view's size, the one it replaces retired after the frame, and the bytes it adds:
 *  `bytes`, or a texel of its format for each pixel it holds past the ones the replaced texture held. */
function growFront(
  device: GPUDevice,
  size: { width: number; height: number },
  texture: GPUTexture,
  remake: () => GPUTexture,
  bytes = (size.width * size.height - texture.width * texture.height) *
    texelBytesOf(texture.format),
) {
  if (holds(size, texture)) return { texture, bytes: 0 }
  retire(device, texture)
  return { texture: remake(), bytes }
}

/** The front layer's resolved pixels and grids made at the view's size, the first time a pass whose surface the trace reads asks
 *  for them, their bytes added to `bytes`. */
function growFrontTraced(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
  bytes: { targetBytes: number },
  meshes: boolean,
) {
  const { width, height } = size
  if (!held.resolved) {
    held.resolved = storageTexture(device, LABEL, [width, height], REFLECTION_GRID_FORMAT)
    held.views.resolved = held.resolved.createView()
    bytes.targetBytes += resolvedBytes(width, height)
  }
  const { grids } = held
  if (grids.pixels[0] < width || grids.pixels[1] < height || !!grids.meshRays !== meshes) {
    retire(device, grids)
    held.grids = createFrontGrids(device, [width, height], meshes)
    bytes.targetBytes += frontGridBytes(held.grids) - frontGridBytes(grids)
  }
}

/**
 * THE BANDS OF THE FRONT'S TRACED RADIANCE, the one texture the forward programs read of the layer (`FRONT_TRACED_FORMAT`, their
 * stage holds no binding to spare), a view tall each, in their order: the reflections' (a pass whose surface the trace reads:
 * `outputs` past 0, not `normalsOnly`), the sampled lighting's light (`outputs` 3, `modules/sampledLights/frontLightWgsl.ts`), the
 * suns' shadow on the layer (`shaded`, `modules/shadows/pagedShadow/projection/frontShadowPack.ts`). The texture made at their
 * height where it is not, its bytes added to `bytes`; held as it is by a pass of none.
 */
function growFrontBands(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
  outputs: FrontOutputs,
  normalsOnly: boolean,
  shaded: boolean,
  bytes: { targetBytes: number },
) {
  const before = (outputs > 0 && !normalsOnly ? 1 : 0) + (outputs > 2 ? 1 : 0)
  const count = before + (shaded ? 1 : 0)
  if (!count) return
  held.litBand = outputs > 2 ? before - 1 : -1
  held.shadowBand = shaded ? before : -1
  const tracedSize = { width: size.width, height: size.height * count },
    t = growFront(device, tracedSize, held.traced, () =>
      createFrontTraced(device, [tracedSize.width, tracedSize.height]),
    )
  if (t.texture !== held.traced) held.views.traced = (held.traced = t.texture).createView()
  bytes.targetBytes += t.bytes
}

/** The front layer's normals, radiance and grids made at the view's size, the first time `outputs` ask for them, and its lobes
 *  the first time they ask for those, their bytes added to `bytes`; with `normalsOnly`, its normals alone (`growFrontTraced` not
 *  asked): what the projection of the suns' shadow on the layer reads where nothing else reads its surface. */
function growFrontHeld(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
  outputs: FrontOutputs,
  bytes: { targetBytes: number },
  normalsOnly: boolean,
  shaded: boolean,
  meshes: boolean,
) {
  const { width, height } = size,
    { views } = held
  if (outputs > 0) {
    const n = growFront(device, size, held.normals, () =>
      frontTexture(device, FRONT_OUTPUT.normal.format, copiedUsage(), [width, height]),
    )
    if (n.texture !== held.normals) views.normals = (held.normals = n.texture).createView()
    bytes.targetBytes += n.bytes
    if (!normalsOnly) growFrontTraced(device, size, held, bytes, meshes)
  }
  growFrontBands(device, size, held, outputs, normalsOnly, shaded, bytes)
  if (outputs > 1) {
    const l = growFront(
      device,
      size,
      held.lobes,
      () => frontTexture(device, FRONT_OUTPUT.lobes.format, lobesUsage(), [width, height]),
      // The lobes target's own accounting (`PHYSICAL_LOBES_TARGET`), as the surface buffer's.
      PHYSICAL_LOBES_TARGET.bytes(width, height, true) -
        PHYSICAL_LOBES_TARGET.bytes(width, height, false),
    )
    if (l.texture !== held.lobes) views.lobes = (held.lobes = l.texture).createView()
    bytes.targetBytes += l.bytes
  }
  if (outputs > 2 && !(held.surface && holds(size, held.surface.colours))) {
    if (held.surface) {
      retire(device, held.surface.colours)
      retire(device, held.surface.words)
    }
    if (held.tiles) retire(device, held.tiles)
    held.surface = createFrontSurface(device, width, height)
    held.tiles = createFrontTiles(device, width, height)
    bytes.targetBytes +=
      width * height * (2 * texelBytesOf(SURFACE_FORMATS[0]!) + texelBytesOf(SURFACE_FORMATS[3]!)) +
      frontTileBytes(width, height)
  }
}

/** The traced radiance `held` holds with the sampled lighting's band (`growFrontBands`) made a texel again, the band of the suns' shadow with it, retired
 *  with the image that may still name it, its bytes taken off `bytes` (`FrontLayer.releaseLit`). Whether it held it. */
function releaseFrontLit(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
  bytes: { targetBytes: number },
) {
  const { traced } = held
  if (held.litBand < 0 || traced.height <= size.height) return false
  // The band of the suns' shadow goes with it: the next pass that writes a band makes them again.
  held.litBand = held.shadowBand = -1
  retire(device, traced)
  held.traced = createFrontTraced(device, [1, 1])
  held.views.traced = held.traced.createView()
  const freed = (traced.width * traced.height - 1) * texelBytesOf(FRONT_TRACED_FORMAT)
  bytes.targetBytes = Math.max(0, bytes.targetBytes - freed)
  return true
}

/** The front surface's grids `held` holds past a texel (`growFrontHeld`) made a texel again, retired
 *  with the image that may still name them, their bytes taken off `bytes` — the traced reflections
 *  module's stop: the next pass that writes the reflecting surface makes them again. Whether it
 *  held them. */
function releaseFrontGrids(device: GPUDevice, held: FrontHeld, bytes: { targetBytes: number }) {
  const { grids } = held
  const [width, height] = grids.pixels
  if (width * height <= 1) return false
  retire(device, grids)
  held.grids = createFrontGrids(device, [1, 1])
  const freed = frontGridBytes(grids) - frontGridBytes(held.grids)
  bytes.targetBytes = Math.max(0, bytes.targetBytes - freed)
  return true
}

/** The front pass's attachments: one per output (`FRONT_OUTPUT`), the pass descriptor over the depth copy, and each `FrontOutputs`' attachments in its outputs' order;
 *  for a lit layer drawn in two passes (`FRONT_SPLIT_OUTPUTS`), the first's attachments and the second's descriptor, the base colour over that depth. */
function frontPassTargets(views: FrontHeld['views']) {
  const out = {
    front: clearedAttachment(),
    flags: clearedAttachment(),
    normal: clearedAttachment(),
    lobes: clearedAttachment(),
    base: clearedAttachment(),
  }
  out.flags.view = views.flags
  const colours = FRONT_OUTPUTS.map((list) => list.map(({ name }) => out[name]))
  const [surface, base] = FRONT_SPLIT_OUTPUTS.map((list) => list.map(({ name }) => out[name]))
  // The opaque depth copied in first (`encodeFrontPass`): a surface behind it is never the front. The second pass of a split layer
  // tests the depth the first wrote and writes none: kept as it is.
  const depth: GPURenderPassDepthStencilAttachment = {
    view: views.depth,
    depthLoadOp: 'load',
    depthStoreOp: 'store',
  }
  const pass: GPURenderPassDescriptor = {
    label: TRANSPARENT_FRONT_PASS,
    colorAttachments: colours[0],
    depthStencilAttachment: depth,
  }
  const basePass: GPURenderPassDescriptor = {
    label: TRANSPARENT_FRONT_PASS,
    colorAttachments: base,
    depthStencilAttachment: depth,
  }
  return { out, colours, surface, pass, basePass }
}

/** The front pass's attachments for `outputs` — with `split`, the lit layer's first pass's (`FRONT_SPLIT_OUTPUTS`) —: its normals, radiance and lobes made at the view's size
 *  the first time they are written, their bytes added to `bytes`; with `normalsOnly`, its normals alone (`growFrontHeld`). */
function beginFrontOutputs(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
  targets: ReturnType<typeof frontPassTargets>,
  outputs: FrontOutputs,
  bytes: { targetBytes: number },
  split: boolean,
  normalsOnly: boolean,
  shaded: boolean,
  meshes: boolean,
) {
  const { out, colours, surface, pass } = targets
  pass.colorAttachments = split ? surface : colours[outputs]
  growFrontHeld(device, size, held, outputs, bytes, normalsOnly, shaded, meshes)
  if (outputs > 0) out.normal.view = held.views.normals
  if (outputs > 1) out.lobes.view = held.views.lobes
  if (outputs > 2) out.base.view = held.surface!.baseView
  return pass
}

/** The layer's normals and flags copied next to the base colour the pass wrote (`FrontLayer.surfaceFrom`). */
function copyIntoSurface(encoder: GPUCommandEncoder, held: FrontHeld, surface: FrontSurface) {
  const size = [surface.colours.width, surface.colours.height] as const
  encoder.copyTextureToTexture(
    { texture: held.normals },
    { texture: surface.colours, origin: [0, 0, 1] },
    size,
  )
  encoder.copyTextureToTexture({ texture: held.flags }, { texture: surface.words }, size)
}

/** Gives back everything a front layer holds. */
function destroyHeld(held: FrontHeld) {
  for (const texture of [held.depth, held.flags, held.normals, held.lobes, held.traced])
    texture.destroy()
  held.resolved?.destroy()
  held.surface?.colours.destroy()
  held.surface?.words.destroy()
  held.tiles?.destroy()
  held.grids.destroy()
}

/** A view's front layer at `width × height`, `blends` sizing it (`frontLayer.ts`), its grids the
 *  opaque surface's. */
export function createFrontLayer(
  device: GPUDevice,
  width: number,
  height: number,
  blends: boolean,
) {
  const held = createFrontHeld(device, width, height, blends)
  const targets = frontPassTargets(held.views)
  return joined(
    {
      /** Whether it holds the view's pixels: the scene had a blend when it was made. */
      wanted: blends,
      depth: held.depth,
      views: held.views,
      /** The stamp of the last image that drew the front pass, and of the last one whose pass wrote
       *  the reflecting surface (`frontStamp`): zero before any. */
      drawn: 0,
      reflected: 0,
      /** The stamp of the last image whose pass wrote the layer as a surface (`surfaceFrom`): zero
       *  before any. */
      surfaced: 0,
      /** Whether the last front pass drew with the shaded stage variant (`blend/frontStageWgsl.ts`): the layer's flags and normals
       *  as the suns' projection onto it reads them (`modules/shadows/pagedShadow/frame/pagedShadowFrontShadow.ts`). */
      drawnShaded: false,
      /** The stamp of the last image that wrote the suns' shadow into its band of the traced radiance
       *  (`modules/shadows/pagedShadow/projection/frontShadowPack.ts`): zero before any. */
      shaded: 0,
      /** The first row of the traced radiance's sampled-lighting band (`growFrontBands`), −1 where it holds none. */
      get litRow() {
        return held.litBand < 0 ? -1 : held.litBand * height
      },
      /** The first row of the band of the suns' shadow in the traced radiance (`growFrontBands`), −1
       *  where it holds none: the last band, `traced.height - height` (`frontShadowPack.ts` reads it so). */
      get shadowRow() {
        return held.shadowBand < 0 ? -1 : held.shadowBand * height
      },
      /** The layer as a surface buffer's layers, once a pass wrote it: the views the lighting reads,
       *  and the base colour's the front pass draws into. */
      get surface():
        | {
            readonly coloursView: GPUTextureView
            readonly wordsView: GPUTextureView
            readonly baseView: GPUTextureView
          }
        | undefined {
        return held.surface
      },
      /** The tiles the layer lights, once a pass of `outputs` 3 made them. */
      get tiles() {
        return held.tiles
      },
      /** The front surface's grids (`grids.ts`): a texel until it first reflects. */
      get grids() {
        return held.grids
      },
    },
    frontPasses(device, { width, height }, held, targets),
    frontHoldings(device, { width, height }, held),
  )
}

/** A front layer's passes over what it holds (`held`) at the view's `size`, through its
 *  `targets`, stamping the layer they are called on (`drawn`, `reflected`). */
function frontPasses(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
  targets: ReturnType<typeof frontPassTargets>,
) {
  return {
    /** The front pass of the image of stamp `stamp`, into the Hi-Z front layer `front`, writing
     *  `outputs` (`FrontOutputs`): its normals, radiance and lobes made at the view's size the first
     *  time they are written, their bytes added to `bytes`. With `split`, a lit layer a device draws
     *  in two passes (`FRONT_SPLIT_OUTPUTS`): the first's descriptor, the base colour's after it
     *  (`basePass`). With `normalsOnly`, a pass of `outputs` 1 whose normals alone are read — the
     *  projection of the suns' shadow on the layer —: the trace's targets are not made. With `shaded`,
     *  the traced radiance holds the band of the suns' shadow (`growFrontBands`, `shadowRow`). With `meshes`, the grids
     *  hold the list of the rays the meshes' fields stage traces (`reflectionFrontMeshesTraced`). */
    begin(
      this: { drawn: number; reflected: number },
      stamp: number,
      front: GPUTextureView,
      outputs: FrontOutputs,
      bytes: { targetBytes: number },
      split = false,
      normalsOnly = false,
      shaded = false,
      meshes = false,
    ) {
      this.drawn = stamp
      targets.out.front.view = front
      if (outputs > 0) this.reflected = stamp
      return beginFrontOutputs(
        device,
        size,
        held,
        targets,
        outputs,
        bytes,
        split,
        normalsOnly,
        shaded,
        meshes,
      )
    },
    /** The second pass of a lit layer drawn in two, after the first `begin` gave (`split`): the base
     *  colour alone, over the depth the first wrote, which it tests and keeps. A method, as `begin`
     *  is: the pass-site scan reads the label of what a method returns, never a getter's. */
    basePass() {
      return targets.basePass
    },
  }
}

/** What a front layer holds (`held`) at the view's `size`, read and given back: its surface copied out after a pass
 *  (`surfaced`), its lobes' view, the sampled lighting's light and the grids released, everything destroyed. */
function frontHoldings(
  device: GPUDevice,
  size: { width: number; height: number },
  held: FrontHeld,
) {
  return {
    /** The layer as a surface buffer's layers (`FrontSurface`), after a pass of `outputs` 3: its normals and flags copied next to the base colour the pass wrote. */
    surfaceFrom(this: { drawn: number; surfaced: number }, encoder: GPUCommandEncoder) {
      const { surface } = held
      if (!surface) return
      this.surfaced = this.drawn
      copyIntoSurface(encoder, held, surface)
    },
    /** The anisotropic and clear-coat lobes of the layer, the target the lit pixel's statements read. */
    get lobesView() {
      return held.views.lobes
    },
    /** The sampled lighting's light of the layer given back (its module's stop): the traced radiance,
     *  holding that lighting's band while it lights the layer (`growFrontBands`), made a texel again,
     *  retired with the image that may still name it and its bytes taken off `bytes` — the next pass
     *  that writes the lit layer makes it again, read from nothing, so no light of before the stop is
     *  read after a start. Whether it held it. */
    releaseLit(bytes: { targetBytes: number }) {
      return releaseFrontLit(device, size, held, bytes)
    },
    /** The front surface's grids given back (the traced reflections module's stop,
     *  `releaseFrontGrids`), their bytes taken off `bytes`. Whether it held them. */
    releaseGrids(bytes: { targetBytes: number }) {
      return releaseFrontGrids(device, held, bytes)
    },
    dispose() {
      destroyHeld(held)
    },
  }
}
export type FrontLayer = ReturnType<typeof createFrontLayer>
