import {
  PARTICLE_BLENDS,
  type ParticleBlend,
  type ParticlePool,
} from '../../../../sdk-core/src/fluids/particles.ts'
import { checkShaderModule } from '../../gpu/core/shaderModule.ts'
import {
  buildRenderPipeline,
  preparedPipeline,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import { HOLDOUT_TARGET } from '../../blend/holdout.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import { DRAW, DRAW_FLOATS, drawOrder, writeDrawWords, writeViewAxes } from '../drawWords.ts'
import { displayMaskLayout, type DisplayFilter } from '../../blend/display/displayFilter.ts'
import { DISC_TOPOLOGY, particleDrawShader } from './particlesWgsl.ts'
import type { DrawModules } from './moduleSet.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { DIRECT_AT } from '../../lighting/deferred/view.ts'
import { particleTargets } from '../particleTargets.ts'
import { PARTICLE_DRAW_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  sequentialEntries,
  computeBufferEntry,
  computeTextureEntry,
} from '../../gpu/core/computeBindings.ts'

/** What the draw keeps in a pool's step state: its words, its group and the depth it was made on
 *  (none: made again at the next draw), its curves' table, and the modules its look compiles and
 *  their key (`poolModules.ts`). */
export type DrawState = {
  state: GPUBuffer
  draw: GPUBuffer
  drawn?: GPUBindGroup
  depth?: GPUTextureView
  curves?: GPUBuffer
  look: DrawModules
  lookKey: string
}

/** The draw's group layout: its words, the pool's state, the opaque depth and the curves' table. */
const drawLayout = (device: GPUDevice) => {
  const { VERTEX, FRAGMENT } = GPUShaderStage
  return device.createBindGroupLayout({
    label: PARTICLE_DRAW_PASS,
    entries: [
      computeBufferEntry(0, 'uniform', VERTEX | FRAGMENT),
      computeBufferEntry(1, 'read-only-storage', VERTEX),
      computeTextureEntry(2, 'depth', '2d', FRAGMENT),
      computeBufferEntry(3, 'read-only-storage', VERTEX),
    ],
  })
}

/** The routed pipeline of each blend of `module`'s look on `layout`, its layout made by the first
 *  one asked. */
function routedPipelines(device: GPUDevice, layout: GPUBindGroupLayout, module: GPUShaderModule) {
  let routedLayout: GPUPipelineLayout | undefined
  return preparedPipelines((blend: ParticleBlend) =>
    preparedPipeline(device, {
      label: `${PARTICLE_DRAW_PASS} ${blend} routed`,
      layout: (routedLayout ??= device.createPipelineLayout({
        bindGroupLayouts: [layout, displayMaskLayout(device)],
      })),
      vertex: { module, entryPoint: 'vs' },
      primitive: { topology: DISC_TOPOLOGY },
      fragment: {
        module,
        entryPoint: 'fsRouted',
        constants: { DISPLAY_ROUTE: 1 },
        targets: particleTargets(blend, true),
      },
    }),
  )
}

/** The draw's pipelines of the look `look` on `layout`: the plain one of each blend, compiled in
 *  the background once its module's check passes, and the routed ones, prepared when asked. `fail`
 *  hears a pipeline not made, `failed` holding from then on. `clipping`, the way the module cuts at
 *  a view's plane (the project switch, `../../gpu/core/clipDistances.ts`): none, the text holds none
 *  of it. */
function buildPipelines(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  look: DrawModules,
  fail: (error: unknown) => void,
  clipping?: Clipping,
) {
  const plain: Partial<Record<ParticleBlend, GPURenderPipeline>> = {}
  // One module, its two fragment entries (`particleDrawShader`): made at once, so a routed
  // pipeline asked before its check settles builds on it.
  const module = device.createShaderModule({
      label: 'PARTICLE_DRAW',
      code: particleDrawShader(look, clipping),
    }),
    plainLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const routed = routedPipelines(device, layout, module)
  // The alpha holdout's accumulation, made at the first image that draws it.
  let holdoutPipeline: PreparedPipeline<GPURenderPipeline> | undefined
  const holdout = () =>
    (holdoutPipeline ??= preparedPipeline(device, {
      label: `${PARTICLE_DRAW_PASS} alpha holdout`,
      layout: plainLayout,
      vertex: { module, entryPoint: 'vs' },
      primitive: { topology: DISC_TOPOLOGY },
      fragment: { module, entryPoint: 'fsHoldout', targets: [HOLDOUT_TARGET] },
    }))
  const made = { plain, routed, holdout, failed: false }
  checkShaderModule(module, 'PARTICLE_DRAW')
    .then(() =>
      Promise.all(
        PARTICLE_BLENDS.map(async (blend) => {
          plain[blend] = await buildRenderPipeline(device, {
            label: `${PARTICLE_DRAW_PASS} ${blend}`,
            layout: plainLayout,
            vertex: { module, entryPoint: 'vs' },
            primitive: { topology: DISC_TOPOLOGY },
            fragment: { module, entryPoint: 'fs', targets: particleTargets(blend) },
          })
        }),
      ),
    )
    .catch((error) => ((made.failed = true), fail(error)))
  return made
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
  if (filter) drawTargets.push(...filter.attachments())
  const pass = encoder.beginRenderPass(DRAW_PASS)
  pass.setViewport(0, 0, width, height, 0, 1)
  return pass
}

/** The pool's group on `layout`, made again only when the depth target or its table changed;
 *  `empty` bound where it has no table. */
function drawGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  kept: DrawState,
  depth: GPUTextureView,
  empty: GPUBuffer,
) {
  if (kept.depth !== depth) {
    const buffers = [kept.draw, kept.state].map((buffer) => ({ buffer }))
    const entries = sequentialEntries([...buffers, depth, { buffer: kept.curves ?? empty }])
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
type Made = ReturnType<typeof buildPipelines>

/** The pipeline `view` draws `pool` with among `made`, its look's: the alpha holdout's — a
 *  premultiplied pool's alone —, the routed one of its blend, or the plain one; none until it
 *  lands, and none ever where its look failed, the pool then `refused`. */
function pipelineOf(pool: ParticlePool, made: Made, view: ParticleView) {
  const blend = pool.spawn.blend
  pool.refused ||= made.failed
  if (view.holdout) return blend === 'premultiplied' ? made.holdout().get() : undefined
  return view.filter ? made.routed.of(blend).get() : made.plain[blend]
}

/** What the draw draws with: its device, group layout, the word bound where a pool has no table,
 *  each pool's state and its look's pipelines, the words written for each pool and the order the
 *  pools are drawn in, kept from image to image. */
type DrawScope = {
  device: GPUDevice
  layout: GPUBindGroupLayout
  empty: GPUBuffer
  stateOf: (pool: ParticlePool) => DrawState | undefined
  madeOf: (kept: DrawState) => Made
  words: Float32Array<ArrayBuffer>
  order: ParticlePool[]
}

/** Draws `pools` as `view` says, far to near, in one pass opened by the first that draws; returns
 *  the draws encoded. */
function drawPools(scope: DrawScope, pools: readonly ParticlePool[], view: ParticleView) {
  const { device, layout, empty, words } = scope,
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
    if (!kept || !pipeline) continue
    writeDrawWords(words, pool, view.viewProj, view.clipPlane)
    device.queue.writeBuffer(kept.draw, 0, words)
    const routes = view.holdout ? undefined : filter
    pass ??= beginDraw(encoder, view.holdout ?? view.target, routes, width, height)
    if (routes) pass.setBindGroup(1, routes.maskGroup)
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, drawGroup(device, layout, kept, view.depth, empty))
    // The live slots' span the step wrote (`particlesWgsl`): no slot past it is drawn.
    pass.drawIndirect(kept.state, 0)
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
 *  that look are then `refused`. */
export function createWebgpuParticleDraw(
  device: GPUDevice,
  stateOf: (pool: ParticlePool) => DrawState | undefined,
  fail: (error: unknown) => void,
  clipping?: Clipping,
) {
  const layout = drawLayout(device),
    looks = new Map<string, Made>(),
    empty = device.createBuffer({
      label: `${PARTICLE_DRAW_PASS} empty`,
      size: 16,
      usage: GPUBufferUsage.STORAGE,
    })
  /** The pipelines of `kept`'s look, started by its first pool. */
  const madeOf = (kept: DrawState) => {
    let made = looks.get(kept.lookKey)
    if (!made)
      looks.set(kept.lookKey, (made = buildPipelines(device, layout, kept.look, fail, clipping)))
    return made
  }
  /** Runs `asking` on the pipelines of each look of `pools` that has a state. */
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
    words: new Float32Array(DRAW_FLOATS),
    order: [],
  }
  return {
    /** Draws `pools` as `view` says (`ParticleView`). Returns the draws encoded, none without a
     *  live particle. */
    draw: (pools: readonly ParticlePool[], view: ParticleView) => drawPools(scope, pools, view),
    /** Asks the routed pipelines of the looks of `pools` off the frame: the frame entry's, before
     *  an image routes a pool through the display layers. */
    askRouted: (pools: readonly ParticlePool[]) =>
      ask(pools, (made) => PARTICLE_BLENDS.forEach((blend) => made.routed.of(blend).ask())),
    /** Asks the alpha holdout's accumulation of the looks of `pools` off the frame, as `askRouted`
     *  does. */
    askHoldout: (pools: readonly ParticlePool[]) => ask(pools, (made) => made.holdout().ask()),
  }
}
