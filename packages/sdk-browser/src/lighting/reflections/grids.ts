import { storageTexture } from '../../gpu/core/storageTexture.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { madeBytesOf, madeTextureBytes, texelBytesOf } from '../../gpu/core/textureBytes.ts'
import { REFLECTION_SIDE } from './constants.ts'
import { LIT_BOUNCE_VECS } from '../rays/hit/constants.ts'
import { createList, resetList } from '../../gpu/dispatch/list.ts'
import { listBytes } from '../../gpu/dispatch/listBytes.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { layerView } from '../../gpu/core/textureViews.ts'
import { foldWindow, type KeepingWindow } from '../../gpu/core/idleKeep.ts'

/**
 * THE TEXTURES OF A SURFACE'S REFLECTIONS, sized on the targets' whole extent — the render
 * resolution's buffer, a render scale drawing within it, so a scale change reallocates nothing —
 * whole for what every pixel resolves and accumulates, and for what the rays write — a texel a pixel, the
 * grid's extent the one block of one pixel can fill, the level's block (`reflectionBlock`) narrowing what is used of
 * it, so a level change reallocates nothing —; their texels laid out by
 * `texelWgsl.ts`, two words each in `REFLECTION_GRID_FORMAT`.
 *
 * - THE GRID, a texel a block of the level's pixels a side (`ReflectionView.grid`; here `pixels` texels at most), the tracing
 *   buffers: the fresh texels the trace writes (`fresh`, a ray's radiance and hit), and the rays (`rays`), the layers of one array
 *   texture of `REFLECTION_RAY_FORMAT` (`REFLECTION_RAY_LAYERS`) which the ray generation writes (`generateRays`, `../../modules/reflections/trace/trace.ts`)
 *   and every later kernel reads: the depth of the pixel the texel casts from this image, an `f32`'s bits, negative where the texel
 *   casts none (the clear of an unused tracing tile writes -1), which the resolve reads in place of the neighbour's surface, its lowest bit
 *   whether the ray goes whole to the scene's triangles; then the
 *   ray's direction, two halves in a word and the third beside the cone angle in the next — the cone angle the inverse of the ray's pdf,
 *   negative for a pixel of a first-person object —, which the stages trace and the resolve weighs a neighbour's ray on the pixel's own lobe by; then
 *   the furthest the ray goes in metres, an `f32`'s bits, zero for the view's longest ray, negative where it reads the probe cache past it —
 *   once the ray is answered, a word no distance has where the other pixels of the texel's block cast their own rays this image.
 *   THE OWN RAYS of those pixels take the texels of both textures past the grid the level's block uses, a texel a pixel inside the viewport
 *   (`reflectionOwnSlot`, `surfacesWgsl.ts`): their ray in the ray texture, their answer in the fresh one, no byte of their own.
 * - THE HISTORY, a texel a pixel in `REFLECTION_HISTORY_FORMAT`: two that take turns as the one the temporal accumulation reads and the
 *   one it writes (`history`, ping-ponged so no kernel reads what it writes). The resolved pixels the
 *   accumulation reads are the view's, one for both surfaces,
 *   which resolve in turn (`createReflectionTrace`).
 * - THE LISTS (`../../gpu/dispatch/list.ts`), each its head — the indirect arguments of the kernels over it
 *   and the count — then its entries, four: the tracing tiles
 *   (`tracing`, `REFLECTION_SIDE`² texels where a pixel traces) and the others (`clearTracing`), the
 *   resolve tiles (`resolve`, `REFLECTION_SIDE`² pixels where one traces) and the others (`clear`), a
 *   word each; the rays the screen missed (`pending`, `../../modules/reflections/trace/trace.ts`), a ray of
 *   `REFLECTION_PENDING_WORDS` words, the trace's `vec2u`, which the scene stage runs over — then, emptied again, the blocks whose other
 *   pixels cast their own rays (`../../modules/reflections/trace/ownRaysWgsl.ts`) —; and the rays the ray generation sends whole to the scene's
 *   triangles (`triangleRays`), which their program runs over.
 * - THE MARKS OF THE EMPTY TILES (`emptyMarks`, `REFLECTION_EMPTY_FORMAT`), a word a resolve tile in each of three layers: whether the
 *   tile's resolved pixels, and its history of each parity, hold only what a clear wrote there, which the classification reads and sets
 *   (`tiles.ts`) so that the clear writes no empty texel twice.
 */
export const REFLECTION_GRID_FORMAT: GPUTextureFormat = 'rg32uint'
/** A texel's ray, in the layers of one array texture (`REFLECTION_RAY_LAYERS`): the traced pixel's depth, then the direction and the cone
 *  angle, four half floats in two words. One array, not a half-float texture beside a depth: the
 *  stages that read the ray bind it as the one storage texture they read and write, none of the sampled textures a stage holds
 *  being left for it (and a half-float texture reads as storage only where the device grants the tier-1 formats). */
export const REFLECTION_RAY_FORMAT: GPUTextureFormat = 'r32uint'
/** The layers of the ray texture: the depth, the direction's first two halves, its third half with the cone angle, the furthest the ray goes. */
const REFLECTION_RAY_LAYERS = 4
/** A history texel (`historyPack`): its radiance and depth, its luminance's second moment and its
 *  count, four words. */
export const REFLECTION_HISTORY_FORMAT: GPUTextureFormat = 'rgba32uint'

/** The depth the view keeps of its last image (`depthBytes`): the opaque surface's device depth, a texel a pixel, which a screen hit's place in
 *  that image is told from another surface by (`past.ts`). */
export const REFLECTION_DEPTH_FORMAT: GPUTextureFormat = 'r32float'

/** A mark of a tile of pixels a clear left empty (`REFLECTION_EMPTY_TILES_WGSL`, `tiles.ts`): a word a tile, read and set where the
 *  classification lists it. */
export const REFLECTION_EMPTY_FORMAT: GPUTextureFormat = 'r32uint'
/** The layers of the marks: the resolved pixels', then the history's of each parity of its turn about. */
const REFLECTION_EMPTY_LAYERS = 3

/** Bytes of the depth the view keeps at `width × height` (`REFLECTION_DEPTH_FORMAT`). */
export const depthBytes = (width: number, height: number) =>
  width * height * texelBytesOf(REFLECTION_DEPTH_FORMAT)

/** Words of a ray the screen missed (`../../modules/reflections/trace/trace.ts`): its texel and the distance its miss reached. */
const REFLECTION_PENDING_WORDS = 2

/** Bytes of a ray the screen missed, an entry of the list of the rays it left. */
export const REFLECTION_PENDING_BYTES = REFLECTION_PENDING_WORDS * 4

/** The grid's texels along `pixels` pixels, a texel a block of `block` pixels a side: what a view uses of it. */
const gridSide = (pixels: number, block: number) => ceilDiv(pixels, block)

/** The grid's extent over a view of `width × height` pixels: a texel a pixel, whatever the block. */
const gridExtent = (width: number, height: number): [number, number] => [width, height]

/** The tiles of `width × height` texels or pixels, a word each. */
export const tilesOf = (width: number, height: number) =>
  ceilDiv(width, REFLECTION_SIDE) * ceilDiv(height, REFLECTION_SIDE)

/** Bytes of one texel of the grids (`REFLECTION_GRID_FORMAT`). */
export const REFLECTION_GRID_TEXEL_BYTES = texelBytesOf(REFLECTION_GRID_FORMAT)

/** Bytes of the texture a ray is written in, a texel each: the traced pixel's depth, the direction, the cone angle and the furthest the ray goes (`REFLECTION_RAY_LAYERS`
 *  layers of `REFLECTION_RAY_FORMAT`). */
export const REFLECTION_RAY_BYTES = REFLECTION_RAY_LAYERS * texelBytesOf(REFLECTION_RAY_FORMAT)

/** Bytes of one history texel (`REFLECTION_HISTORY_FORMAT`). */
export const REFLECTION_HISTORY_TEXEL_BYTES = texelBytesOf(REFLECTION_HISTORY_FORMAT)

/** Bytes of the view's resolved pixels at `width × height`, one texel each (`createReflectionTrace`). */
export const resolvedBytes = (width: number, height: number) =>
  width * height * REFLECTION_GRID_TEXEL_BYTES

/** Bytes of a surface's textures over targets of `width × height` pixels: the grid's 8 + 3 · 4 = 20
 *  a texel, a pixel's, the history's 2 · 16 = 32 a pixel, the four tile lists, the marks of the tiles a clear left empty, three words a tile, the list of the rays the screen
 *  missed, 8 a texel at most, with `meshes`
 *  the list of the rays the meshes' fields stage traces, 4 a texel at most, and with `triangles` the list of the rays that go whole to the scene's
 *  triangles, 8 (a texel of it without). */
export const gridBytes = (width: number, height: number, meshes = false, triangles = meshes) => {
  const [w, h] = gridExtent(width, height)
  return (
    w * h * (REFLECTION_GRID_TEXEL_BYTES + REFLECTION_RAY_BYTES) +
    2 * width * height * REFLECTION_HISTORY_TEXEL_BYTES +
    2 * listBytes(tilesOf(w, h), 1) +
    2 * listBytes(tilesOf(width, height), 1) +
    tilesOf(width, height) * REFLECTION_EMPTY_LAYERS * texelBytesOf(REFLECTION_EMPTY_FORMAT) +
    listBytes(w * h, REFLECTION_PENDING_WORDS) +
    listBytes(triangles ? w * h : 1, REFLECTION_PENDING_WORDS) +
    (meshes ? listBytes(w * h, 1) : 0)
  )
}

/** The marks of the tiles of `pixels` a clear left empty (`REFLECTION_EMPTY_TILES_WGSL`), none set: one layer of `REFLECTION_EMPTY_FORMAT` for
 *  the resolved pixels, one for each history of the turn about (`resolved`, `history[parity]`, the views the classification binds). */
function createEmptyMarks(device: GPUDevice, label: string, pixels: readonly [number, number]) {
  const texture = device.createTexture({
    label: `${label} empty tiles`,
    size: [
      ceilDiv(pixels[0], REFLECTION_SIDE),
      ceilDiv(pixels[1], REFLECTION_SIDE),
      REFLECTION_EMPTY_LAYERS,
    ],
    format: REFLECTION_EMPTY_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING,
  })
  return {
    texture,
    resolved: layerView(texture, 0),
    history: [layerView(texture, 1), layerView(texture, 2)] as const,
  }
}

/** What the images of a keeping window asked of the hit shading's state: the grid's extent and the vertices of a path. */
interface LitAsk {
  width: number
  height: number
  vertices: number
}
const NO_LIT_ASK: LitAsk = { width: 0, height: 0, vertices: 1 }
const mostLitAsked = (a: LitAsk, b: LitAsk): LitAsk => ({
  width: Math.max(a.width, b.width),
  height: Math.max(a.height, b.height),
  vertices: Math.max(a.vertices, b.vertices),
})

/** The words of a grid texel's record in the hits' buffer (`sceneTraceHardware.ts`): the found bit with the steps of the walk, the distance, the normal (two 16-bit octahedral coordinates) and the object, and, where the hit shading runs (`lit`), the key of the hit's material (`REFLECTION_HIT_MATERIAL_WORD`). Once
 *  the marking of the own rays has read them, each round of the own rays of a block on an outline keeps its triangle in the block's (`reflectionRecordOf`). */
export const reflectionHitWords = (lit: boolean) => (lit ? 5 : 4)

/** The words of a trace in the hit shading's radiance buffer (`litWgsl.ts`): two `vec4u` for its first vertex, and for each vertex after it (`vertices`, the most a path holds: its reflection bounces over its refraction stretches) `LIT_BOUNCE_VECS` more. */
const litRadianceWords = (vertices: number) => 8 + (vertices - 1) * LIT_BOUNCE_VECS * 4

/** The texels of the grid along `pixels` pixels at the blocks of pixels `block` and `frontBlock` of the two surfaces along that axis: the grid's extent of the image (`ReflectionView.grid`), a block of pixels a texel, the finer of the two. */
export const usedAxis = (pixels: number, block: number, frontBlock: number) =>
  gridSide(pixels, Math.min(block, frontBlock))

/** @internal The bytes of the largest buffer the hit shading binds for a grid of `grid` texels and paths of `vertices` vertices: the first pass's radiance (`litRadianceWords` words a trace), which the device must bind whole. */
export const litBindingBytes = (grid: readonly [number, number], vertices = 1) =>
  grid[0] * grid[1] * litRadianceWords(vertices) * 4

/** Whether the hit shading's buffers for a grid of `grid` texels and paths of `vertices` vertices fit one binding of `device`, the hits' records and the radiance both. */
export const litFits = (device: GPUDevice, grid: readonly [number, number], vertices = 1) =>
  Math.max(litBindingBytes(grid, vertices), grid[0] * grid[1] * reflectionHitWords(true) * 4) <=
  Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize)

/** The hit shading's buffers and texture for a grid of `size` texels, the grid the image uses (`ReflectionGrids.lit`): its parameters (the grid's width of the image, written by the stage every image), the list of the traces to
 *  light and its sorted copy, the dispatch arguments, the first pass's radiance and the materials' texture the sort reads. */
function createLitState(
  device: GPUDevice,
  label: string,
  size: readonly number[],
  vertices: number,
) {
  const texels = size[0]! * size[1]!
  const buffer = (name: string, bytes: number, usage: number) =>
    device.createBuffer({
      label: `Trillion3D reflection hit shading ${name} ${label}`,
      size: bytes,
      usage,
    })
  return {
    params: buffer('parameters', 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
    /** The count (padded to the entries' alignment of eight bytes), then a trace a pair of words. */
    list: buffer('list', (2 + 2 * texels) * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
    sorted: buffer('sorted', 2 * texels * 4, GPUBufferUsage.STORAGE),
    /** The sort's dispatch (words 0 to 2) and the passes' (3 to 5). */
    args: buffer('arguments', 24, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT),
    radiance: buffer('radiance', texels * litRadianceWords(vertices) * 4, GPUBufferUsage.STORAGE),
    materials: storageTexture(
      device,
      `Trillion3D reflection hit shading materials ${label}`,
      [size[0]!, size[1]!],
      'r32uint',
    ),
  }
}
/** The buffers and the texture of a hit shading's state. */
const litResources = (state: ReturnType<typeof createLitState>) => [
  state.params,
  state.list,
  state.sorted,
  state.args,
  state.radiance,
  state.materials,
]
const destroyLitState = (state: ReturnType<typeof createLitState>) => {
  for (const resource of litResources(state)) resource.destroy()
}

/** What an image asks of the hit shading's state (`HitKeeping.keepLit`): the grid the image uses and its paths' vertices. */
type LitAskOf = { grid: readonly [number, number]; vertices: number }

/** What a surface's grids keep for the stages through the scene's triangles, each held while a window of images asks for it
 *  (`keepLit`): the buffer the scene stage keeps its hits in (`hits`) and the hit shading's state (`lit`). */
class HitKeeping {
  private readonly device: GPUDevice
  private readonly label: string
  // The triangles the scene stage's rays met, made by the stage that casts through the scene's triangles alone (`sceneTraceHardware.ts`).
  private hitBuffer: { buffer: GPUBuffer; bytes: number } | undefined
  private litState:
    | {
        state: ReturnType<typeof createLitState>
        size: readonly [number, number]
        vertices: number
      }
    | undefined
  // The most the images of the window of keeping asked of the hit shading's state (`keepLit`), and the image the window began at.
  private readonly asked: KeepingWindow<LitAsk> = { most: NO_LIT_ASK, since: 0 }
  // The same for the hits' buffer: the bytes asked since the last `keepLit` (the image's), and the most the window asked.
  private hitsAsked = 0
  private readonly hitsWindow: KeepingWindow<number> = { most: 0, since: 0 }

  constructor(device: GPUDevice, label: string) {
    this.device = device
    this.label = label
  }

  /** The buffer the scene stage through the scene's triangles keeps its hits in, a record of `words` words (`reflectionHitWords`) a texel of the grid `grid` the image uses (`usedAxis`): made at the first call and grown, the one it replaces retired, when a later image needs more. */
  hits(words: number, grid: readonly [number, number]) {
    const bytes = grid[0] * grid[1] * words * 4
    this.hitsAsked = Math.max(this.hitsAsked, bytes)
    if (this.hitBuffer && this.hitBuffer.bytes >= bytes) return this.hitBuffer.buffer
    if (this.hitBuffer) retire(this.device, this.hitBuffer.buffer)
    this.hitBuffer = {
      bytes,
      buffer: this.device.createBuffer({
        label: `Trillion3D reflection hits ${this.label}`,
        size: bytes,
        usage: GPUBufferUsage.STORAGE,
      }),
    }
    return this.hitBuffer.buffer
  }

  /** Tells the grids what image `frame` asks of the hit shading's state (`lit`): the grid `grid` the image uses and its paths' `vertices`, or nothing where it does not run. When a window of `IDLE_KEEP_IMAGES` images has asked less than the state kept holds, the state is retired (made again at the size asked, by the next `lit`); the hits' buffer (`hits`) is kept by the same window, over the bytes the images asked of it. */
  keepLit(frame: number, ask?: LitAskOf) {
    const hitsEnded = foldWindow(this.hitsWindow, frame, this.hitsAsked || undefined, Math.max, 0)
    this.hitsAsked = 0
    if (hitsEnded !== undefined && this.hitBuffer && this.hitBuffer.bytes > hitsEnded) {
      retire(this.device, this.hitBuffer.buffer)
      this.hitBuffer = undefined
    }
    const ended = foldWindow(
      this.asked,
      frame,
      ask && { width: ask.grid[0], height: ask.grid[1], vertices: ask.vertices },
      mostLitAsked,
      NO_LIT_ASK,
    )
    const held = this.litState
    if (
      ended &&
      held &&
      (held.size[0] > ended.width || held.size[1] > ended.height || held.vertices > ended.vertices)
    )
      this.retireLit()
  }

  /** What the hit shading (`hitShading/`) keeps for this surface over the grid `grid` the image uses, made at the first call and made again, the one it replaces retired, when a later image needs more (it is let go when a window of images asks less, `keepLit`): the list of the traces to light and its sorted copy, the dispatch arguments, the first pass's radiance and the materials' texture the sort reads. */
  lit(grid: readonly [number, number], vertices = 1) {
    // What is kept serves the asked (grid, vertices) while it holds them; otherwise it is retired and made for the asked alone, which the image's fit check (`hitShadingFits`) has passed, so what is created is what was checked.
    const held = this.litState
    if (held && held.size[0] >= grid[0] && held.size[1] >= grid[1] && held.vertices >= vertices)
      return held.state
    this.retireLit()
    this.litState = {
      state: createLitState(this.device, this.label, grid, vertices),
      // Copied: the caller may hand a scratch tuple it writes again.
      size: [grid[0], grid[1]],
      vertices,
    }
    return this.litState.state
  }

  private retireLit() {
    if (!this.litState) return
    const old = this.litState.state
    // Each retired with its bytes: the image being encoded may still name it.
    for (const resource of litResources(old)) retire(this.device, resource)
    this.litState = undefined
  }

  /** The bytes its hits' buffer and its hit shading's state hold. */
  get bytes() {
    const lit = this.litState ? madeBytesOf(litResources(this.litState.state)) : 0
    return (this.hitBuffer?.buffer.size ?? 0) + lit
  }

  destroy() {
    this.hitBuffer?.buffer.destroy()
    if (this.litState) destroyLitState(this.litState.state)
  }
}

/** A surface's lists over a grid of `size` texels and targets of `pixels`, each list's head set to no workgroup, one deep, no entry; every image sets it again
 *  (`resetListIn`, `encodeReflectionTrace`). `meshes` for a surface the meshes' fields stage traces, `triangles` for one whose rays are sent whole to the
 *  scene's triangles (`createReflectionGrids`). */
function createGridLists(
  device: GPUDevice,
  size: readonly [number, number],
  pixels: readonly [number, number],
  meshes: boolean,
  triangles: boolean,
) {
  const list = (name: string, entries: number, words = 1) => {
    const made = createList(device, `Trillion3D reflection ${name}`, entries, words)
    resetList(device, made)
    return made
  }
  return {
    /** The tiles of texels a pixel traces in, listed every image (`tiles.ts`), and the others. */
    tracing: list('tracing tiles', tilesOf(size[0], size[1])),
    clearTracing: list('unused tracing tiles', tilesOf(size[0], size[1])),
    /** The tiles of pixels a pixel traces in, listed every image (`tiles.ts`), and the others. */
    resolve: list('resolve tiles', tilesOf(pixels[0], pixels[1])),
    clear: list('clear tiles', tilesOf(pixels[0], pixels[1])),
    /** The rays the screen missed, listed every image (`../../modules/reflections/trace/trace.ts`). */
    pending: list('rays missed', size[0] * size[1], REFLECTION_PENDING_WORDS),
    /** The rays the ray generation sends whole to the scene's triangles, which answer them from their start (`../../modules/reflections/trace/trace.ts`). */
    triangleRays: list(
      'rays sent whole',
      triangles ? size[0] * size[1] : 1,
      REFLECTION_PENDING_WORDS,
    ),
    /** The rays of `pending` the meshes' fields stage traces, the rank of each in it (`../../modules/reflections/trace/meshes.ts`); only where `meshes`. */
    ...(meshes ? { meshRays: list('rays near the meshes', size[0] * size[1]) } : {}),
  }
}

/** A surface's textures: the fresh grid and the rays at the grid's `size`, the history's two at `pixels`. */
function createGridTextures(
  device: GPUDevice,
  label: string,
  size: ReturnType<typeof gridExtent>,
  pixels: [number, number],
) {
  return [
    storageTexture(device, label, size, REFLECTION_GRID_FORMAT),
    storageTexture(device, label, [...size, REFLECTION_RAY_LAYERS], REFLECTION_RAY_FORMAT),
    storageTexture(device, label, pixels, REFLECTION_HISTORY_FORMAT),
    storageTexture(device, label, pixels, REFLECTION_HISTORY_FORMAT),
  ]
}

/** A surface's textures and lists over targets of `pixels`, each written by one kernel and read by the
 *  next. `meshes` for a surface the meshes' fields stage traces (the opaque one, a closure past the first, the front one): the list of its rays is made for it alone;
 *  `triangles` (as `meshes` unless told) for one whose mirror rays go whole to the scene's triangles, a list of one standing for theirs on the front surface. */
export function createReflectionGrids(
  device: GPUDevice,
  label: string,
  pixels: [number, number],
  meshes = false,
  triangles = meshes,
) {
  const size = gridExtent(pixels[0], pixels[1])
  const textures = createGridTextures(device, label, size, pixels)
  const views = textures.map((texture) => texture.createView())
  const lists = createGridLists(device, size, pixels, meshes, triangles)
  const keeping = new HitKeeping(device, label)
  let empty = createEmptyMarks(device, label, pixels)
  // The resolved pixels the marks tell of (`emptyMarks`): none until the first classification binds them.
  let emptyOver: GPUTextureView | undefined
  return {
    textures,
    ...lists,
    /** Every list, the order an image clears them in. */
    lists: Object.values(lists),
    /** The pixels the textures were made for. */
    pixels,
    fresh: views[0],
    /** The rays, an array view of `REFLECTION_RAY_LAYERS` layers. */
    rays: views[1],
    /** The history's turn about, `history[parity]`. */
    history: [views[2], views[3]] as const,
    hits: (words: number, grid: readonly [number, number]) => keeping.hits(words, grid),
    keepLit: (frame: number, ask?: LitAskOf) => keeping.keepLit(frame, ask),
    lit: (grid: readonly [number, number], vertices = 1) => keeping.lit(grid, vertices),
    /** The marks of the tiles a clear left empty (`REFLECTION_EMPTY_TILES_WGSL`) as they tell of the resolved pixels `resolved` and of this
     *  surface's history: made again, no tile marked, the old retired, when the resolved pixels are others than those they told of — a
     *  mark says what a texture holds, and another texture holds what no clear wrote. */
    emptyMarks(resolved: GPUTextureView) {
      if (emptyOver !== resolved) {
        if (emptyOver) {
          retire(device, empty.texture)
          empty = createEmptyMarks(device, label, pixels)
        }
        emptyOver = resolved
      }
      return empty
    },
    /** The bytes its textures, lists, empty marks and kept hits hold: what a retire of the grids
     *  whole declares to the ledger (`retire`), which counts none of a resource it did not make. */
    get retiredBytes() {
      const listed = madeBytesOf(Object.values(lists))
      return madeBytesOf(textures) + listed + madeTextureBytes(empty.texture) + keeping.bytes
    },
    destroy() {
      for (const texture of textures) texture.destroy()
      for (const made of Object.values(lists)) made.destroy()
      empty.texture.destroy()
      keeping.destroy()
    },
  }
}
export type ReflectionGrids = ReturnType<typeof createReflectionGrids>

/** A surface's grids at `width × height` (`createReflectionGrids`, made for the meshes' fields stage):
 *  made when first read, by the first image that traces, and given back on asking, none made again
 *  before the next read. */
export function heldGrids(device: GPUDevice, label: string, width: number, height: number) {
  let grids: ReflectionGrids | undefined
  return {
    get: () => (grids ??= createReflectionGrids(device, label, [width, height], true)),
    /** The grids if a read made them, none made: what folds them at the end of an image whether it traced or not. */
    peek: () => grids,
    /** The grids given back through `give`: whether there were any. */
    release(give: (made: ReflectionGrids) => void) {
      if (!grids) return false
      give(grids)
      grids = undefined
      return true
    },
  }
}
