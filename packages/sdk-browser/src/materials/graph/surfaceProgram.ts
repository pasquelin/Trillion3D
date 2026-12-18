import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { GraphBlend } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import type { Blending } from '../../../../sdk-core/src/world/constants/index.ts'
import { TILE_REQUEST_WGSL } from '../virtual/requestWgsl.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import type { CompileOptions, CompiledGraph } from './compile.ts'
import { compileHeld } from './graphCompiler.ts'
import { clampClosureLimit } from '../closures/closureLimit.ts'
import { compileKept, COMPILES_KEPT, isRefusal, readingKey, type GraphRefusal } from './kept.ts'
import { askedLast } from '../../../../math/src/sequence/askedLast.ts'

/**
 * A SURFACE'S GRAPH COMPILED for the pass that shades it: the opaque resolve (`resolve`; its mask is
 * the raster's, which reads no graph) or the transparent pass (`blend`, which reads the opacity it
 * blends by). Neither finds a texture read's footprint by a derivative the graph's own coordinate
 * has — a compute pass has none, a fragment program takes its derivative where its quad is uniform —:
 * the coordinate is evaluated again at the pixels beside (`derivatives: 'neighbours'`), their
 * contexts filled by the pass (the pixel's weights, or the screen derivatives of its context), and the
 * tiles the textures take are asked of the feedback. Each program is known by an `id`, one for each
 * distinct program of its kind, which the surface's values carry (`../table/graphRecord.ts`) for the
 * transparent pass's one module to choose its functions by.
 */
export type ProgramKind = 'resolve' | 'blend'

export interface SurfaceProgram {
  readonly kind: ProgramKind
  readonly compiled: CompiledGraph
  readonly graph: MaterialGraph
  /** Tells the program from another of its kind, from 1, never taken by another (`idOf`). */
  readonly id: number
}

/** What a surface says of how its graph is compiled: its blend, whether it transmits, whether it is
 *  lit and whether its emission may be negative. */
export interface GraphSurface {
  readonly graph?: MaterialGraph
  readonly transparent?: boolean
  /** How it composes over what is behind it: a holding out or premultiplied one reads its graph as
   *  its mode says (`GraphBlend`); unsaid, as a normal one. */
  readonly blending?: Blending
  readonly transmission?: number
  readonly water?: boolean
  readonly lit?: boolean
  readonly allowNegativeEmissive?: boolean
  /** Whether its graph's `shadingModel` output decides its pixels' model (the material says `fromMaterialExpression` or names none); unsaid, it does. */
  readonly modelFromGraph?: boolean
}

/** The program a surface is read as wearing in place of its graph's (`programOf`) — none for none:
 *  the one its rows wore, kept where the device refused the program its graph now compiles to
 *  (`../table/materialTable.ts`, `acceptHold`). */
export type WornProgram = { readonly program: SurfaceProgram | undefined }

type Entry = SurfaceProgram | GraphRefusal
/** The ids of the programs of each kind asked last, by the whole text they compile to
 *  (`CompiledGraph.key`: no collision of a hash can make two of one), `IDS_KEPT` at most: a text asked
 *  longest ago takes an id of its own again at its next ask, never one another program took — ids
 *  only grow —, where the page kept every text it ever compiled. */
const ids = { resolve: new Map<string, number>(), blend: new Map<string, number>() }
const nextIds = { resolve: 1, blend: 1 }
/** The texts each kind keeps the id of: as many as the programs compiled are kept
 *  (`COMPILES_KEPT`), whose texts these share; past them, a shape edited away long ago, given back,
 *  makes the modules that choose by id again.
 *  @internal */
export const IDS_KEPT = COMPILES_KEPT

/** Whether `entry` is a program, not a refusal. */
export const isProgram = (entry: Entry | undefined): entry is SurfaceProgram =>
  !!entry && !isRefusal(entry)

/** Whether `a` and `b` are one program — the same entry, or two of one text (`CompiledGraph.key`),
 *  what a class is known by (`surfaceClasses.ts`) —, or both none: a graph built again to the same
 *  text, an edit undone or a node wired to nothing, is the program it was. */
export const sameProgram = (a: SurfaceProgram | undefined, b: SurfaceProgram | undefined) =>
  a === b || a?.compiled.key === b?.compiled.key

/** Which pass shades `surface`: the transparent pass for a blended surface or one that transmits
 *  (`blendedSurface`, `../table/materialSummary.ts`), the opaque resolve otherwise. */
const kindOf = (
  surface: Pick<GraphSurface, 'transparent' | 'transmission' | 'water'>,
): ProgramKind =>
  surface.transparent || (surface.transmission ?? 0) > 0 || surface.water ? 'blend' : 'resolve'

/** The blend a surface's graph is read under: the opacity only where it blends (`alphaModeOf`) —
 *  its colour alone premultiplied where it composes so (`alphaComposite`), its opacity alone where
 *  it holds out (`alphaHoldout`) —, the mask only where the opaque resolve's surface wires one — it
 *  is then a masked surface, cut by the rasters (`maskProgram.ts`). */
const blendOf = (surface: GraphSurface, kind: ProgramKind): GraphBlend => {
  if (kind === 'blend' && surface.transparent)
    return surface.blending === 'alphaComposite' || surface.blending === 'alphaHoldout'
      ? surface.blending
      : 'blend'
  if (kind === 'blend') return 'opaque'
  return surface.graph?.outputs.opacityMask ? 'mask' : 'opaque'
}

/** The id of the program `compiled` compiles to of `kind`, taken at the first ask, or again once
 *  its text was asked longest ago of `IDS_KEPT` (`askedLast`). */
const idOf = (kind: ProgramKind, { key }: CompiledGraph) =>
  askedLast(ids[kind], key, ids[kind].get(key) ?? nextIds[kind]++, IDS_KEPT)

/** How a surface's graph is compiled besides the pass: what its surface says (`GraphSurface`). */
type Reading = Required<
  Pick<CompileOptions, 'blend' | 'lit' | 'translucent' | 'negativeEmissive' | 'modelFromGraph'>
>

/** The graph compiled for `kind`, once: in the transparent pass its declarations are named by the
 *  text's own hash, so that the programs of one module are apart. */
function compileFor(
  graph: MaterialGraph,
  kind: ProgramKind,
  reading: Reading,
  closures: number,
): Entry {
  const options: CompileOptions = {
    sample: COLOR_SAMPLE_WGSL,
    derivatives: 'neighbours',
    request: TILE_REQUEST_WGSL,
    ...reading,
    closureLimit: closures,
    named: kind === 'blend',
    // Both carry the vertex colour: the resolve and the offset (`shadeGraphWgsl.ts`,
    // `wpoGraphWgsl.ts`), the transparent pass in its colour lane (`../../blend/vertexWgsl.ts`).
    vertexColor: true,
  }
  const compiled = compileHeld(graph, options)
  // The values are this graph's; the program is the first graph's of the same text.
  return { kind, compiled, graph, id: idOf(kind, compiled) }
}

/**
 * The program a surface's graph compiles to for `kind` — the pass that shades it, `kindOf` by
 * default —, once for each shape of the graph — a value written to a parameter compiles nothing
 * again —; none for a surface with no graph, nor while the material graph's compiler is absent
 * (`compileKept`: the surface is drawn as one with no graph, nothing kept, until it arrived); a
 * refusal, naming the node, for a graph that does not compile. A program is the one every graph of
 * the same text shares. `closures` is the project's closures per pixel a
 * tree of closures is simplified to (`limitOf`, from what the caller receives of its runtime); the setting's default unsaid.
 */
export function programOf(
  surface: GraphSurface,
  kind = kindOf(surface),
  closures = clampClosureLimit(undefined),
): Entry | undefined {
  const { graph } = surface
  if (!graph) return undefined
  const reading: Reading = {
    blend: blendOf(surface, kind),
    lit: surface.lit !== false,
    translucent: kind === 'blend',
    negativeEmissive: surface.allowNegativeEmissive === true,
    modelFromGraph: surface.modelFromGraph !== false,
  }
  // A tree of closures is simplified to the project's closures per pixel: it is another program for another limit.
  const tree = graph.closureRoot === undefined ? '' : `:${closures}`
  const key = `${kind}:${reading.blend}:${readingKey(reading)}${tree}`
  return compileKept(graph, key, () => compileFor(graph, kind, reading, closures))
}

/** The program `surface` is read as wearing: `worn`'s where given (`WornProgram`), else its graph's
 *  (`programOf`) for the closures `closures`. */
export const wornProgramOf = (
  surface: GraphSurface,
  worn: WornProgram | undefined,
  closures: number,
) => (worn ? worn.program : programOf(surface, undefined, closures))
