import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { grantPending, startGrant, type DeviceGrant } from '../../gpu/core/errorScope.ts'
import { ledgerReplacing } from '../../gpu/core/deviceLedger.ts'
import { grantedPool } from '../../geometry/residency/poolGrants.ts'
import { createUniformPool } from '../../gpu/core/encoderUniforms.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import {
  blendTextureBudget,
  grantsStageStorage,
  stageStorageGranted,
} from '../../gpu/core/stageStorage.ts'
import { foldsDepth, objectShadowAtlasRead } from '../../gpu/core/objectShadowRead.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { ownedReadbacks } from '../../gpu/core/ownedReadback.ts'
import { dualSource } from '../stagePipelines.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import {
  askedWhileLoading,
  firstImageShown,
  followLanding,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { COLOUR_ONLY } from '../../materials/surface/materialBlending.ts'
import { OIT_COMBINE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { OIT_COMBINE_DUAL_WGSL, OIT_COMBINE_WGSL } from './oitWgsl.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import {
  OIT_GLOBAL_DEMAND,
  OIT_PARAMS,
  OIT_POOL_FLOOR,
  oitHeadWords,
  oitParams,
  oitPoolDrawer,
  oitRefusalHolds,
  type OitPoolDraw,
  type OitRefusal,
  oitNodesFitting,
  oitPoolCeiling,
  oitPoolMinimum,
  oitPoolWords,
  oitSamplesFitting,
  oitSplit,
} from './oitLayout.ts'

/**
 * WHAT THE SORTED TRANSLUCENCY NEEDS OF THE DEVICE: the fragment stage of the blend programs binds eight storage buffers (the engine's
 * guarantee), and the two buffers the fragments are collected in (the head and the pool, `oitLayout.ts`) are a ninth and a tenth. A device that
 * grants fewer keeps every layer blended in the order it is drawn, and the programs are made without the stage that collects.
 */
export const OIT_STORAGE_BUFFERS = 10
/** Whether the fragment stage of the programs that sort binds the collect's depth beside the blends' own textures: within the device's sampled
 *  textures (`blendTextureBudget` with the collect group), or folded into the object shadow's packed table where the programs read their
 *  object's shadow (`objectShadow`, `foldsDepth`). On WebGPU's sixteen, without the read, the depth is a seventeenth: never asked of it. */
const grantsCollectDepth = (device: Pick<GPUDevice, 'limits'>, objectShadow: boolean) =>
  blendTextureBudget(device, true).granted.has('collect') ||
  (objectShadow && foldsDepth(objectShadowAtlasRead(device, true)))
/** @internal Read by oit.test.ts. Whether `device` grants the stage that collects: its buffers and its depth (`grantsCollectDepth`). */
export const grantsOit = (device: Pick<GPUDevice, 'limits'>, objectShadow = false) =>
  grantsStageStorage(device, 'fragment', OIT_STORAGE_BUFFERS) &&
  grantsCollectDepth(device, objectShadow)

/** Whether the programs of a session hold the stage that collects the layers a pixel sorts: `wanted` (the project switch `oitSortedPixels`, and no diagnostic variant where the caller has one), on a device that grants the stage (`grantsOit`, the programs reading their object's shadow or not: `objectShadow`). The one answer the programs, their layouts and the groups drawn on them ask. */
export const oitProgramsWanted = (
  wanted: boolean,
  device: Pick<GPUDevice, 'limits'> | undefined,
  objectShadow = false,
) => wanted && !!device && grantsOit(device, objectShadow)

/** What the world asks of the programs for the project switch `wanted` on `device` (`oitProgramsWanted`), at the open or written since: a switch
 *  on that the device cannot honour — its fragment stage binds fewer storage buffers than the collect asks, or fewer sampled textures than the
 *  blends' with the collect's depth — is said once per device, by name, the layers staying blended in drawing order; nothing is asked of it. */
export function oitProgramsAsked(
  wanted: boolean,
  device: GPUDevice | undefined,
  objectShadow = false,
) {
  const granted = oitProgramsWanted(wanted, device, objectShadow)
  if (wanted && device && !granted) {
    const { bound, spare } = blendTextureBudget(device, true)
    sayOnce(
      device,
      'device',
      grantsStageStorage(device, 'fragment', OIT_STORAGE_BUFFERS)
        ? `oitSortedPixels asks ${bound} sampled textures a fragment stage and the device binds ${bound + spare}: the layers stay blended in drawing order`
        : `oitSortedPixels asks ${OIT_STORAGE_BUFFERS} storage buffers a fragment stage and the device binds ${stageStorageGranted(device, 'fragment')}: the layers stay blended in drawing order`,
    )
  }
  return granted
}

/** The parameters are read from a uniform buffer of the pass's own (`createUniformPool`: one per pass of an encoder, given back when the encoder is submitted or dropped). */
const PARAMS_BINDING = { minBindingSize: OIT_PARAMS.words * 4 }

/** The layouts of the buffer: written by the fragments that collect (with the parameters and the depth they test against), written by the pass that combines them (the figures of a pixel). */
export const oitLayouts = oncePerDevice((device: GPUDevice) => {
  const combine = device.createBindGroupLayout({
    label: 'Trillion3D sorted translucency combine',
    entries: [
      computeBufferEntry(0, 'storage', GPUShaderStage.FRAGMENT),
      computeUniformEntry(1, PARAMS_BINDING, GPUShaderStage.FRAGMENT),
      computeBufferEntry(3, 'storage', GPUShaderStage.FRAGMENT),
    ],
  })
  return {
    collect: device.createBindGroupLayout({
      label: 'Trillion3D sorted translucency collect',
      entries: [
        computeBufferEntry(0, 'storage', GPUShaderStage.FRAGMENT),
        computeUniformEntry(1, PARAMS_BINDING, GPUShaderStage.FRAGMENT),
        computeTextureEntry(2, 'depth', '2d', GPUShaderStage.FRAGMENT),
        computeBufferEntry(3, 'storage', GPUShaderStage.FRAGMENT),
      ],
    }),
    combine,
    /** The collect group's layout of a device that folds the depth into the packed table (`ObjectShadowAtlasRead` `'foldedDepth'`, `foldOitDepth`): the head buffer, the parameters and the pool buffer, no depth texture, which are the combination's three bindings. */
    foldedCollect: combine,
  }
})

/** The alpha the combination writes replaces the target's: the reference's separate pass writes its mean transmittance in place of the alpha. */
const ALPHA_REPLACED: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'zero', operation: 'add' }
/** The dual-source draw: the light plus the target multiplied, per channel, by the second source (the transmittance). */
const LIGHT_AND_SCALE: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'src1', operation: 'add' }
/** The first of the two draws without dual-source blending: the target's colour multiplied by the transmittance per channel, its alpha left. */
const SCALED: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'src', operation: 'add' }
/** The second: the light added, the alpha replaced. */
const ADDED: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }

/**
 * The combination's pipelines, once a device, in the order they are drawn: on a device granted dual-source blending one draw (the light added to what
 * the target holds multiplied per channel by the transmittance, the alpha replaced), else two (`oitScale`, then `oitLight`).
 */
export const oitCombinePipelines = oncePerDevice((device: GPUDevice) => {
  const made = (module: GPUShaderModule, entry: string, blend: GPUBlendState, writeMask?: number) =>
    preparedPipeline(
      device,
      fullscreenDescriptor(
        device,
        module,
        oitLayouts(device).combine,
        entry,
        [{ format: HDR_FORMAT, blend, ...(writeMask !== undefined && { writeMask }) }],
        OIT_COMBINE_PASS,
      ),
    )
  if (dualSource(device)) {
    const module = device.createShaderModule({
      label: OIT_COMBINE_PASS,
      code: OIT_COMBINE_DUAL_WGSL,
    })
    return [made(module, 'oitCombine', { color: LIGHT_AND_SCALE, alpha: ALPHA_REPLACED })]
  }
  const module = device.createShaderModule({ label: OIT_COMBINE_PASS, code: OIT_COMBINE_WGSL })
  return [
    made(module, 'oitScale', { color: SCALED, alpha: ALPHA_REPLACED }, COLOUR_ONLY),
    made(module, 'oitLight', { color: ADDED, alpha: ALPHA_REPLACED }),
  ]
})

/** Whether every combination pipeline is compiled: none while any of them compiles. One that is not
 *  is asked while the session drawing on `device` has not shown its first image — that image waits
 *  for it, sorted —, started after it, no frame held (`askedWhileLoading`): the layers are drawn
 *  blended until they land, and their landing draws the view again (`gate`, `followLanding`), a
 *  still one too. Read by index, a compiled one only read: nothing allocated, and nothing asked of
 *  the ledger once all landed — twice a drawn frame where the project sorts. */
export function oitCombineCompiled(device: GPUDevice, gate: LandingGate) {
  const pipelines = oitCombinePipelines(device)
  let compiled = true
  for (let k = 0; k < pipelines.length; k++) {
    const pipeline = pipelines[k]
    if (pipeline.ready) continue
    compiled = false
    askedWhileLoading(device, pipeline)
    followLanding(device, pipeline, gate, CAUSE.blendPipelines)
  }
  return compiled
}

/** The combination's pipelines started with what no frame waits for (`startOitStages`), by index. */
export function startOitCombine(device: GPUDevice) {
  const pipelines = oitCombinePipelines(device)
  for (let k = 0; k < pipelines.length; k++) pipelines[k].start()
}

/**
 * WHAT THE VIEW KEEPS ACROSS A REGROWTH OF ITS BUFFERS: the nodes the images before asked of the pool, counted by the fragments and read back a
 * few images late, and the uniform pool of the parameters. An image draws the layers in as many passes as it needs on the same encoder, each counting its
 * nodes from zero: the combination of a pass keeps the largest count in a word of the head buffer (`OIT_GLOBAL_DEMAND`), which each pass copies to the
 * staging buffer, so that the demand is the largest of the passes' and not the last one's, however many they are. The count of a pass stops at the pool
 * it was drawn on (a fragment takes a node only while the count is under the pool), so a demand that reaches the pool means "at least this much".
 */
interface OitOwn {
  /** The parameters' uniform buffers, one for each pass of an encoder: given back when the encoder is submitted or dropped. */
  uniforms: ReturnType<typeof createUniformPool>
  /** The words of the parameters, written to the pass's buffer. */
  words: ReturnType<typeof wordViews>
  /** The encoder whose passes are being prepared, and how many of them have copied their demand: a new encoder is a new image, whether the last one was submitted or not. */
  encoder: WeakRef<GPUCommandEncoder> | undefined
  passes: number
  /** The images prepared: the clock the refusals are timed by. */
  frame: number
  /** The nodes the images before asked of the pool at most (read back). */
  nodes: number
  /** The frames in a row the demand stayed under a quarter of the pool. */
  quiet: number
  /** The frames in a row the pool was spent (the count of nodes reached it: the sorting wants more than it holds, `oitRefusalHolds`). */
  saturated: number
  /** What the device refused last (`oitRefusalHolds`), and the limits it sets while it holds: the nodes the pool may hold at most, the most samples. */
  refusal: OitRefusal | undefined
  cap: number
  maxSamples: number
  /** What the device granted, adopted at the start of the next image; the grant last offered to a barrier (`oitGrantLanded`). */
  granted: Grant | undefined
  offered: Grant | undefined
  /** The extent the targets are about to take whose buffers are asked ahead (`oitBuffersAhead`): its pixels, the image it was last asked
   *  at (`frame`), and whether the device refused them. */
  ahead: { pixels: number; at: number; refused: boolean } | undefined
}
/** What the device granted: a pool, with the head buffer where the buffers are made whole, for the shape named; no pool where the device grants none larger than the one held (a growth). */
interface Grant {
  readonly head: GPUBuffer | undefined
  readonly pool: GPUBuffer | undefined
  readonly pixels: number
  readonly asked: number
  readonly samples: number
  readonly low: number
  readonly nodes: number
  readonly fitting: number
  destroy(): void
}
/** The ask of a view in flight, one at a time: `dead` once the view was given back (`disposeOit`), which forgets it — the view's next ask is its own — and
 *  destroys at once the set it `made` (made as the ask is asked, under the device's verdict to come), so that a view toggled off and on holds one set,
 *  never one more each toggle; its answer then lands on nothing, no cause, no refusal, nothing taken. `grant` the grant of buffers made whole where the
 *  view holds none — `awaited`: the frames wait for it, asked before the session drawing on the device showed its first image (`firstImageShown`); after
 *  it no frame waits, the layers drawn blended until the grant lands. */
interface Flight {
  dead: boolean
  made: Grant | undefined
  grant: DeviceGrant | undefined
  awaited: boolean
}
/** What a dead flight's halving makes (`Flight.dead`): nothing, a set no view will take. */
const NOTHING_MADE: Grant = {
  head: undefined,
  pool: undefined,
  pixels: 0,
  asked: 0,
  samples: 0,
  low: 0,
  nodes: 0,
  fitting: 0,
  destroy() {},
}
const asks = new WeakMap<object, Flight>()
const DEMAND_READBACKS = 2
/** The frames the demand must stay under a quarter of the pool before the pool is made smaller. */
const SHRINK_FRAMES = 60
const demands = ownedReadbacks<OitOwn>(
  { label: 'oit.demand', bytes: 4, count: DEMAND_READBACKS },
  () => ({
    uniforms: createUniformPool('Trillion3D sorted translucency parameters', OIT_PARAMS.words * 4),
    words: wordViews(new ArrayBuffer(OIT_PARAMS.words * 4)),
    encoder: undefined,
    passes: 0,
    frame: 0,
    nodes: 0,
    quiet: 0,
    saturated: 0,
    refusal: undefined,
    cap: Infinity,
    maxSamples: Infinity,
    granted: undefined,
    offered: undefined,
    ahead: undefined,
  }),
  (own, mapped) => {
    own.nodes = new Uint32Array(mapped, 0, 1)[0]!
  },
)
type OwnedOit = ReturnType<typeof demands.of>

/** The buffers of an image and what binds them: laid out for `pixels` pixels (the targets' extent, whatever size an image draws at) keeping `samples` fragments, `low` of their slots in the head buffer, with a pool of `nodes` nodes. */
export interface OitBuffers {
  /** The head buffer: the globals, the headers, the first `low` slots. */
  readonly buffer: GPUBuffer
  /** The pool buffer: the other slots, the pool, the figures of a pixel; made again when the pool grows or shrinks. */
  pool: GPUBuffer
  /** The groups of the passes, by the parameters' buffer each reads; forgotten when the pool or the depth changes. */
  groups: WeakMap<GPUBuffer, OitGroups>
  /** The depth view the collect groups bind, none where the depth is folded into the packed table. */
  depth: GPUTextureView | undefined
  readonly pixels: number
  /** The samples asked, which the buffers were made for. */
  readonly asked: number
  /** The samples the pixels keep: the asked ones, or fewer where the device cannot allocate the buffers for them. */
  readonly samples: number
  /** The slots of a pixel the head buffer holds. */
  readonly low: number
  nodes: number
  /** The nodes the pool could hold at most on this device for these pixels and samples. */
  readonly fitting: number
  readonly own: OwnedOit
}
/** The groups of a pass: collecting and combining. */
interface OitGroups {
  readonly collect: GPUBindGroup
  readonly combine: GPUBindGroup
}

/** The GPU group a view is drawn with (`rt.gpu`): one object, whose members are traded with the view drawn, so what follows is kept under
 *  the view's own key (`viewKey`) — each view its buffers, their grant, their demand —, given back with the view's targets (`disposeOit`). */
type ViewGpu = Parameters<typeof viewKey>[0]

/** The buffers each view holds, by its key. */
const held = new WeakMap<object, OitBuffers>()

const groupsOf = (device: GPUDevice, buffers: OitBuffers, params: GPUBuffer): OitGroups => {
  const entry = (binding: number, buffer: GPUBuffer, size?: number) => ({
    binding,
    resource: { buffer, ...(size && { size }) },
  })
  const { depth } = buffers
  return {
    collect: device.createBindGroup({
      layout: depth ? oitLayouts(device).collect : oitLayouts(device).foldedCollect,
      entries: [
        entry(0, buffers.buffer),
        entry(1, params, OIT_PARAMS.words * 4),
        ...(depth ? [{ binding: 2, resource: depth }] : []),
        entry(3, buffers.pool),
      ],
    }),
    combine: device.createBindGroup({
      layout: oitLayouts(device).combine,
      entries: [
        entry(0, buffers.buffer),
        entry(1, params, OIT_PARAMS.words * 4),
        entry(3, buffers.pool),
      ],
    }),
  }
}

/**
 * The parameters of the next pass of the image `encoder` carries, written to a uniform buffer of that pass (`createUniformPool`: each pass of each
 * open encoder its own, given back when the encoder is submitted or dropped, so nothing counts the passes), and the groups that read it, made once
 * for the buffer and kept while the pool and the depth view are.
 */
export function oitPassGroups(
  device: GPUDevice,
  buffers: OitBuffers,
  encoder: GPUCommandEncoder,
  depth: GPUTextureView | undefined,
  width: number,
  threshold: number,
  cursor: number,
) {
  const { own } = buffers
  if (buffers.depth !== depth) {
    buffers.depth = depth
    buffers.groups = new WeakMap()
  }
  const { buffer } = own.uniforms.next(device, encoder)
  oitParams(
    own.words,
    width,
    buffers.pixels,
    buffers.samples,
    buffers.low,
    buffers.nodes,
    threshold,
    cursor,
  )
  device.queue.writeBuffer(buffer, 0, own.words.u)
  let groups = buffers.groups.get(buffer)
  if (!groups) buffers.groups.set(buffer, (groups = groupsOf(device, buffers, buffer)))
  return groups
}

type Diagnose = Parameters<typeof grantedPool>[0]['diagnose']

/** What the asks of a view's buffers tell — its runtime: the diagnostics of a refused pool
 *  (`grantedPool`), and the frame gate an answer that changes the next image draws the view again
 *  by (`CAUSE.sortedBuffers`). */
interface OitHost {
  readonly diag: { readonly engineDiagnostic: Diagnose }
  readonly run: { readonly gate: LandingGate }
}

/** The warnings of a device, each said once. */
const said = {
  samples: new WeakSet<GPUDevice>(),
  memory: new WeakSet<GPUDevice>(),
  device: new WeakSet<GPUDevice>(),
}
function sayOnce(device: GPUDevice, kind: keyof typeof said, text: string) {
  if (said[kind].has(device)) return
  said[kind].add(device)
  console.warn(`[trillion3d] sorted translucency: ${text}`)
}

const bufferUsage = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
const poolBuffer = (
  device: GPUDevice,
  pixels: number,
  samples: number,
  low: number,
  nodes: number,
) =>
  device.createBuffer({
    label: 'Trillion3D sorted translucency pool',
    size: oitPoolWords(pixels, samples, low, nodes) * 4,
    usage: bufferUsage(),
  })
const headBuffer = (device: GPUDevice, pixels: number, low: number) =>
  device.createBuffer({
    label: 'Trillion3D sorted translucency head',
    size: oitHeadWords(pixels, low) * 4,
    usage: bufferUsage(),
  })

/** The largest square under `samples`, 0 under one. */
const squareBelow = (samples: number) => Math.floor(Math.sqrt(samples - 1)) ** 2

/** The shape of the buffers asked for, and the nodes the pool is asked at. */
interface Ask {
  readonly pixels: number
  readonly asked: number
  readonly samples: number
  readonly low: number
  readonly fitting: number
  /** The fewest nodes the pool is drawn at after refusals (`OIT_POOL_FLOOR`, or what fits). */
  readonly floor: number
  /** The buffers the view holds whose head buffer is kept: only the pool is made again. None where the buffers are made whole. */
  readonly current: OitBuffers | undefined
  /** The buffers the view holds that the whole new ones replace (more samples, once a refusal is lifted); the old ones stay in use until the new are adopted. */
  readonly upgrading: OitBuffers | undefined
  readonly wanted: number
  /** A pool made smaller is asked once, never made smaller again by a refusal. */
  readonly shrinking: boolean
  /** Made ahead for the extent the targets are about to take (`oitBuffersAhead`): refused, or granted fewer nodes than wanted, they are not
   *  swapped in, and the buffers in place keep their limits. */
  readonly ahead?: boolean
}

/**
 * What one halving of the engine's pool grant (`grantedPool`) allocates: the head buffer too where the view holds none, then the pool of `draw`. A growth
 * is asked of the device only for a pool larger than the one held (none otherwise: the device is not asked, and the grant says "none larger"). The
 * pool is the replacement of the one it replaces on the budget (`ledgerReplacing`); whatever was made is destroyed if the pool is not (a refusal of the
 * budget or any other error is thrown after).
 */
function madeBuffers(device: GPUDevice, shape: Ask, draw: OitPoolDraw): Grant {
  const { pixels, asked, samples, low, fitting, current, upgrading } = shape
  const grant = { pixels, asked, samples, low, fitting }
  if (current && !shape.shrinking && draw.nodes <= current.nodes)
    return { ...grant, head: undefined, pool: undefined, nodes: current.nodes, destroy() {} }
  const head = current ? undefined : headBuffer(device, pixels, low)
  try {
    const replaced = current
      ? current.pool.size
      : upgrading
        ? upgrading.buffer.size + upgrading.pool.size
        : 0
    const pool = ledgerReplacing(device, replaced, () =>
      poolBuffer(device, pixels, samples, low, draw.nodes),
    )
    let gone = false
    return {
      ...grant,
      head,
      pool,
      nodes: draw.nodes,
      // Once: a view given back destroys its ask's set at once (`disposeOit`), and that ask's landing again.
      destroy() {
        if (gone) return
        gone = true
        head?.destroy()
        pool.destroy()
      },
    }
  } catch (error) {
    head?.destroy()
    throw error
  }
}

/**
 * The buffers of the view drawn with `gpu` (its own, `ViewGpu`) for `pixels` pixels (the extent of its translucency targets: an image drawn smaller uses the first of them, with
 * a pitch of its own width, and moves nothing) keeping `samples` fragments each, made again when either changes — those in place serving meanwhile
 * where they hold the new extent's pixels and samples (`serves`). `encoder` is the image's: the first
 * pass prepared on an encoder starts the image. Every buffer comes from the engine's budget API: asked of the device apart from the frame, under its
 * out-of-memory scope and tentatively on the memory budget, and adopted at the start of an image once granted, never used before; until the first
 * buffers are granted the layers are blended in drawing order, the device's answer drawing the view again (`ask`, through `host`). The pool, sized by the demand the last images counted, is bounded to what a pixel's
 * list can ask (`oitPoolCeiling`) and to the device's binding limit; it grows when the demand reaches it and shrinks to twice the demand once the demand
 * has stayed under a quarter of it for 60 frames. A refusal is absorbed: the pool is asked at half the bytes again down to the floor (`oitPoolDraws`,
 * the rule of the other pools), the pool in place is kept where no larger one is granted, the cap lowered to what was granted, and the samples are
 * lowered (to the square below) only when not even the floor pool, with the head buffer and the slots a pixel owns, is granted. A refusal lasts until
 * the extent or the device changes, or 60 images later where the demand has grown (`oitRefusalHolds`): none is permanent. It is said once per device.
 * The slots are split over the head and the pool buffer (`oitSplit`) so that the samples asked fit a device's binding limit when the two together do;
 * where they do not, the pixels keep the most samples that fit (a square, as they are asked) with a warning once per device: the reference has no such
 * case, as it makes its sample textures of the size it asks (the texture creation in `CreateOITData`); none only where not even one sample fits.
 */
export function oitBuffersOf(
  device: GPUDevice,
  gpu: ViewGpu,
  encoder: GPUCommandEncoder,
  pixels: number,
  asked: number,
  host: OitHost,
): OitBuffers | undefined {
  const owner = viewKey(gpu),
    own = demands.of(device, owner)
  const first = own.encoder?.deref() !== encoder
  let current = held.get(owner)
  if (first) startImage(own, encoder, pixels, current)
  // Buffers granted since are adopted at the start of an image, never between the passes of one (the demand of the image's passes lies in the head buffer, the pool in use is named by encoded passes).
  if (first) current = adoptGrant(device, owner, own, pixels, asked, current)
  // Buffers of another extent serve the image where they hold its pixels and keep its samples (#1576): the image is the one buffers made for it
  // give. Those are asked aside meanwhile (`resized`); else the view's buffers go, and new ones are asked.
  if (
    current &&
    (current.asked !== asked ||
      (current.pixels !== pixels && !serves(device, own, current, pixels)))
  ) {
    releaseBuffers(device, owner)
    current = undefined
  }
  if (!current) {
    askFirstBuffers(device, owner, own, pixels, asked, host)
    return undefined
  }
  if (first && current.pixels !== pixels) resized(device, owner, own, current, pixels, host)
  else if (first) {
    const quiet = own.nodes * 4 < current.nodes && current.nodes > oitPoolMinimum(pixels)
    own.quiet = quiet ? own.quiet + 1 : 0
    if (!moreSamples(device, owner, own, current, host)) growth(device, owner, own, current, host)
  }
  return current
}

/** An image of `own` started on `encoder`, the buffers it holds `current`: its passes counted from none, the image counted, and the
 *  images the demand has reached the pool counted; a refusal that no longer holds is lifted (`oitRefusalHolds`), and buffers asked
 *  ahead for an extent no image of the last two was about to take are let go (`oitBuffersAhead`). */
function startImage(
  own: OwnedOit,
  encoder: GPUCommandEncoder,
  pixels: number,
  current: OitBuffers | undefined,
) {
  own.encoder = new WeakRef(encoder)
  own.passes = 0
  own.frame++
  own.saturated = current && own.nodes >= current.nodes ? own.saturated + 1 : 0
  if (own.refusal && !oitRefusalHolds(own.refusal, pixels, own.frame, own.saturated, !!current)) {
    own.refusal = undefined
    own.cap = own.maxSamples = Infinity
  }
  if (own.ahead && own.frame - own.ahead.at > 1) own.ahead = undefined
}

/** The buffers granted to `owner` since the last image, adopted as an image starts: a grant for another ask destroyed; one for another
 *  extent kept where it was made ahead for it (`oitBuffersAhead`), else destroyed; whole buffers adopted where none of this extent are
 *  held, or where they keep more samples than those held; a pool alone put in place of the one held for this extent with the same
 *  samples; any other grant destroyed. The buffers the view holds after. */
function adoptGrant(
  device: GPUDevice,
  owner: object,
  own: OwnedOit,
  pixels: number,
  asked: number,
  current: OitBuffers | undefined,
) {
  const grant = own.granted
  if (!grant) return current
  own.granted = undefined
  if (grant.asked !== asked) grant.destroy()
  else if (grant.pixels !== pixels) {
    if (own.ahead?.pixels === grant.pixels) own.granted = grant
    else grant.destroy()
  } else if (grant.head && (!current || current.pixels !== pixels)) {
    if (current) releaseBuffers(device, owner)
    if (own.ahead?.pixels === pixels) own.ahead = undefined
    return adopted(own, owner, grant)
  } else if (grant.head && current && grant.samples > current.samples) {
    releaseBuffers(device, owner)
    return adopted(own, owner, grant)
  } else if (
    !grant.head &&
    grant.pool &&
    current?.pixels === pixels &&
    grant.samples === current.samples
  ) {
    retire(device, current.pool)
    current.pool = grant.pool
    current.nodes = grant.nodes
    current.groups = new WeakMap()
    own.quiet = 0
  } else grant.destroy()
  return current
}

/** The samples buffers for `pixels` pixels keep on `device`: the asked ones within what a refusal left (`own.maxSamples`) and the device
 *  binds (`oitSamplesFitting`). */
const samplesFor = (device: GPUDevice, own: OwnedOit, pixels: number, asked: number) =>
  oitSamplesFitting(pixels, Math.min(asked, own.maxSamples), storageBufferCap(device.limits))

/** Whether the buffers `current` serve an image of `pixels` pixels as buffers made for it would: they hold its pixels (laid out for more, an
 *  image of fewer uses the first, its pitch its own width) and keep as many samples. */
const serves = (device: GPUDevice, own: OwnedOit, current: OitBuffers, pixels: number) =>
  current.pixels >= pixels && current.samples >= samplesFor(device, own, pixels, current.asked)

/** Buffers made whole for `pixels` pixels, asked aside while `current`, laid out for another extent, serve the images: adopted at the start of
 *  an image once granted. */
function resized(
  device: GPUDevice,
  owner: object,
  own: OwnedOit,
  current: OitBuffers,
  pixels: number,
  host: OitHost,
) {
  // A refusal standing: those in place serve on, rather than buffers of fewer samples.
  if (asks.has(owner) || own.granted || own.refusal) return
  const bind = storageBufferCap(device.limits)
  const samples = samplesFor(device, own, pixels, current.asked)
  ask(device, owner, own, wholeShape(own, pixels, current.asked, samples, bind, current), host)
}

/** What the buffers of the translucency targets about to be swapped in are (`oitBuffersAhead`): ready, asked of the device, or refused. */
export type OitAhead = 'ready' | 'asked' | 'refused'

/**
 * Whether the buffers of the view drawn with `gpu` serve the translucency targets about to be swapped in, of `pixels` pixels
 * (`swapAsideTargets`): none held (the first are asked as ever), those held serve them (`serves`), or the buffers made for them were
 * granted whole. Else they are asked ahead, whole, beside those held, which serve the images of the targets in place till then: the swap
 * waits for them, never an image (#1576). A grant for the extent in place — a growth — gives way: the swap retires those buffers. Refused,
 * or granted fewer nodes than wanted (an image that would sum fragments), they are `refused`: the targets in place stay. `fresh`, a new set
 * asked: a refusal before is forgotten.
 */
export function oitBuffersAhead(
  device: GPUDevice,
  gpu: ViewGpu,
  pixels: number,
  asked: number,
  host: OitHost,
  fresh = false,
): OitAhead {
  const owner = viewKey(gpu),
    current = held.get(owner)
  if (!current || current.asked !== asked) return 'ready'
  const own = demands.of(device, owner)
  if (serves(device, own, current, pixels)) return 'ready'
  // Kept for the swap at each frame that asks, a grant landed among them: the images of the targets in place let it go only after.
  const ahead =
    own.ahead?.pixels === pixels && !fresh ? own.ahead : { pixels, at: 0, refused: false }
  own.ahead = ahead
  ahead.at = own.frame
  const grant = own.granted
  if (grant?.head && grant.pixels === pixels && grant.asked === asked) return 'ready'
  if (ahead.refused) return 'refused'
  const samples = samplesFor(device, own, pixels, asked)
  if (samples === 0) return 'ready'
  if (grant) {
    own.granted = undefined
    grant.destroy()
  }
  if (!asks.has(owner)) {
    const bind = storageBufferCap(device.limits)
    const shape = wholeShape(own, pixels, asked, samples, bind, current)
    ask(device, owner, own, { ...shape, ahead: true }, host)
  }
  return 'asked'
}

/** The bytes the buffers of `pixels` pixels take beside those the view drawn with `gpu` holds, where those do not serve them
 *  (`oitBuffersAhead`): what a set of targets of that extent asks with it (#1576). None where none are held, or those held serve them. */
export function oitBytesAhead(device: GPUDevice, gpu: ViewGpu, pixels: number, asked: number) {
  const owner = viewKey(gpu),
    current = held.get(owner)
  if (!current || current.asked !== asked) return 0
  const own = demands.of(device, owner)
  if (serves(device, own, current, pixels)) return 0
  const samples = samplesFor(device, own, pixels, asked)
  if (samples === 0) return 0
  const shape = wholeShape(own, pixels, asked, samples, storageBufferCap(device.limits), current)
  return (
    (oitHeadWords(pixels, shape.low) + oitPoolWords(pixels, samples, shape.low, shape.wanted)) * 4
  )
}

/** Asks the device for the first buffers of `owner`, which holds none: the samples that fit, one ask at a time. */
function askFirstBuffers(
  device: GPUDevice,
  owner: object,
  own: OwnedOit,
  pixels: number,
  asked: number,
  host: OitHost,
) {
  const bind = storageBufferCap(device.limits)
  const samples = oitSamplesFitting(pixels, Math.min(asked, own.maxSamples), bind)
  if (samples === 0) return
  if (samples < asked) sayFewSamples(device, bind, asked, pixels, samples)
  if (asks.has(owner) || own.granted) return
  ask(device, owner, own, wholeShape(own, pixels, asked, samples, bind, undefined), host)
}

/**
 * The first buffers asked at a frame's entry, before the frames' wait for the device is read (`oitBuffersAwaited`, `deviceAnswer`): before the session's first image the frame that finds the
 * layers to sort is held as the others are, not drawn unsorted; after it, none is held, the layers drawn blended until they land (`Flight.awaited`). Asked as `oitBuffersOf` asks them (the same extent and samples), once, where the view holds none, none is asked or granted and no refusal is in force
 * (the draw's own ask handles a refusal's retry).
 */
export function askOitBuffers(
  device: GPUDevice,
  gpu: ViewGpu,
  pixels: number,
  asked: number,
  host: OitHost,
) {
  const owner = viewKey(gpu)
  if (held.get(owner) || asks.has(owner)) return
  const own = demands.of(device, owner)
  if (own.granted || own.refusal) return
  askFirstBuffers(device, owner, own, pixels, asked, host)
}

const sayFewSamples = (
  device: GPUDevice,
  bind: number,
  asked: number,
  pixels: number,
  samples: number,
) =>
  sayOnce(
    device,
    'samples',
    `the device binds ${bind} bytes of storage, too few for ${asked} samples of ${pixels} pixels; the pixels keep ${samples}`,
  )

/** The buffers made whole for `samples`, the pool at the demand the last images counted. */
function wholeShape(
  own: OwnedOit,
  pixels: number,
  asked: number,
  samples: number,
  bind: number,
  upgrading: OitBuffers | undefined,
): Ask {
  const low = oitSplit(pixels, samples, bind)
  const fitting = Math.min(
    oitNodesFitting(pixels, samples, low, bind),
    oitPoolCeiling(pixels, samples),
  )
  const minimum = Math.min(oitPoolMinimum(pixels), fitting)
  return {
    pixels,
    asked,
    samples,
    low,
    fitting,
    floor: Math.min(OIT_POOL_FLOOR, minimum),
    current: undefined,
    upgrading,
    wanted: Math.min(own.cap, clampLowWins(own.nodes, minimum, fitting)),
    shrinking: false,
  }
}

/**
 * Samples lowered by a refusal, asked again once the refusal is lifted: the buffers the view holds keep fewer samples than the project asks while the
 * device could now bind more (`own.maxSamples` back to unbounded). The larger buffers are made whole beside the held ones, which draw until the
 * grant is adopted. True when such an ask was made or is in flight.
 */
function moreSamples(
  device: GPUDevice,
  owner: object,
  own: OwnedOit,
  current: OitBuffers,
  host: OitHost,
) {
  if (own.refusal || current.samples >= current.asked) return false
  const bind = storageBufferCap(device.limits)
  const samples = oitSamplesFitting(current.pixels, Math.min(current.asked, own.maxSamples), bind)
  if (samples <= current.samples) return false
  if (asks.has(owner) || own.granted) return true
  ask(
    device,
    owner,
    own,
    wholeShape(own, current.pixels, current.asked, samples, bind, current),
    host,
  )
  return true
}

/** The buffers of a grant made whole, held for the view. */
function adopted(own: OwnedOit, owner: object, grant: Grant) {
  const made: OitBuffers = {
    buffer: grant.head!,
    pool: grant.pool!,
    groups: new WeakMap(),
    depth: undefined,
    pixels: grant.pixels,
    asked: grant.asked,
    samples: grant.samples,
    low: grant.low,
    nodes: grant.nodes,
    fitting: grant.fitting,
    own,
  }
  held.set(owner, made)
  return made
}

/** The pool made larger or smaller than the one held, asked at the start of an image once the last ask is answered. */
function growth(
  device: GPUDevice,
  owner: object,
  own: OwnedOit,
  current: OitBuffers,
  host: OitHost,
) {
  if (asks.has(owner) || own.granted) return
  const { pixels, samples, low, fitting } = current
  const minimum = Math.min(oitPoolMinimum(pixels), fitting)
  const shrinks = own.quiet >= SHRINK_FRAMES
  // The count of a pass stops at the pool: a demand that reaches it asks for more than it holds.
  const demand = own.nodes >= current.nodes ? own.nodes + 1 : own.nodes
  const wanted = Math.min(own.cap, clampLowWins(demand, minimum, fitting))
  const target = shrinks
    ? clampLowWins(own.nodes * 2, minimum, own.cap)
    : grownLength(current.nodes, wanted)
  const nodes = Math.min(fitting, own.cap, target)
  if ((wanted > current.nodes && nodes > current.nodes) || (shrinks && nodes < current.nodes))
    ask(
      device,
      owner,
      own,
      {
        pixels,
        asked: current.asked,
        samples,
        low,
        fitting,
        floor: Math.min(OIT_POOL_FLOOR, minimum),
        current,
        upgrading: undefined,
        wanted: nodes,
        shrinking: nodes < current.nodes,
      },
      host,
    )
}

/** Whether `grant` holds fewer nodes than `shape` wanted, which a pool made smaller never does: the fragments past them are summed. */
const short = (grant: Grant, shape: Ask) => !shape.shrinking && grant.nodes < shape.wanted

/** Whether `grant` is one to adopt: a pool made, unless asked ahead (`Ask.ahead`) with fewer nodes than wanted — an image at the new extent
 *  would sum the fragments past them: refused, never swapped in. */
const adopts = (grant: Grant, shape: Ask) => !!grant.pool && !(shape.ahead && short(grant, shape))

/**
 * Asks the device for the buffers `shape` names, apart from the frame, through the engine's pool grant (`grantedPool`: the halving rule, the device's
 * out-of-memory scope, the budget's tentative admission, the `gpu-out-of-memory` diagnostic). The answer lands in `own.granted`; a refusal lowers what
 * the view may ask for (`own.cap`, `own.maxSamples`), starts the clock of its retry (`own.refusal`) and is said once per device; a failure of the ask itself is a
 * refusal too, and buffers asked ahead granted fewer nodes than wanted are one (`adopts`, `refused`). One ask at a time for a view, and one set: a view given back meanwhile (`disposeOit`) forgets its ask and destroys at once the set it made
 * (`Flight.made`), a halving after that makes none, and the answer lands on nothing, so a view asked again at once asks anew beside no other set. Where the view holds
 * no buffers the frames wait for the answer (`oitBuffersAwaited`), before the session's first image alone (`Flight.awaited`). An answer that changes the
 * view's next image — buffers to adopt, or its first ones refused, asked again with fewer samples — draws the view again, a still one too (`CAUSE.sortedBuffers`):
 * no frame asks the device meanwhile.
 */
function ask(device: GPUDevice, owner: object, own: OwnedOit, shape: Ask, host: OitHost) {
  if (asks.has(owner)) return
  const flight: Flight = {
    dead: false,
    made: undefined,
    grant: undefined,
    awaited: !firstImageShown(device),
  }
  asks.set(owner, flight)
  // The view's first buffers: it holds none.
  const first = !shape.current && !shape.upgrading
  const refuse = (nodes: number | undefined) => refused(device, own, shape, nodes)
  const answered = (adoptable: boolean) => {
    if (adoptable || first) host.run.gate.resourcesChanged(CAUSE.sortedBuffers)
  }
  const floor = shape.shrinking ? shape.wanted : (shape.current?.nodes ?? shape.floor)
  const { draw, bytes } = oitPoolDrawer(shape.pixels, shape.samples, shape.low, shape.wanted, floor)
  /** Ends the flight; true when the view was given back meanwhile. */
  const over = () => {
    if (asks.get(owner) === flight) asks.delete(owner)
    return flight.dead
  }
  const work = grantedPool({
    device,
    name: 'oit',
    budgetBytes: bytes,
    draw,
    make: (pool) => (flight.made = flight.dead ? NOTHING_MADE : madeBuffers(device, shape, pool)),
    diagnose: host.diag.engineDiagnostic,
  }).then(
    (granted) => {
      const grant = granted?.made
      let adoptable = false
      try {
        if (over()) return
        if (!grant) refuse(undefined)
        else if (adopts(grant, shape)) {
          own.granted = grant
          adoptable = true
        }
        if (grant && short(grant, shape)) refuse(grant.nodes)
        answered(adoptable)
      } finally {
        if (grant && !adoptable) grant.destroy()
      }
    },
    () => {
      if (over()) return
      refuse(undefined)
      answered(false)
    },
  )
  // Buffers made whole where none is held: before the session's first image the frames wait for them, the unsorted image never shown
  // (`Flight.awaited`); after it the layers are drawn blended until they land.
  if (first) flight.grant = startGrant(work)
}

/** What a refusal of `shape` lowers for the view — the pool it may ask (`own.cap`), its samples (`own.maxSamples`) where not even the floor of
 *  buffers made whole is granted (`nodes` none), the count of a shrink begun again (`own.quiet`) —, the clock of its retry (`own.refusal`), said
 *  once per device. Buffers asked ahead (`Ask.ahead`) lower nothing: they are not swapped in (`oitBuffersAhead`), and the buffers in place keep
 *  their limits. */
function refused(device: GPUDevice, own: OwnedOit, shape: Ask, nodes: number | undefined) {
  if (shape.ahead) {
    if (own.ahead?.pixels === shape.pixels) own.ahead.refused = true
    return sayOnce(
      device,
      'memory',
      `the device refused the buffers of ${shape.pixels} pixels the targets about to be swapped in ask; those in place stay`,
    )
  }
  own.refusal = { pixels: shape.pixels, frame: own.frame }
  if (shape.current) {
    if (shape.shrinking) own.quiet = 0
    else own.cap = nodes ?? shape.current.nodes
  } else if (nodes === undefined) own.maxSamples = squareBelow(shape.samples)
  else own.cap = nodes
  const holds = shape.current ?? shape.upgrading
  sayOnce(
    device,
    'memory',
    nodes === undefined
      ? `the device refused ${shape.current ? 'a pool' : 'the buffers'} of ${shape.pixels} pixels and ${shape.samples} samples, down to the floor; ${holds ? `the ${shape.current ? 'pool stays at' : 'buffers stay at'} ${shape.current ? `${shape.current.nodes} nodes` : `${holds.samples} samples`}, the fragments past it are summed` : 'the pixels keep fewer samples, or none'}`
      : `the device granted a pool of ${nodes} nodes of the ${shape.wanted} asked; the fragments past it are summed`,
  )
}

/** The grant of the first buffers of the view `flight` asks for, while the device answers it. */
const firstGrant = (flight: Flight | undefined) =>
  flight && !flight.dead ? grantPending(flight.grant) : undefined

/** The sorted translucency's buffers the view drawn with `gpu` waits for the device to grant while it holds none, for the frame loop to hold the frame on
 *  (`deviceAnswer`): asked before the session's first image alone (`Flight.awaited`). */
export const oitBuffersAwaited = (gpu: ViewGpu) => {
  const flight = asks.get(viewKey(gpu))
  return flight?.awaited ? firstGrant(flight) : undefined
}

/** The first buffers of the view drawn with `gpu` in flight, whether the frames wait for them or not: what a barrier waits for (`oitLanding`). */
export const oitBuffersLanding = (gpu: ViewGpu) => firstGrant(asks.get(viewKey(gpu)))

/** Whether the view drawn with `gpu` holds buffers the device granted that no image took yet, told once a grant: a barrier that began after
 *  they landed draws the image that takes them (`oitLanding`), and one that cannot take them — filtered, or drawing no layer — is drawn no
 *  more for them. */
export function oitGrantLanded(gpu: ViewGpu) {
  const own = demands.peek(viewKey(gpu))
  if (!own?.granted || own.offered === own.granted) return false
  own.offered = own.granted
  return true
}
/**
 * After the image's fragments are composed: the largest count of nodes the passes asked of the pool, kept in the head buffer by the combination, is
 * copied to be read a few images late (each pass copies it, the last copy being the largest), then the pass's own count is cleared for the next pass.
 */
export function copyOitDemand(encoder: GPUCommandEncoder, { buffer, own }: OitBuffers) {
  own.passes++
  const staging = own.ring.take()
  if (staging) encoder.copyBufferToBuffer(buffer, OIT_GLOBAL_DEMAND * 4, staging, 0, 4)
}

/** Before an image's first pass collects: the largest count of the image's passes starts from zero. */
export function clearOitDemand(encoder: GPUCommandEncoder, { buffer, own }: OitBuffers) {
  if (own.passes === 0) encoder.clearBuffer(buffer, OIT_GLOBAL_DEMAND * 4, 4)
}

/** After the frame's submit: the copy of the demand maps. The passes and the parameters belong to the encoder, which counts a submit and an abandon alike. */
export function oitSubmitted(gpu: ViewGpu) {
  demands.peek(viewKey(gpu))?.ring.submitted()
}

function releaseBuffers(device: GPUDevice, owner: object) {
  const current = held.get(owner)
  if (current) {
    retire(device, current.buffer)
    retire(device, current.pool)
  }
  held.delete(owner)
}

/** Whether the view drawn with `gpu` holds anything of the sorting — buffers, an ask in flight, the demand it counted —: what a view that stopped
 *  sorting gives back (`disposeOit`), one lookup where it holds nothing. */
export const oitHeld = (gpu: ViewGpu) => demands.peek(viewKey(gpu)) !== undefined

/** Gives the buffers of the view drawn with `gpu`, the demand it counted and its parameters back: with its targets (`releaseTargets`), its
 *  release included, or the sorting turned off; another view's stay. An ask in flight is forgotten (`Flight.dead`): the sorting turned on again
 *  asks anew at once, and the old answer, landing on a view that no longer waits for it, is destroyed. */
export function disposeOit(device: GPUDevice, gpu: ViewGpu) {
  const owner = viewKey(gpu)
  releaseBuffers(device, owner)
  const flight = asks.get(owner)
  if (flight) {
    flight.dead = true
    flight.made?.destroy()
    asks.delete(owner)
  }
  const own = demands.dispose(owner)
  if (own) {
    own.granted?.destroy()
    own.uniforms.release(device)
  }
}
