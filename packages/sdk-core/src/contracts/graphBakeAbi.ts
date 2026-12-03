/**
 * A material graph as a job names it (`materials[name].graph`, `GraphMaterial`) and as the compiler
 * reads it (`GraphBakeWire`): the job's host translates the one into the other
 * (`sdk-browser/src/materials/graph/bake`) before it writes the job's options, and the compiler
 * checks the translation (`compiler/args/graphs.rs`). Printed into the compiler's Rust with the
 * rest of the ABI (`compilerAbi.ts`).
 */
import type { GraphData } from '../world/material/graph/graph.ts'
import type { MaterialGraph } from '../world/material/graph/api.ts'

/** The image a texture node of a graph reads: its file by its path from the source's folder (a
 *  world's, its folder); and, where named, how it is read over the node's own texture's settings —
 *  a saved graph holds no texture: a new one's —, as `Texture` names them: whether its colours are
 *  sRGB or data (`colorSpace`), how it wraps along each axis (`wrapS`, `wrapT`), whether its rows
 *  are read from the last (`flipY`, the engine's default), and its placement (`repeat`, `offset`,
 *  `rotation`, `repeatFirst`). */
export type GraphTextureFile = {
  /** The image file, by its path from the source's folder. */
  image: string
  /** `srgb` for colours or `linear` for data; the node's own setting when not named. */
  colorSpace?: 'srgb' | 'linear'
  /** How the image wraps past its edge along u; the node's own setting when not named. */
  wrapS?: GraphWrap
  /** How the image wraps past its edge along v; the node's own setting when not named. */
  wrapT?: GraphWrap
  /** Whether the rows are read from the last; the engine's default when not named. */
  flipY?: boolean
  /** The number of times the image repeats along u and v of the placement. */
  repeat?: readonly [number, number]
  /** The offset of the placement along u and v. */
  offset?: readonly [number, number]
  /** The turn of the placement. */
  rotation?: number
  /** Whether the repeat is applied before the turn, as glTF orders them. */
  repeatFirst?: boolean
}

/** A material drawn by a graph, as a job names it: the graph — made with `MaterialGraph`, or its
 *  saved form —, the image each of its texture nodes reads, by the node's rank, and the material's
 *  own clip value (`Material.opacityMaskClipValue`) where it names one: its HLOD cuts a mask where
 *  the runtime does (`maskClipValue`). */
export type GraphMaterial = {
  /** The graph, made with `MaterialGraph` or its saved form. */
  graph: MaterialGraph | GraphData
  /** The image each texture node of the graph reads, by the node's rank. */
  textures?: Readonly<Record<number, GraphTextureFile>>
  /** The clip value of the material's opacity mask, where it names one. */
  opacityMaskClipValue?: number
}

/** The fields of a graph's translation (`GraphBakeWire`), of each of its compiles
 *  (`GraphVariantWire`) and of each texture it reads (`GraphTextureWire`). */
export const GRAPH_BAKE_KEYS = ['masked', 'clip', 'drawn', 'blended', 'refused'] as const
export const GRAPH_VARIANT_KEYS = ['code', 'entry', 'values', 'textures', 'mesh', 'frozen'] as const
export const GRAPH_TEXTURE_KEYS = ['image', 'srgb', 'wrapS', 'wrapT', 'flipY', 'transform'] as const
/** The clip value a masked surface's mask is cut at where its material names none and its glTF
 *  no cutoff above zero (`maskProgram.ts`'s `maskClipValue`): the runtime's rasters and the HLOD
 *  bake cut a graph's mask alike. */
export const DEFAULT_OPACITY_MASK_CLIP = 0.3333
/** How a graph's texture wraps a coordinate past its edge, along one axis (`WrapMode`). */
export const GRAPH_WRAPS = ['repeat', 'clamp', 'mirror'] as const
/** How a graph's texture wraps a coordinate past its edge, along one axis: `'repeat'`, `'clamp'`
 *  or `'mirror'` (`GRAPH_WRAPS`). */
export type GraphWrap = (typeof GRAPH_WRAPS)[number]
/** A texture a graph's bake reads, in the order of its slots: its image file, by its path from the
 *  source's folder, whether its colours are decoded from sRGB, its wraps, whether its rows are read
 *  from the last, and its UV transform — the affine 2 × 3 part of `Texture.transform`, by columns,
 *  the linear part's two then the offset —, which the runtime reads it through. */
export type GraphTextureWire = {
  /** The image file, by its path from the source's folder. */
  image: string
  /** Whether its colours are decoded from sRGB. */
  srgb: boolean
  /** How it wraps across `u`. */
  wrapS: GraphWrap
  /** How it wraps across `v`. */
  wrapT: GraphWrap
  /** Whether its rows are read from the last. */
  flipY: boolean
  /** The affine 2 × 3 part of `Texture.transform`, by columns: the linear part's two, then the
   *  offset. */
  transform: number[]
}
/** A node of a graph its bake reads at a fixed value — the time, the camera, the pixel normal —,
 *  by its rank in the graph and its kind. */
export type FrozenNodeWire = {
  /** The rank of the node in the graph as it was written: for a node inside a function the graph
   *  calls, the rank of that call. */
  node: number
  /** What the bake reads at a fixed value there, in words the compiler's warning names it by:
   *  `'time'`, `'camera position'`, `'camera vector'`, `'object position'` or `'pixel normal'`. */
  kind: string
}
/** One compile of a graph for the bake: `code`, its WGSL — its values, its outputs and `entry`, the
 *  function the bake calls at a point of a surface wearing it —; `values`, the words of its
 *  values; `textures`, what each of its texture slots reads; `mesh`, whether its look needs the
 *  mesh it is worn by — it reads a place, a normal, a vertex colour or a texture set past the
 *  first —, which a merged atlas then bakes it on; `frozen`, the nodes it reads at a fixed value. */
export type GraphVariantWire = {
  /** The WGSL of the compile: its values, its outputs and `entry`. */
  code: string
  /** The name of the function the bake calls at a point of a surface wearing the graph. */
  entry: string
  /** The words of the graph's values. */
  values: number[]
  /** What each of the graph's texture slots reads, in the order of the slots. */
  textures: GraphTextureWire[]
  /** Whether the graph's look needs the mesh it is worn by, which a merged atlas then bakes it on. */
  mesh: boolean
  /** The nodes the bake reads at a fixed value. */
  frozen: FrozenNodeWire[]
}
/**
 * A material graph as the compiler bakes it, translated by the host from the runtime's own
 * compiles of the graph (`sdk-browser/src/materials/graph/bake`): whether it wires a mask
 * (`masked`), which cuts a surface the opaque passes draw, at `clip` where its material names a
 * clip value (`opacityMaskClipValue`); `drawn`, its compile for those passes, masked or opaque,
 * and `blended`, for a surface that blends, which reads its opacity. A graph the runtime refuses
 * is `refused` alone, its node named where the refusal names one: the material then bakes as its
 * own glTF material, told.
 */
export type GraphBakeWire =
  | { masked: boolean; clip?: number; drawn: GraphVariantWire; blended: GraphVariantWire }
  | { refused: { node?: number; message: string } }
