import {
  PARTICLE_BLENDS,
  type ParticlePool,
} from '../../../../../sdk-core/src/modules/particles/particles.ts'
import {
  DRAW,
  DRAW_FLOATS,
  DRAW_SLOTS,
  writeDrawWords,
  writePlaceDraw,
  writeViewAxes,
} from '../drawWords.ts'
import { translucencyPassBit } from '../../../blend/translucencyPasses.ts'
import { drawOrder } from '../drawOrder.ts'
import type { DisplayFilter } from '../../../blend/display/displayFilter.ts'
import type { DrawModules } from './moduleSet.ts'
import type { Clipping } from '../../../gpu/core/clipDistances.ts'
import { buildPipelines, type DrawPipelines } from './drawPipelines.ts'
import { DIRECT_AT } from '../../../lighting/deferred/view.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { createParticlePictures, type ParticlePictures, type PictureHold } from './pictures.ts'
import type { PoolRing } from './poolStep.ts'
import type { ParticleMeshDraw } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import type { Placement } from './arenas.ts'
import type { Range } from './arenaSpace.ts'
import { headAt } from './arena.ts'
import { drawGroup, drawLayout } from './drawGroups.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { loadedColourTarget } from '../../../gpu/core/passTargets.ts'
import {
  askedWhileLoading,
  swappedPipeline,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'

/** What the draw keeps in a pool's step state: its place in its arena (`Placement`), its words, its
 *  group with the depth and its arena's stamp it was made on (none: made again at the next
 *  draw — a new picture or list, or another place, forgets it), its curves' rows among its arena's
 *  tables, the modules its look compiles and their key (`poolModules.ts`), its ring — whose next
 *  birth number gives each slot its particle's —, and its picture (`pictures.ts`). */
export type DrawState = PictureHold &
  Placement & {
    draw: GPUBuffer
    drawn?: GPUBindGroup
    depth?: GPUTextureView
    drawnOn?: number
    curveRows?: Range
    look: DrawModules
    lookKey: string
    ring: PoolRing
    /** A sorted pool's list: the draw's arguments, then the slots it draws (`poolSort.ts`). */
    sortList?: GPUBuffer
    /** A mesh's corners' rows among its arena's tables, the mesh they were made from, and the
     *  vertices a particle its heads hold — a mesh's corners, a disc's four (`meshDraw.ts`). */
    cornerRows?: Range
    cornersOf?: ParticleMeshDraw
    vertices: number
  }

const { target: drawTarget, descriptor: DRAW_PASS } = frameRecord(
  loadedColourTarget(PARTICLE_DRAW_PASS),
)
const drawTargets = DRAW_PASS.colorAttachments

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

/** How the image shows a pool, after its own words: `tone`'s scale and curve (1 and 0 without
 *  one, or one too short to hold them) and pre-exposure (1), the tone table's baking words `bake`,
 *  whether it is `unlit`, and the `width × height` the image draws in. A tone's word is read only
 *  where `tone` holds it, never merged with an `undefined`, which boxes the number, and the baking
 *  words are copied one at a time: nothing allocated (docs/engine/rules-across-files.md, "No
 *  garbage in a frame"). */
function writeShowWords(
  words: Float32Array,
  tone: ArrayLike<number> | undefined,
  bake: ArrayLike<number> | undefined,
  unlit: boolean,
  width: number,
  height: number,
) {
  const toned = tone ? tone.length : 0
  words[DRAW.at.exposure] = DIRECT_AT.shown < toned ? tone![DIRECT_AT.shown] : 1
  words[DRAW.at.curve] = 4 < toned ? tone![4] : 0
  words[DRAW.at.unlit] = unlit ? 1 : 0
  words[DRAW.at.drawn] = width
  words[DRAW.at.drawn + 1] = height
  words[DRAW.at.preExposure] = DIRECT_AT.preExposure < toned ? tone![DIRECT_AT.preExposure] : 1
  const baked = bake ? bake.length : 0
  for (let at = 0; at < baked; at++) words[DRAW.at.bake + at] = bake![at]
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
  /** The tone table's baking words (`../../../lighting/toneLut.ts`), which a disc routed through the
   *  display layers (`filter`) shows its colour through; none else reads them. */
  bake?: ArrayLike<number>
  unlit?: boolean
  /** The view's clip plane in the world, `dot(xyz, p) + w` at least 0 drawn, all zero for a view
   *  that clips nothing (`../../../frame/render/viewClip.ts`); none when absent. */
  clipPlane?: ArrayLike<number>
  /** The alpha holdout's target (`../../../blend/holdout.ts`): the premultiplied pools then lay what they let
   *  through there, `target` unused, the others nothing. */
  holdout?: GPUTextureView
  /** The session's frame gate, which a routed or holdout program swapped in tells as it lands
   *  (`pipelineOf`). */
  gate: LandingGate
}

/** A look's pipelines (`buildPipelines`). */
type Made = DrawPipelines

/** The pipeline `view` draws `pool` with among `made`, its look's, on `device`: the alpha
 *  holdout's — a premultiplied pool's alone —, the routed one of its blend, both swapped in
 *  (`swappedPipeline`: asked for the session's first image, which waits for it; started after it,
 *  no frame held — the pool left out of the image, as it is until its look's plain pipeline lands
 *  —, a page's read waiting for it and its landing telling the view's gate, so a view at rest is
 *  drawn again with it), or the plain one; none until it lands, and none ever where its look
 *  failed, the pool then `refused`. */
function pipelineOf(device: GPUDevice, pool: ParticlePool, made: Made, view: ParticleView) {
  const blend = pool.spawn.blend
  pool.refused ||= made.failed
  if (view.holdout)
    return blend === 'premultiplied'
      ? swappedPipeline(device, made.holdout(), view.gate)
      : undefined
  return view.filter ? swappedPipeline(device, made.routed.of(blend), view.gate) : made.plain[blend]
}

/** A look's routed pipelines, one a blend, known ahead of the image that routes a pool: each
 *  asked for the session's first image, which waits for it, started after it, no frame held
 *  (`askedWhileLoading`); made once. */
function askLookRouted(device: GPUDevice, made: Made) {
  for (let b = 0; b < PARTICLE_BLENDS.length; b++) {
    const routed = made.routed.of(PARTICLE_BLENDS[b])
    if (!routed.ready) askedWhileLoading(device, routed)
  }
}
/** A look's alpha holdout's pipeline, known ahead as `askLookRouted` knows the routed ones. */
function askLookHoldout(device: GPUDevice, made: Made) {
  const holdout = made.holdout()
  if (!holdout.ready) askedWhileLoading(device, holdout)
}

/** What the draw draws with: its device, group layout, the word bound where a pool has no list,
 *  each pool's state and its look's pipelines, the words written for each pool and the order the
 *  pools are drawn in — its first the count `drawOrder` gives —, kept from image to image. */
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
    { encoder, filter, size } = view,
    width = size[0],
    height = size[1]
  // The same for every pool, beside the words each pool writes (`writeDrawWords`).
  writeShowWords(words, view.tone, filter && view.bake, view.unlit ?? false, width, height)
  writeViewAxes(words, view.world)
  let pass: GPURenderPassEncoder | undefined,
    draws = 0
  const order = scope.order,
    ordered = drawOrder(pools, view.eye, order, view.passes)
  for (let at = 0; at < ordered; at++) {
    const pool = order[at],
      kept = scope.stateOf(pool),
      pipeline = kept && pipelineOf(device, pool, scope.madeOf(kept), view)
    // A flipbook's pool waits for its picture (`picture`), a sorted pool for its first list.
    const listed = kept?.look.sorted ? kept.sortList : kept?.arena.state
    if (!kept || !pipeline || !listed || (pool.spawn.flipbook && !kept.picture)) continue
    writeDrawWords(words, pool, view.viewProj, view.clipPlane, kept.ring.born)
    writePlaceDraw(words, kept)
    // A pool drawn twice in one image — the layers' alpha holdout after them — reads each draw's
    // own words: the queue writes both before the image runs.
    const slot = DRAW_SLOTS[view.holdout ? 1 : 0]
    device.queue.writeBuffer(kept.draw, slot[0], words)
    const routes = view.holdout ? undefined : filter
    pass ??= beginDraw(encoder, view.holdout ?? view.target, routes, width, height)
    if (routes) pass.setBindGroup(1, routes.maskGroup)
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, drawGroup(device, scope.layout, scope.empty, kept, view.depth), slot)
    // The live slots' span the step wrote, its member's window (`particlesWgsl`): no slot past it is
    // drawn; a sorted pool's live slots its sort listed.
    pass.drawIndirect(listed, kept.look.sorted ? 0 : headAt(kept.member))
    draws++
  }
  pass?.end()
  return draws
}

/** Runs `asking` on the pipelines of each look of `pools` that has a state: nothing made. */
function askLooks(
  { device, stateOf, madeOf }: DrawScope,
  pools: readonly ParticlePool[],
  asking: (device: GPUDevice, made: Made, pool: ParticlePool) => void,
) {
  for (let at = 0; at < pools.length; at++) {
    const kept = stateOf(pools[at])
    if (kept) asking(device, madeOf(kept), pools[at])
  }
}

/** The passes of `pools` with one that can be drawn, `routed` through the display layers or not:
 *  its look's pipeline landed, started by its first pool. */
function landedPasses(scope: DrawScope, pools: readonly ParticlePool[], routed: boolean) {
  let passes = 0
  askLooks(scope, pools, (_, { plain, routed: through }, { spawn }) => {
    if (routed ? through.of(spawn.blend).ready : plain[spawn.blend])
      passes |= translucencyPassBit(spawn.translucencyPass)
  })
  return passes
}

/** The WebGPU particle draw: one pass over the translucency target, one indirect instanced draw
 *  per live pool — its instances the window of live slots its step wrote, its member's of its
 *  arena's (`arena.ts`) —, the opaque depth read for the soft edge. Its pipelines compile in the
 *  background, once a look (`DrawModules`), the first pool of a look starting them; a pool is drawn
 *  once its look's pipeline of its blend has arrived; those routed through the display layers and
 *  the alpha holdout's are known ahead by the frame entry that draws such an image (`askRouted`,
 *  `askHoldout`) and swapped in by the image that draws them (`pipelineOf`), no frame held.
 *  `fail` hears a pipeline not made; the pools of that look are then `refused`. `empty`, the step's
 *  one word bound where a pool has nothing to bind, given back with it. */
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
    landed: (pools: readonly ParticlePool[], routed: boolean) => landedPasses(scope, pools, routed),
    /** Draws `pools` as `view` says (`ParticleView`). Returns the draws encoded, none without a
     *  live particle. */
    draw: (pools: readonly ParticlePool[], view: ParticleView) => drawPools(scope, pools, view),
    /** The routed pipelines of the looks of `pools`, known ahead (`askLookRouted`): the frame
     *  entry's, before an image routes a pool through the display layers. */
    askRouted: (pools: readonly ParticlePool[]) => askLooks(scope, pools, askLookRouted),
    /** The alpha holdout's accumulation of the looks of `pools`, known ahead as `askRouted` knows
     *  the routed ones. */
    askHoldout: (pools: readonly ParticlePool[]) => askLooks(scope, pools, askLookHoldout),
    /** Brings a pool's picture to its flipbook's, its levels drawn in the encoder ahead of any
     *  pass of the image's particles: the step's, before its pass, their program swapped in under
     *  the image's frame gate `gate` (`pictures.ts`). */
    picture(pool: ParticlePool, kept: DrawState, encoder: GPUCommandEncoder, gate: LandingGate) {
      const was = kept.picture
      // The group binds the picture: made again at the next draw.
      if (scope.pictures.of(pool, kept, encoder, gate) !== was) kept.depth = undefined
    },
    /** The program that draws the pictures' levels, known ahead (`pictures.ts`). */
    askPictures: scope.pictures.ask,
    /** Gives a pool's picture back, its state freed. */
    forget: scope.pictures.forget,
    dispose: scope.pictures.dispose,
  }
}
