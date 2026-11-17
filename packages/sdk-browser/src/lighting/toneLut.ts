import { joined } from '../../../sdk-core/src/runtime/joined.ts'
import { postSamplers } from '../gpu/core/postSamplers.ts'
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import {
  COLOR_GRADING_RULES,
  type ColorGradingValues,
} from '../../../sdk-core/src/contracts/colorGradingOptions.ts'
import { readingDiffers } from '../../../sdk-core/src/contracts/settingRules.ts'
import { TONE_TABLE_PASS } from '../diagnostic/time/stage/passLabels.ts'
import {
  COMPUTE,
  computeStorageTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../gpu/core/computeStages.ts'
import { programSwapped, type LandingGate } from './deferred/compileLedger.ts'
import { ledgerAdmitted, ledgerRoom } from '../gpu/core/deviceLedger.ts'
import {
  commitOnSubmit,
  commitSubmitted,
  isSettledEncoder,
  retire,
  submitCommands,
} from '../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../gpu/core/oncePerDevice.ts'
import { texelBytesOf } from '../gpu/core/textureBytes.ts'
import { uniformBlock } from '../gpu/core/uniformBlock.ts'
import { writeBake } from './toneBakeParams.ts'
import {
  BAKE_BYTES,
  BAKE_GROUP,
  BAKE_LAYOUT,
  toneBakeShader,
  toneTableFormat,
  type ToneTableFormat,
} from './toneBakeWgsl.ts'
import { TONE_READ_WORDS } from './toneLutRead.ts'

const PASS: GPUComputePassDescriptor = { label: TONE_TABLE_PASS }

/** The baking's program once a device, prepared off the thread: its layout and its compute stage. */
const bakePrograms = oncePerDevice((device: GPUDevice) => {
  const format = toneTableFormat(device.features)
  const layout = device.createBindGroupLayout({
    label: TONE_TABLE_PASS,
    entries: [
      computeUniformEntry(0, { minBindingSize: BAKE_BYTES }, COMPUTE),
      computeStorageTextureEntry(1, format, 'write-only', '3d', COMPUTE),
    ],
  })
  return {
    layout,
    stage: preparedComputeStage(
      device,
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      device.createShaderModule({ label: TONE_TABLE_PASS, code: toneBakeShader(format) }),
      'bakeTable',
      undefined,
      TONE_TABLE_PASS,
    ),
  }
})

/** The cube's side for `values`: the setting, held to the largest 3D texture the device makes. */
const sideOf = (device: GPUDevice, values: ColorGradingValues) =>
  Math.min(values.lutSize, device.limits?.maxTextureDimension3D ?? Infinity)

/** The texels a side of a table made before any setting is read: the setting's default. */
const DEFAULT_SIZE = COLOR_GRADING_RULES.lutSize.default
/** The least cube there is: the setting's own least. */
const LEAST_SIZE = COLOR_GRADING_RULES.lutSize.range[0]

/** The bytes of a cube of `side` texels a side in `format`. */
const cubeBytes = (format: ToneTableFormat, side: number) => side ** 3 * texelBytesOf(format)
/** The largest side whose cube of `format` `room` bytes hold, the least cube at least. */
const sideHolding = (format: ToneTableFormat, room: number) =>
  Math.max(LEAST_SIZE, Math.floor(Math.cbrt(Math.max(room, 0) / texelBytesOf(format))))

/** The baking's program of `device`, known ahead of any lit image: asked while the session has not
 *  shown its first image, which waits for it; after it swapped in, no frame held, a page's read
 *  waiting for it and its landing telling `gate`, so a view at rest is drawn again with it
 *  (`programSwapped`). Asked by every frame entry of a session whose lighting is made
 *  (`../post/finish/toneFrame.ts`), so it is compiled before the first image: none after it reads a
 *  table no bake wrote. Compiled, it is only read. */
export const askToneBake = (device: GPUDevice, gate: LandingGate) =>
  void programSwapped(device, bakePrograms(device).stage, gate)

/** What a table needs beside its texture: the baking's program, its uniform, the reading's
 *  uniform and the sampler that interpolates the cube. */
function tableParts(device: GPUDevice) {
  return {
    programs: bakePrograms(device),
    params: uniformBlock(device, 'Trillion3D tone table bake', BAKE_BYTES),
    reading: uniformBlock(device, 'Trillion3D tone table read', TONE_READ_WORDS * 4),
    sampler: postSamplers(device).clamped,
  }
}
type TableParts = ReturnType<typeof tableParts>

/** The cube of `size` texels a side and the group the baking writes it through. */
function makeTable(
  device: GPUDevice,
  { programs, params }: TableParts,
  size: number,
  format: ToneTableFormat,
) {
  const texture = device.createTexture({
    label: TONE_TABLE_PASS,
    size: { width: size, height: size, depthOrArrayLayers: size },
    dimension: '3d',
    format,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  const view = texture.createView({ dimension: '3d' })
  const group = device.createBindGroup({
    layout: programs.layout,
    entries: sequentialEntries([{ buffer: params.buffer, size: BAKE_BYTES }, view]),
  })
  return { texture, view, group, size }
}

/** Writes the baking's uniform and the reading's for `values` and the display curve's rank `rank`,
 *  and bakes `table` in one compute pass over the cube. */
function bakeInto(
  encoder: GPUCommandEncoder,
  { params, reading }: TableParts,
  { group, size }: Table,
  values: ColorGradingValues,
  rank: number,
  pipeline: GPUComputePipeline,
) {
  writeBake(params.words.f, values, rank)
  params.send()
  const shaper = values.colourTableShaper === 'pq' ? 1 : 0
  // The scale the baking divided by (`device.w`): the reader multiplies it back.
  reading.words.f.set([
    (size - 1) / size,
    0.5 / size,
    shaper,
    params.words.f[BAKE_LAYOUT.at.device + 3],
  ])
  reading.send()
  const pass = encoder.beginComputePass(PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  const groups = ceilDiv(size, BAKE_GROUP)
  pass.dispatchWorkgroups(groups, groups, groups)
  pass.end()
}

type Table = ReturnType<typeof makeTable>
type TableKeeper = ReturnType<typeof tableKeeper>
type BakedState = ReturnType<typeof bakedState>

/**
 * The table a view keeps, at the size asked: kept while the size holds, else made again, the one it
 * replaces retired (an image's commands may still name it). The cube is admitted by the device's
 * budget (`ledgerAdmitted`, its bytes known before): where the room holds fewer texels it is the
 * largest side the room holds, and `why` says so — the setting has no limit but the memory. Not even
 * the least cube is optional: a lit image reads a table, so that one is made as any resource that
 * cannot be left out.
 */
function tableKeeper(device: GPUDevice, own: () => TableParts) {
  const format = toneTableFormat(device.features)
  let table: Table | undefined, why: string | undefined
  /** The table made at `size` in place of the one held: a function of its own, the closures over
   *  the side made only by the ask that makes a table, where the ask that found it made their scope
   *  at each image. */
  function remade(size: number) {
    const held = table && {
      bytes: cubeBytes(format, table.size),
      dispose: () => retire(device, table!.texture),
    }
    const side = Math.min(size, sideHolding(format, ledgerRoom(device) + (held?.bytes ?? 0)))
    const admitted = ledgerAdmitted(device, {
      held,
      asked: cubeBytes(format, side),
      what: 'the tone table',
      make: () => makeTable(device, own(), side, format),
    })
    why =
      admitted.why ??
      (side < size
        ? `the memory budget leaves room for ${side} texels a side of the tone table, not ${size}`
        : undefined)
    return (table = admitted.value ?? makeTable(device, own(), LEAST_SIZE, format))
  }
  return joined({
    format,
    get table() {
      return table
    },
    get why() {
      return why
    },
    of(size: number) {
      return table?.size === size ? table : remade(size)
    },
  })
}

/** What a table was baked from: the settings and the rank of the scene's display curve, none before
 *  a bake (`rank` -1). */
function bakedFrom() {
  const values = {} as ColorGradingValues
  let rank = -1
  return joined({
    values,
    get rank() {
      return rank
    },
    /** Whether the table differs from what `asked` and the rank `askedRank` ask: none baked, a
     *  setting moved, or the curve changed. */
    moving: (asked: ColorGradingValues, askedRank: number) =>
      rank < 0 || askedRank !== rank || readingDiffers(COLOR_GRADING_RULES, values, asked),
    take(from: ColorGradingValues, fromRank: number) {
      Object.assign(values, from)
      rank = fromRank
    },
  })
}

/**
 * What the table holds, as the images read it: what the last bake submitted baked (`baked`), and
 * whether the table is still that (`intact`). A bake encoded sends its uniforms to the queue, which
 * lands them whether its pass runs or not, and may make the texture again at another size: from then
 * the table is what it baked for the passes encoded after it in its encoder (`staged`, while that
 * encoder is open), what it baked once that encoder is submitted (`commitOnSubmit`), and nothing known
 * once it is dropped (`dropped`) — the next image bakes again, whatever it asks, and an image composed
 * again first has the last bake submitted baked back (`restore`). One bake is open at a time: the
 * images of a session are encoded and settled one after the other.
 */
function bakedState() {
  const baked = bakedFrom(),
    staged = bakedFrom()
  let intact = true,
    open: GPUCommandEncoder | undefined
  const commit = () => {
    baked.take(staged.values, staged.rank)
    intact = true
    open = undefined
  }
  const pending = () => !!open && !isSettledEncoder(open)
  return joined({
    baked,
    /** Whether the table, as the next pass encoded reads it, differs from what `values` and the rank
     *  `rank` ask. */
    moving: (values: ColorGradingValues, rank: number) =>
      pending() ? staged.moving(values, rank) : !intact || baked.moving(values, rank),
    /** Whether a bake was dropped since the last one submitted: the table holds nothing known. */
    get dropped() {
      return !intact && !pending()
    },
    /** Whether a bake was encoded at least once. */
    get any() {
      return !intact || baked.rank >= 0
    },
    /** A bake is about to be encoded: nothing is known of the table from now till it is submitted. */
    begin: () => void (intact = false),
    /** The table was baked for `values` and the rank `rank` into `encoder`. */
    encoded(encoder: GPUCommandEncoder, values: ColorGradingValues, rank: number) {
      staged.take(values, rank)
      open = encoder
      commitOnSubmit(encoder, commit)
    },
  })
}

/** The bakes of a table kept by `keeper`, each recorded in `state` (`bakedState`). */
function tableBakes(
  device: GPUDevice,
  own: () => TableParts,
  keeper: TableKeeper,
  state: BakedState,
) {
  const bake = (
    encoder: GPUCommandEncoder,
    values: ColorGradingValues,
    rank: number,
    pipeline: GPUComputePipeline,
  ) => {
    state.begin()
    const made = keeper.of(sideOf(device, values))
    bakeInto(encoder, own(), made, { ...values, lutSize: made.size }, rank, pipeline)
    state.encoded(encoder, values, rank)
  }
  return {
    /** Bakes the table again into `encoder` when `moving` says it differs: its size taken from
     *  `values`, the baking's uniform and the reading's written, the cube covered by one pass. */
    encode(encoder: GPUCommandEncoder, values: ColorGradingValues, rank: number) {
      if (!state.moving(values, rank)) return false
      // Not compiled yet: nothing is taken as baked, the next frame bakes.
      const pipeline = own().programs.stage.get()
      if (!pipeline) return false
      bake(encoder, values, rank, pipeline)
      return true
    },
    /** Where a bake was dropped with its frame since the last one submitted, bakes again what that
     *  one baked, at its size, in a command buffer of its own submitted now: an image composed again
     *  (`../frame/io/displayRead.ts`) reads the table as the image last submitted read it — the
     *  texture, its words and the reader's uniform. Nothing otherwise. */
    restore() {
      const { baked } = state
      if (!state.dropped || baked.rank < 0) return
      const pipeline = own().programs.stage.get()
      if (!pipeline) return
      const encoder = device.createCommandEncoder({ label: TONE_TABLE_PASS })
      bake(encoder, baked.values, baked.rank, pipeline)
      if (submitCommands(device, encoder)) commitSubmitted(encoder)
    },
  }
}

/**
 * A view's TONE TABLE (`toneBakeWgsl.ts`): a cube of `lutSize` texels a side, ten bits a channel
 * (`toneTableFormat`), in which the colour the display shows is baked for every light the table's shaper addresses —
 * the scene's display curve, the white balance, the colour grade, the correction and the display's
 * transfer in one read, which every pixel of the composition makes (`toneLutRead.ts`) in place of
 * the whole chain. It is baked again — one compute pass over the cube — only when a setting
 * (`ColorGradingValues`) or the rank of the scene's display curve differs from the last bake
 * submitted, or a bake was dropped with its frame since (`bakedState`), and its texture is made
 * again when the size differs (`tableKeeper`). Everything but the object is made
 * at the first ask (`view`, `sampler`, `reading`, `encode`): a frame that shows no lit colour holds
 * none. `reading` is the uniform the reader takes the cube's size, shaper and scale from, written
 * when the table is baked.
 */
export function createToneLut(device: GPUDevice) {
  let parts: TableParts | undefined
  const state = bakedState()
  const own = () => (parts ??= tableParts(device))
  const keeper = tableKeeper(device, own)
  const bakes = tableBakes(device, own, keeper, state)
  return joined({
    /** What the frame's metrics last published of the table (`toneTableMetrics`): made anew only
     *  where a value moved, never rewritten, so a result a caller holds stays its own. */
    metrics: undefined as { side: number; bytes: number; why: string | null } | undefined,
    /** The table's texture view, made at the size last baked or the default. */
    view: () => keeper.of(keeper.table?.size ?? DEFAULT_SIZE).view,
    /** The bytes the table's texture holds: 0 before it is made. A view's reserve counts them. */
    get bytes() {
      return keeper.table ? cubeBytes(keeper.format, keeper.table.size) : 0
    },
    /** The texels a side the cube has: 0 before it is made; fewer than the setting asks where the
     *  budget's room held fewer (`why`). */
    get side() {
      return keeper.table?.size ?? 0
    },
    /** Why the cube is smaller than the setting asks: the budget's reason. */
    get why() {
      return keeper.why
    },
    /** The baking's words as last written, which the translucent layers' uniforms copy. */
    get words() {
      return parts?.params.words.f
    },
    /** The sampler that interpolates the table. */
    get sampler() {
      return own().sampler
    },
    /** The uniform the reader takes the cube's size, shaper and scale from. */
    get reading() {
      return own().reading.buffer
    },
    /** `moving`: a view that rests is drawn again while the table is not what its settings ask. */
    moving: state.moving,
    /** Whether a bake was encoded at least once: before that nothing waits on the table. */
    get baked() {
      return state.any
    },
    /** Bakes the table into an encoder where `moving` says it differs (`tableBakes`). */
    encode: bakes.encode,
    /** Bakes back what the last bake submitted baked where one was dropped since (`tableBakes`). */
    restore: bakes.restore,
    dispose() {
      for (const held of [keeper.table?.texture, parts?.params.buffer, parts?.reading.buffer])
        held?.destroy()
    },
  })
}

/** What the frame's metrics publish of the tone table: its side, its bytes and, where the budget kept it from the size the
 *  setting asks, why — the record the table last published (`metrics`) while none moved, so a read at rest makes none; a new
 *  one where one did, the one a caller holds never rewritten. Nothing before the cube is made. */
export function toneTableMetrics(lut: ToneLut | undefined) {
  if (!lut?.side) return undefined
  const { side, bytes } = lut,
    why = lut.why ?? null
  const last = lut.metrics
  if (last?.side === side && last.bytes === bytes && last.why === why) return last
  return (lut.metrics = { side, bytes, why })
}

/** A view's tone table (`createToneLut`). */
export type ToneLut = ReturnType<typeof createToneLut>
