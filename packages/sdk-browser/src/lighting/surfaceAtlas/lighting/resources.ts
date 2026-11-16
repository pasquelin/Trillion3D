import {
  askedKey,
  ensureSet,
  heldAnswer,
  heldFor,
  keyCopy,
  type HeldSet,
} from '../../../gpu/core/heldTextures.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import type { ResourceAllocator } from '../../../gpu/core/resourceAllocator.ts'
import { SURFACE_ATLAS_ATLAS_LABEL } from '../../../diagnostic/time/stage/passLabels.ts'
import type { AtlasFormat } from '../../lightPattern/renderWgsl.ts'
import {
  LIGHTING_PARAMS,
  SHADOW_TEXELS,
  lightTileArgsWords,
  lightTileCountsWords,
  PAGE_ARGS_WORDS,
  tracedShadowWords,
} from './layout.ts'
import { type LightingShape, sameShape, sizesOf } from './params.ts'
import { STOCHASTIC_FRAMES_FORMAT, STOCHASTIC_RESOLVED_FORMAT } from './stochasticWgsl.ts'

/**
 * THE LIGHTING'S OWN MEMORY, made for a shape (`shapeOf`) and again when it changes — the set keeps a copy of the shape it is
 * made for (`shape`), which the image's, written in place, is compared with field by field (`sameShape`) —: the parameters' uniform, the update
 * context (the header and the lists of pages and tiles: it is the dispatches' arguments too), the depth range of each tile, the light tiles the
 * cull picks and the compaction places (`lightTilesWgsl.ts`: the culled, the compacted and each tile's own list, with where each tile's lights begin
 * in it), a small buffer that stands in for the traced shadows' where they are not made, the radiosity's rays filtered, and the two atlases
 * the radiosity keeps from one image to the next — the rays' radiance for each probe
 * (`trace`, the light in the atlas's format, a square of rays a probe) and the probes' harmonics (`harmonics`, a layer a channel), and,
 * with the probes' occlusion, the distance each ray met a surface at (`hits`, laid as the trace is; 1 × 1 without). They are
 * asked of the device's budget as the atlases are (`ensureLighting`): where it refuses, the lighting is off and says why.
 *
 * THE LIGHT SLOTS' COUNTERS are a set of their own (`ensureLightSlots`), made for the lights the scene holds and again when their slots
 * outgrow it: the counters of the light tiles each slot holds and the arguments of the dispatches over them.
 *
 * THE TRACED SHADOWS' BUFFERS are a set of their own (`ensureTracedShadows`): the masks of the lights of the tiles and the shadow
 * traces they list. They are made when the shadows are traced, keyed by the
 * light tiles and the format of the masks (`tracedShadowWords`), and given back when they are not traced: turning the traced path on or off remakes
 * none of the lighting's memory, and the radiosity keeps its history.
 *
 * Each set is asked at every image: found held — the parts of its key written in place into the key its kind asks
 * (`askedKey`), in their one order, and compared with the held set's (`heldFor`) —, it is answered by the record held for it
 * (`heldAnswer`) and its ask is not made. The ask is a function of its own (`makeLighting`, `makeTracedShadows`, …), handed the
 * asked key, whose copy is the key of the set it makes (`keyCopy`): its closures read its arguments, which would put them in a
 * context every call made, the call that finds its set held too.
 */

/** The lighting's resources of one shape, and the shape they are made for. */
export type LightingResources = ReturnType<typeof allocate> & {
  readonly shape: LightingShape
} & HeldSet

/** The resources of `shape`, asked of `allocator`. */
function allocate(allocator: ResourceAllocator, shape: LightingShape) {
  const sizes = sizesOf(shape)
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING
  return {
    params: allocator.buffer('lighting parameters', LIGHTING_PARAMS.words, 'uniform'),
    // Copied from, to read the update context's header back for the debug tables (`../sceneDebug/frame.ts`).
    context: allocator.buffer(
      'lighting context',
      sizes.context.words,
      'list',
      GPUBufferUsage.COPY_SRC,
    ),
    /** The dispatches that cut the context's pages into tiles, read by the dispatch that is not bound to the context's writer. */
    pageArgs: allocator.buffer('lighting page args', PAGE_ARGS_WORDS, 'args'),
    /** The light tiles the cull appends, as it picks the lights of each tile. */
    culledLightTiles: allocator.buffer('culled light tiles', sizes.lightTileWords, 'storage'),
    /** The light tiles by slot, the tiles of a slot one after the other: what the shadow masks and the light patterns run over. */
    compactedLightTiles: allocator.buffer('compacted light tiles', sizes.lightTileWords, 'storage'),
    /** The lights of each tile, in the order the cull picked them, with the place of each light tile in the compacted list. */
    imprintTileLights: allocator.buffer(
      'light tiles of the imprint tiles',
      sizes.lightTileWords,
      'storage',
    ),
    /** Where each tile's lights begin in that list and how many it keeps. */
    imprintTileOffsets: allocator.buffer(
      'light tile offsets of the imprint tiles',
      sizes.imprintTileOffsetWords,
      'storage',
    ),
    /** The depth range of each tile of the direct list, a word of two half floats, which the cull of the lights reads. */
    depthRanges: allocator.buffer('depth ranges of the tiles', sizes.depthRangeWords, 'storage'),
    /** What the passes bind in place of the traced shadows' masks and traces where those are not made. */
    standIn: allocator.buffer('stand-in for the traced shadows', 1, 'storage'),
    /** What the context binds, read-only, in place of the rays' feedback where there is none: not the buffer above, which it binds writable beside. */
    feedbackStandIn: allocator.buffer('stand-in for the feedback', 1, 'storage'),
    filtered: allocator.buffer('filtered radiosity rays', sizes.filteredWords, 'storage'),
    trace: allocator.texture('radiosity trace', [sizes.traceAtlas, sizes.traceAtlas], shape.light, {
      usage,
    }),
    hits: allocator.texture(
      'radiosity hit distances',
      [sizes.hitAtlas, sizes.hitAtlas],
      'r32float',
      {
        usage,
      },
    ),
    harmonics: allocator.texture(
      'radiosity harmonics',
      [sizes.probeAtlas, sizes.probeAtlas, 3],
      'rgba16float',
      { usage },
    ),
  }
}

/**
 * The lighting's resources for `shape`: `held` where they are for it, else made, those held given back — where the device's
 * budget leaves room (`ledgerAdmitted`); none where it does not, with the reason.
 */
export function ensureLighting(
  held: LightingResources | undefined,
  device: GPUDevice,
  shape: LightingShape,
) {
  return held && sameShape(held.shape, shape) ? heldAnswer(held) : makeLighting(held, device, shape)
}

/** The lighting's resources made for a copy of `asked`, the set's own: the image's shape is written in place at each image. Its
 *  key is that copy, which no set held has: a set is found held by its shape's fields (`ensureLighting`). */
function makeLighting(
  held: LightingResources | undefined,
  device: GPUDevice,
  asked: LightingShape,
) {
  const shape: LightingShape = { ...asked }
  return ensureSet<ReturnType<typeof allocate>, { readonly shape: LightingShape }>(
    held,
    device,
    {
      key: [shape],
      what: 'the surface atlas lighting',
      label: `${SURFACE_ATLAS_ATLAS_LABEL} lighting`,
    },
    (allocator) => allocate(allocator, shape),
    () => ({ shape }),
  )
}

/** The buffers of the traced shadows for `lightTiles` light tiles, their masks in `format`, asked of `allocator`. */
function allocateTraced(allocator: ResourceAllocator, lightTiles: number, format: AtlasFormat) {
  const words = tracedShadowWords(lightTiles, format)
  return {
    masks: allocator.buffer('shadow masks', words.masks, 'storage'),
    traces: allocator.buffer('shadow traces', words.traces, 'storage'),
  }
}

/** The traced shadows' buffers of one size. */
export type TracedShadowBuffers = ReturnType<typeof allocateTraced> & HeldSet

/**
 * The traced shadows' buffers for `lightTiles` light tiles (a tile of the direct list's, a light of it), their masks in `format`:
 * `held` where they are for that, else made, `held` given back —
 * where the device's budget leaves room; none where it does not, with the reason.
 */
export function ensureTracedShadows(
  held: TracedShadowBuffers | undefined,
  device: GPUDevice,
  lightTiles: number,
  format: AtlasFormat,
) {
  const asked = TRACED_KEY
  asked[0] = lightTiles
  asked[1] = format
  return heldFor(held, asked)
    ? heldAnswer(held)
    : makeTracedShadows(held, device, lightTiles, format, asked)
}

/** The key the traced shadows' buffers are asked for: the light tiles, then the masks' format. */
const TRACED_KEY = frameRecord(askedKey(2))

function makeTracedShadows(
  held: TracedShadowBuffers | undefined,
  device: GPUDevice,
  lightTiles: number,
  format: AtlasFormat,
  asked: readonly unknown[],
) {
  return ensureSet(
    held,
    device,
    {
      key: keyCopy(asked),
      what: 'the traced shadows',
      label: `${SURFACE_ATLAS_ATLAS_LABEL} traced shadows`,
    },
    (allocator) => allocateTraced(allocator, lightTiles, format),
  )
}

/** The masks of the shadows traced through the distance fields for `lightTiles` light tiles, in `format`, asked of `allocator`: no trace is listed, so no list of them is made. */
const allocateFieldMasks = (
  allocator: ResourceAllocator,
  lightTiles: number,
  format: AtlasFormat,
) => ({
  masks: allocator.buffer('shadow masks', tracedShadowWords(lightTiles, format).masks, 'storage'),
})

/** The masks of the shadows traced through the distance fields. */
export type FieldShadowMasks = ReturnType<typeof allocateFieldMasks> & HeldSet

/** The masks of `lightTiles` light tiles in `format`: `held` where they are for that, else made, `held` given back. */
export function ensureFieldShadowMasks(
  held: FieldShadowMasks | undefined,
  device: GPUDevice,
  lightTiles: number,
  format: AtlasFormat,
) {
  const asked = FIELD_MASKS_KEY
  asked[0] = lightTiles
  asked[1] = format
  return heldFor(held, asked)
    ? heldAnswer(held)
    : makeFieldShadowMasks(held, device, lightTiles, format, asked)
}

/** The key the masks of the distance fields' shadows are asked for: the light tiles, then the masks' format. */
const FIELD_MASKS_KEY = frameRecord(askedKey(2))

function makeFieldShadowMasks(
  held: FieldShadowMasks | undefined,
  device: GPUDevice,
  lightTiles: number,
  format: AtlasFormat,
  asked: readonly unknown[],
) {
  return ensureSet(
    held,
    device,
    {
      key: keyCopy(asked),
      what: 'the shadow masks',
      label: `${SURFACE_ATLAS_ATLAS_LABEL} shadow masks`,
    },
    (allocator) => allocateFieldMasks(allocator, lightTiles, format),
  )
}

/** The counters of the light tiles of `slots` slots and the arguments of the dispatches over them, asked of `allocator`. */
const allocateLightSlots = (allocator: ResourceAllocator, slots: number) => ({
  counts: allocator.buffer('light tile counts', lightTileCountsWords(slots), 'storage'),
  args: allocator.buffer('light tile args', lightTileArgsWords(slots), 'args'),
})

/** The light slots' counters and arguments. */
export type LightSlots = ReturnType<typeof allocateLightSlots> & HeldSet

/** The counters of `slots` slots (`lightSlotsOf`): `held` where it is for that many, else made, `held` given back. */
export function ensureLightSlots(held: LightSlots | undefined, device: GPUDevice, slots: number) {
  const asked = SLOTS_KEY
  asked[0] = slots
  return heldFor(held, asked) ? heldAnswer(held) : makeLightSlots(held, device, slots, asked)
}

/** The key the light slots' counters are asked for: the slots. */
const SLOTS_KEY = frameRecord(askedKey(1))

function makeLightSlots(
  held: LightSlots | undefined,
  device: GPUDevice,
  slots: number,
  asked: readonly unknown[],
) {
  return ensureSet(
    held,
    device,
    {
      key: keyCopy(asked),
      what: 'the light tiles of the lights',
      label: `${SURFACE_ATLAS_ATLAS_LABEL} light slots`,
    },
    (allocator) => allocateLightSlots(allocator, slots),
  )
}

/** What the stochastic direct light keeps (`stochasticWgsl.ts`) for `tiles` tiles of the direct list and `samples` lights picked a texel, in an atlas of `side` texels: the
 *  samples (four words each, one more a texel for the luminance the lights would give it), the light resolved before it is blended and, where it is blended
 *  (`temporal`), the history of two images (the light and its second moment, the images accumulated), the one read and the one written alternately. */
function allocateStochastic(
  allocator: ResourceAllocator,
  shape: { tiles: number; samples: number; side: number; temporal: boolean },
) {
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING
  // Without the blend nothing is read or written of the resolved light and the history: one texel stands in.
  const extent = shape.temporal ? shape.side : 1
  const history = (name: string) => {
    return {
      lighting: allocator.texture(`${name} light`, [extent, extent], STOCHASTIC_RESOLVED_FORMAT, {
        usage,
      }),
      frames: allocator.texture(`${name} images`, [extent, extent], STOCHASTIC_FRAMES_FORMAT, {
        usage,
      }),
    }
  }
  return {
    samples: allocator.buffer(
      'stochastic direct light samples',
      shape.tiles * SHADOW_TEXELS * (shape.samples + 1) * 4,
      'storage',
    ),
    resolved: allocator.texture(
      'stochastic resolved light',
      [extent, extent],
      STOCHASTIC_RESOLVED_FORMAT,
      { usage },
    ),
    history: [history('stochastic history 0'), history('stochastic history 1')] as const,
  }
}

/** The stochastic direct light's memory. */
export type StochasticBuffers = ReturnType<typeof allocateStochastic> & HeldSet

/** The stochastic direct light's memory for `tiles` tiles of the direct list, `samples` lights picked a texel, an atlas of `side` texels and the blend (`temporal`):
 *  `held` where it is for that, else made, `held` given back — where the budget leaves room; none where it does not, with the reason. */
export function ensureStochastic(
  held: StochasticBuffers | undefined,
  device: GPUDevice,
  tiles: number,
  samples: number,
  side: number,
  temporal: boolean,
) {
  const asked = STOCHASTIC_KEY
  asked[0] = tiles
  asked[1] = samples
  asked[2] = side
  asked[3] = temporal
  return heldFor(held, asked)
    ? heldAnswer(held)
    : makeStochastic(held, device, { tiles, samples, side, temporal }, asked)
}

/** The key the stochastic direct light's memory is asked for: the tiles, the lights picked a texel, the atlas's side, the blend. */
const STOCHASTIC_KEY = frameRecord(askedKey(4))

function makeStochastic(
  held: StochasticBuffers | undefined,
  device: GPUDevice,
  shape: { tiles: number; samples: number; side: number; temporal: boolean },
  asked: readonly unknown[],
) {
  return ensureSet(
    held,
    device,
    {
      key: keyCopy(asked),
      what: 'the stochastic direct light',
      label: `${SURFACE_ATLAS_ATLAS_LABEL} stochastic direct light`,
    },
    (allocator) => allocateStochastic(allocator, shape),
  )
}
