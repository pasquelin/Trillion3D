import { createCheckedShaderModule } from '../../gpu/core/shaderModule.ts'
import { finishLayout } from '../../post/finish/finishLayout.ts'
import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { composeConstants, type ComposeInput } from './shaders.ts'
import { fullscreenDescriptor, makeFullscreenPipeline, preparedPipeline } from './fullscreen.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import { computeBufferEntry, computeTextureEntry } from '../../gpu/core/computeBindings.ts'
import { toneReadEntries } from '../toneLutRead.ts'
import { canvasFormat } from '../../gpu/core/canvasFormat.ts'

const INPUTS = ['asIs', 'flagless'] as const satisfies readonly ComposeInput[]
/** A program's composition texts, one per input — reading a debug view's as-is pixels or none:
 *  plain, and — a lit program's — finishing the image (`../../post/finish/finishWgsl.ts`). */
export type CompositionSources = {
  plain: Record<ComposeInput, string>
  finish?: Record<ComposeInput, string>
  /** Whether the compositions read the tone table (`../toneLut.ts`): the lit program's. */
  lut?: boolean
}

/** Each input's layout: the image and the view, then the surface flags and base colour a debug
 *  view's as-is pixels are read from (`AS_IS_PIXEL`) — none for a flagless frame —, then the tone
 *  table, its sampler and its reading uniform where `lut` says the composition reads them. */
function compositionLayouts(
  device: GPUDevice,
  lut: boolean,
): Record<ComposeInput, GPUBindGroupLayout> {
  const fragment = GPUShaderStage.FRAGMENT
  const layout = (asIs: boolean) =>
    device.createBindGroupLayout({
      entries: [
        computeTextureEntry(0, 'unfilterable-float', '2d', fragment),
        computeBufferEntry(1, 'uniform', fragment),
        ...(asIs
          ? [
              computeTextureEntry(2, 'uint', '2d', fragment),
              computeTextureEntry(3, 'unfilterable-float', '2d', fragment),
            ]
          : []),
        ...(lut ? toneReadEntries(asIs ? 4 : 2, fragment) : []),
      ],
    })
  return { asIs: layout(true), flagless: layout(false) }
}

/** The pipelines a frame binds: into the capture target (`draw`), into it and the canvas at once
 *  (`present`), or into the canvas alone (`canvas`), for a frame whose display colour nothing reads. */
type ComposeEntry = 'draw' | 'present' | 'canvas'
/** The entries in the order of their keys (`droppingKey`). */
const ENTRIES: readonly ComposeEntry[] = ['draw', 'present', 'canvas']
const DISPLAY_TARGET = { format: DISPLAY_FORMAT },
  // The canvas's format read as a pipeline is made, never as the module loads.
  CANVAS_TARGET = {
    get format() {
      return canvasFormat()
    },
  }
/** Each entry's entry point and colour targets. */
const ENTRY_POINTS: Record<ComposeEntry, [string, GPUColorTargetState[]]> = {
  draw: ['compose', [DISPLAY_TARGET]],
  present: ['composePresent', [DISPLAY_TARGET, CANVAS_TARGET]],
  canvas: ['compose', [CANVAS_TARGET]],
}

/** One input's composition keeping every test (`composeOverrides`, `shaders.ts`): its module and
 *  groups, and the pipelines of `draw` and `present`; the canvas alone's are prepared at the first
 *  frame that asks (`createCompositions`). */
async function composeInput(
  device: GPUDevice,
  sources: CompositionSources,
  layouts: ReturnType<typeof compositionLayouts>,
  label: string,
  input: ComposeInput,
  finish: boolean,
) {
  const name = `${label}_COMPOSE_${finish ? 'FINISH_' : ''}${input.toUpperCase()}`
  const code = (finish ? sources.finish! : sources.plain)[input]
  const module = await createCheckedShaderModule(device, code, name)
  const groups = finish ? [layouts[input], finishLayout(device)] : layouts[input]
  const make = (entry: ComposeEntry) =>
    makeFullscreenPipeline(device, module, groups, ...ENTRY_POINTS[entry])
  const [draw, present] = await Promise.all([make('draw'), make('present')])
  return { module, groups, draw, present }
}

const UPSCALES_BIT = 1,
  FRINGES_BIT = 2,
  AS_IS_BIT = 4,
  FINISH_BIT = 8,
  SHARPENS_BIT = 16,
  ENTRY_SHIFT = 5

/** What names a pipeline that drops tests, as a number, so a frame allocates none to find it
 *  (`droppingOf` reads it back): the entry, the program (finishing or not), the input, and the
 *  answers the frame gives the tests it may drop — whether its source is drawn below the display's
 *  size (`upscales`), whether its finishing draws the colour fringe (`fringes`, always kept in a
 *  plain program, which has none), whether it sharpens (`sharpens`, always kept in an unlit
 *  program, which has none). */
const droppingKey = (
  entry: ComposeEntry,
  finish: boolean,
  input: ComposeInput,
  upscales: boolean,
  fringes: boolean,
  sharpens: boolean,
) =>
  (ENTRIES.indexOf(entry) << ENTRY_SHIFT) |
  (finish ? FINISH_BIT : 0) |
  (input === 'asIs' ? AS_IS_BIT : 0) |
  (upscales ? UPSCALES_BIT : 0) |
  (fringes ? FRINGES_BIT : 0) |
  (sharpens ? SHARPENS_BIT : 0)
function droppingOf(key: number) {
  const input: ComposeInput = key & AS_IS_BIT ? 'asIs' : 'flagless'
  return {
    entry: ENTRIES[key >> ENTRY_SHIFT],
    finish: (key & FINISH_BIT) !== 0,
    input,
    upscales: (key & UPSCALES_BIT) !== 0,
    fringes: (key & FRINGES_BIT) !== 0,
    sharpens: (key & SHARPENS_BIT) !== 0,
  }
}

/** The pipelines of one input keeping every test (`composeInput`). */
type InputPipelines = Awaited<ReturnType<typeof composeInput>>

/**
 * The pipelines prepared off the frame at the first frame that could bind them, by `droppingKey`, on
 * the module of those that keep every test — `of(finish)`'s — with the constants of the tests they
 * keep (`composeConstants`): those that drop the tests a frame answers false — it composes with
 * those that keep them meanwhile, the same image to the bit —, and the canvas alone's, whatever
 * they keep. Each is named after its module, its entry and the tests it drops. `lit`: the
 * program's compositions sharpen (`SHARPEN_WGSL`), and so declare the sharpening's test.
 */
function droppingPipelines(
  device: GPUDevice,
  of: (finish: boolean) => Record<ComposeInput, InputPipelines>,
  lit: boolean,
) {
  const dropping = preparedPipelines((key: number) => {
    const { entry, finish, input, upscales, fringes, sharpens } = droppingOf(key)
    const { module, groups } = of(finish)[input]
    const [entryPoint, targets] = ENTRY_POINTS[entry]
    const name = `${module.label} ${entry}${upscales ? '' : ' at size'}${fringes ? '' : ' fringeless'}${sharpens ? '' : ' unsharpened'}`
    const constants = composeConstants(finish, upscales, fringes, lit, sharpens)
    return preparedPipeline(
      device,
      fullscreenDescriptor(device, module, groups, entryPoint, targets, name, constants),
    )
  })
  /** The pipeline of `entry` that keeps the source's test where `upscales`, the fringe's where
   *  `fringes` and the sharpening's where `sharpens`, once compiled; its compile started at the
   *  call where `start`. */
  return (
    entry: ComposeEntry,
    finish: boolean,
    input: ComposeInput,
    upscales: boolean,
    fringes: boolean,
    sharpens: boolean,
    start: boolean,
  ) => {
    const made = dropping.of(droppingKey(entry, finish, input, upscales, fringes, sharpens))
    return (start ? made.start() : made).ready ? made.get() : undefined
  }
}

/**
 * What a frame binds, chosen among the pipelines of an input keeping every test (`of`) and those
 * that drop some (`dropped`). A frame asking for the finishing before its pipelines are compiled
 * (`finishes`) is composed plain: no frame binds a pipeline that is not compiled, nor stops on one.
 */
function choosing(
  finishes: (asked: boolean) => boolean,
  of: (finish: boolean) => Record<ComposeInput, InputPipelines>,
  dropped: ReturnType<typeof droppingPipelines>,
  lit: boolean,
) {
  return {
    /**
     * The pipeline `entry` of `input` for a frame whose source is drawn below the display's size
     * (`upscales`), whose finishing draws the colour fringe (`fringes`) and whose lit chain sharpens
     * (`sharpens`), as its uniforms say: the one that drops the tests the frame answers false once
     * it is compiled — a frame starts its compile unless `start` is false —, else the one that keeps
     * them all. A plain program has no fringe, an unlit one no sharpening: its test is kept, as it
     * does not exist.
     */
    pipeline(
      input: ComposeInput,
      asked: boolean,
      entry: Exclude<ComposeEntry, 'canvas'>,
      upscales = true,
      fringes = true,
      sharpens = true,
      start = true,
    ): GPURenderPipeline {
      const finish = finishes(asked),
        pipelines = of(finish)[input],
        kept = fringes || !finish,
        sharpened = sharpens || !lit
      if (upscales && kept && sharpened) return pipelines[entry]
      return dropped(entry, finish, input, upscales, kept, sharpened, start) ?? pipelines[entry]
    },
    /** The canvas alone's pipeline of `input`, as `pipeline` answers, its compile started: none
     *  until it has landed. */
    canvas(input: ComposeInput, asked: boolean, upscales = true, fringes = true, sharpens = true) {
      const finish = finishes(asked)
      return dropped('canvas', finish, input, upscales, fringes || !finish, sharpens || !lit, true)
    },
  }
}

/**
 * A program's composition pipelines, one per input (the flagless ones for a frame that holds no
 * as-is pixel): the plain ones, compiled with it, and those that finish the image — its local
 * exposure, the bloom's glow, its vignette —, compiled off the frame at the first that asks for
 * them (`composesFinish`) — a view that finishes nothing never pays for them.
 */
export async function createCompositions(
  device: GPUDevice,
  sources: CompositionSources,
  label: string,
) {
  // The lit program's compositions read the tone table and sharpen (`compositionsOf`, `shaders.ts`).
  const lit = !!sources.lut
  const layouts = compositionLayouts(device, lit)
  const compile = (input: ComposeInput, finish = false) =>
    composeInput(device, sources, layouts, label, input, finish)
  type Pipelines = Awaited<ReturnType<typeof compile>>
  /** Every input's pipelines at once, so a frame switching inputs compiles nothing. */
  const compileAll = async (finish = false) => {
    const [asIs, flagless] = await Promise.all(INPUTS.map((input) => compile(input, finish)))
    return { asIs, flagless }
  }
  const plain = await compileAll()
  let finished: Record<ComposeInput, Pipelines> | undefined, finishing: Promise<void> | undefined
  /** Whether a composition asked to finish the image (`asked`) does: once the pipelines that
   *  finish it are compiled (`composesFinish`); before, it composes plain. A pure read. */
  const finishes = (asked: boolean) => asked && finished !== undefined
  /** The pipelines keeping every test: those that finish the image where `finish` — `finishes`
   *  said they are compiled —, else the plain ones. */
  const of = (finish: boolean) => (finish && finished) || plain
  const dropped = droppingPipelines(device, of, lit)
  /** The compile of the pipelines that finish the image, started at the first call; `sink` hears
   *  why they cannot be, as a failure of the phase `finish-composition-unavailable`. None for a
   *  program with none of them, nor once they are compiled. */
  const finishCompile = (sink: (phase: string, error: unknown) => void) => {
    if (!sources.finish || finished) return undefined
    return (finishing ??= compileAll(true).then(
      (pipelines) => void (finished = pipelines),
      (error) => sink('finish-composition-unavailable', error),
    ))
  }
  return {
    /** Each input's layout: the group a frame composes with is made on it. */
    layouts,
    finishCompile,
    /** True once the pipelines that finish the image are compiled: the first call compiles them
     *  (`finishCompile`); a program with none of them never composes. Until then the image is
     *  drawn without the finishing. */
    composesFinish(sink: (phase: string, error: unknown) => void) {
      finishCompile(sink)
      return !!finished
    },
    finishes,
    ...choosing(finishes, of, dropped, lit),
  }
}
