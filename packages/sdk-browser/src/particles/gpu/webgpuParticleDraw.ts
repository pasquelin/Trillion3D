import { PARTICLE_BLENDS, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { DRAW, DRAW_FLOATS, DRAW_SLOTS, writeDrawWords, writeViewAxes } from '../drawWords.ts'
import { drawOrder } from '../drawOrder.ts'
import type { DisplayFilter } from '../../blend/display/displayFilter.ts'
import type { DrawModules } from './moduleSet.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { buildPipelines, type DrawPipelines } from './drawPipelines.ts'
import { DIRECT_AT } from '../../lighting/deferred/view.ts'
import { PARTICLE_DRAW_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  sequentialEntries,
  computeBufferEntry,
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { createParticlePictures, type ParticlePictures, type PictureHold } from './pictures.ts'
import { filterPrograms } from '../../post/filters/filterPrograms.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { PoolRing } from './poolStep.ts'
import type { ParticleMeshDraw } from '../../../../sdk-core/src/fluids/particleModules.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** What the draw keeps in a pool's step state: its words, its group and the depth it was made on
 *  (none: made again at the next draw — a new table or picture forgets it), its curves' table, the modules its look compiles
 *  and their key (`poolModules.ts`), its ring — whose next birth number gives each slot its
 *  particle's —, and its picture (`pictures.ts`). */
export type DrawState = PictureHold & {
  state: GPUBuffer
  draw: GPUBuffer
  drawn?: GPUBindGroup
  depth?: GPUTextureView
  curves?: GPUBuffer
  look: DrawModules
  lookKey: string
  ring: PoolRing
  /** A sorted pool's list: the draw's arguments, then the slots it draws (`poolSort.ts`). */
  sortList?: GPUBuffer
  /** A mesh's corners, the mesh they were made from, and the vertices a particle its heads hold —
   *  a mesh's corners, a disc's four (`meshDraw.ts`). */
  corners?: GPUBuffer
  cornersOf?: ParticleMeshDraw
  vertices: number
}

/** The draw's group layout: its words — the slot of the image's draw at a dynamic offset
 *  (`DRAW_SLOTS`) —, the pool's state, the opaque depth, the curves' table, a flipbook's picture and
 *  its sampler, a sorted pool's list, and a mesh's corners. */
const drawLayout = (device: GPUDevice) => {
  const { VERTEX, FRAGMENT } = GPUShaderStage
  return device.createBindGroupLayout({
    label: PARTICLE_DRAW_PASS,
    entries: [
      computeUniformEntry(0, { hasDynamicOffset: true }, VERTEX | FRAGMENT),
      computeBufferEntry(1, 'read-only-storage', VERTEX),
      computeTextureEntry(2, 'depth', '2d', FRAGMENT),
      computeBufferEntry(3, 'read-only-storage', VERTEX),
      computeTextureEntry(4, 'float', '2d', FRAGMENT),
      computeSamplerEntry(5, 'filtering', FRAGMENT),
      computeBufferEntry(6, 'read-only-storage', VERTEX),
      computeBufferEntry(7, 'read-only-storage', VERTEX),
    ],
  })
}

const drawTarget = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
const drawTargets: GPURenderPassColorAttachment[] = [drawTarget]
const DRAW_PASS: GPURenderPassDescriptor = {
  label: PARTICLE_DRAW_PASS,
  colorAttachments: drawTargets,
}

/** The draw's pass over `target` and the display layers' targets when `filter` routes, all loaded; its viewport the
 *  `width × height` the image draws in, set once for every pool. */
function beginDraw(
  encoder: GPUCommandEncoder,
  target: GPUTextureView,
  filter: DisplayFilter | undefined,
  width: number,
  height: number,
) {
  drawTarget.view = target
  drawTargets.length = 1
  if (filter) appendAll(drawTargets, filter.attachments())
  const pass = encoder.beginRenderPass(DRAW_PASS)
  pass.setViewport(0, 0, width, height, 0, 1)
  return pass
}

/** The pool's group on `scope`'s layout, made again only when the depth target, its table, its
 *  picture or its list changed (`kept.depth` forgotten); `empty` bound where it has no table or no
 *  list, an empty image where it has no picture. */
function drawGroup(scope: DrawScope, kept: DrawState, depth: GPUTextureView) {
  if (kept.depth !== depth) {
    const { device, layout, empty } = scope
    const picture = kept.picture ?? filterPrograms(device).empty
    const entries = sequentialEntries([
      { buffer: kept.draw, size: DRAW_FLOATS * 4 },
      { buffer: kept.state },
      depth,
      { buffer: kept.curves ?? empty },
      picture,
      postSamplers(device).mipped,
      { buffer: kept.sortList ?? empty },
      { buffer: kept.corners ?? empty },
    ])
    kept.drawn = device.createBindGroup({ label: PARTICLE_DRAW_PASS, layout, entries })
    kept.depth = depth
  }
  return kept.drawn!
}

/** How the image shows a pool, after its own words: `tone`'s scale and curve (1 and 0 without
 *  one) and pre-exposure (1), the tone table's baking words `bake`, whether it is `unlit`, and the
 *  `width × height` the image draws in. */
function writeShowWords(
  words: Float32Array,
  tone: ArrayLike<number> | undefined,
  bake: ArrayLike<number> | undefined,
  unlit: boolean,
  width: number,
  height: number,
) {
  words[DRAW.at.exposure] = tone?.[DIRECT_AT.shown] ?? 1
  words[DRAW.at.curve] = tone?.[4] ?? 0
  words[DRAW.at.unlit] = unlit ? 1 : 0
  words[DRAW.at.drawn] = width
  words[DRAW.at.drawn + 1] = height
  words[DRAW.at.preExposure] = tone?.[DIRECT_AT.preExposure] ?? 1
  if (bake) words.set(bake, DRAW.at.bake)
}

/** What an image draws the pools with: `encoder`, the translucency `target` of `size` — the size the
 *  image draws in (`renderScale.ts`) —, the opaque `depth` that softens their edge, `viewProj` and the camera's
 *  `world`, which gives the discs their axes, and `eye`, which orders the pools, `filter`
 *  routing a pool through the display layers where its mask is set, `tone` (exposure, curve) and
 *  `bake` (the colours the table gives), or raw when `unlit`. */
export type ParticleView = {
  encoder: GPUCommandEncoder
  target: GPUTextureView
  depth: GPUTextureView
  size: readonly number[]
  viewProj: ArrayLike<number>
  world: ArrayLike<number>
  eye: ArrayLike<number>
  filter?: DisplayFilter
  tone?: ArrayLike<number>
  /** The pools of a set of passes of the image alone (`ParticlePool.translucencyPass`, the bits of
   *  `translucencyPassBit`); every pool without it. */
  passes?: number
  /** The tone table's baking words (`../../lighting/toneLut.ts`), which a disc routed through the
   *  display layers (`filter`) shows its colour through; none else reads them. */
  bake?: ArrayLike<number>
  unlit?: boolean
  /** The view's clip plane in the world, `dot(xyz, p) + w` at least 0 drawn, all zero for a view
   *  that clips nothing (`../../frame/render/viewClip.ts`); none when absent. */
  clipPlane?: ArrayLike<number>
  /** The alpha holdout's target (`../../blend/holdout.ts`): the premultiplied pools then lay what they let
   *  through there, `target` unused, the others nothing. */
  holdout?: GPUTextureView
}

/** A look's pipelines (`buildPipelines`). */
type Made = DrawPipelines

/** The pipeline `view` draws `pool` with among `made`, its look's: the alpha holdout's — a
 *  premultiplied pool's alone —, the routed one of its blend, or the plain one; none until it
 *  lands, and none ever where its look failed, the pool then `refused`. */
function pipelineOf(pool: ParticlePool, made: Made, view: ParticleView) {
  const blend = pool.spawn.blend
  pool.refused ||= made.failed
  if (view.holdout) return blend === 'premultiplied' ? made.holdout().get() : undefined
  return view.filter ? made.routed.of(blend).get() : made.plain[blend]
}

/** Asks a look's routed pipelines, one a blend, and its alpha holdout's: made once. */
function askLookRouted(made: Made) {
  for (let b = 0; b < PARTICLE_BLENDS.length; b++) made.routed.of(PARTICLE_BLENDS[b]).ask()
}
const askLookHoldout = (made: Made) => made.holdout().ask()

/** What the draw draws with: its device, group layout, the word bound where a pool has no table,
 *  each pool's state and its look's pipelines, the words written for each pool and the order the
 *  pools are drawn in, kept from image to image. */
type DrawScope = {
  device: GPUDevice
  layout: GPUBindGroupLayout
  empty: GPUBuffer
  stateOf: (pool: ParticlePool) => DrawState | undefined
  madeOf: (kept: DrawState) => Made
  pictures: ParticlePictures
  words: Float32Array<ArrayBuffer>
  order: ParticlePool[]
}

/** Draws `pools` as `view` says, far to near, in one pass opened by the first that draws; returns
 *  the draws encoded. */
function drawPools(scope: DrawScope, pools: readonly ParticlePool[], view: ParticleView) {
  const { device, words } = scope,
    { encoder, filter } = view,
    [width, height] = view.size
  // The same for every pool, beside the words each pool writes (`writeDrawWords`).
  writeShowWords(words, view.tone, filter && view.bake, view.unlit ?? false, width, height)
  writeViewAxes(words, view.world)
  let pass: GPURenderPassEncoder | undefined,
    draws = 0
  for (const pool of drawOrder(pools, view.eye, scope.order, view.passes)) {
    const kept = scope.stateOf(pool),
      pipeline = kept && pipelineOf(pool, scope.madeOf(kept), view)
    // A flipbook's pool waits for its picture (`picture`), a sorted pool for its first list.
    const listed = kept?.look.sorted ? kept.sortList : kept?.state
    if (!kept || !pipeline || !listed || (pool.spawn.flipbook && !kept.picture)) continue
    writeDrawWords(words, pool, view.viewProj, view.clipPlane, kept.ring.born)
    // A pool drawn twice in one image — the layers' alpha holdout after them — reads each draw's
    // own words: the queue writes both before the image runs.
    const slot = DRAW_SLOTS[view.holdout ? 1 : 0]
    device.queue.writeBuffer(kept.draw, slot[0], words)
    const routes = view.holdout ? undefined : filter
    pass ??= beginDraw(encoder, view.holdout ?? view.target, routes, width, height)
    if (routes) pass.setBindGroup(1, routes.maskGroup)
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, drawGroup(scope, kept, view.depth), slot)
    // The live slots' span the step wrote (`particlesWgsl`): no slot past it is drawn; a sorted
    // pool's live slots its sort listed.
    pass.drawIndirect(listed, 0)
    draws++
  }
  pass?.end()
  return draws
}

/** The WebGPU particle draw: one pass over the translucency target, one indirect instanced draw per live
 *  pool — its instances the window of live slots its step wrote —, the opaque depth read for the
 *  soft edge. Its pipelines compile in the background, once a look (`DrawModules`), the first pool
 *  of a look starting them; a pool is drawn once its look's pipeline of its blend has arrived;
 *  those routed through the display layers are asked by the frame entry that draws such an image
 *  (`askRouted`), the frame held until they land. `fail` hears a pipeline not made; the pools of
 *  that look are then `refused`. `empty`, the step's one word bound where a pool has nothing to
 *  bind, given back with it. */
export function createWebgpuParticleDraw(
  device: GPUDevice,
  stateOf: (pool: ParticlePool) => DrawState | undefined,
  fail: (error: unknown) => void,
  empty: GPUBuffer,
  clipping?: Clipping,
) {
  const layout = drawLayout(device),
    looks = new Map<string, Made>()
  /** The pipelines of `kept`'s look, started by its first pool. */
  const madeOf = (kept: DrawState) => {
    let made = looks.get(kept.lookKey)
    if (!made)
      looks.set(kept.lookKey, (made = buildPipelines(device, layout, kept.look, fail, clipping)))
    return made
  }
  /** Runs `asking` on the pipelines of each look of `pools` that has a state: nothing made. */
  const ask = (pools: readonly ParticlePool[], asking: (made: Made) => void) => {
    for (const pool of pools) {
      const kept = stateOf(pool)
      if (kept) asking(madeOf(kept))
    }
  }
  const scope: DrawScope = {
    device,
    layout,
    empty,
    stateOf,
    madeOf,
    pictures: createParticlePictures(device, fail),
    words: new Float32Array(DRAW_FLOATS),
    order: [],
  }
  return {
    /** Draws `pools` as `view` says (`ParticleView`). Returns the draws encoded, none without a
     *  live particle. */
    draw: (pools: readonly ParticlePool[], view: ParticleView) => drawPools(scope, pools, view),
    /** Asks the routed pipelines of the looks of `pools` off the frame: the frame entry's, before
     *  an image routes a pool through the display layers. */
    askRouted: (pools: readonly ParticlePool[]) => ask(pools, askLookRouted),
    /** Asks the alpha holdout's accumulation of the looks of `pools` off the frame, as `askRouted`
     *  does. */
    askHoldout: (pools: readonly ParticlePool[]) => ask(pools, askLookHoldout),
    /** Brings a pool's picture to its flipbook's, its levels drawn in the encoder ahead of any
     *  pass of the image's particles: the step's, before its pass (`pictures.ts`). */
    picture(pool: ParticlePool, kept: DrawState, encoder: GPUCommandEncoder) {
      const was = kept.picture
      // The group binds the picture: made again at the next draw.
      if (scope.pictures.of(pool, kept, encoder) !== was) kept.depth = undefined
    },
    /** Asks the program that draws the pictures' levels off the frame (`pictures.ts`). */
    askPictures: scope.pictures.ask,
    /** Gives a pool's picture back, its state freed. */
    forget: scope.pictures.forget,
    dispose: scope.pictures.dispose,
  }
}
