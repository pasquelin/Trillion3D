/**
 * A WORLD'S PARTITION, a family of its own (`partition`, loaded once by `world.partition()`,
 * `../../api/partitionFamily.ts`): what the reference's world partition subsystem gives a game — streaming
 * sources beside the player's (`RegisterStreamingSourceProvider`, `UWorldPartitionStreamingSourceComponent`),
 * each grid's loading range at run time, each cell's state changes (`OnCellShown`, `OnCellHidden`)
 * and whether the streaming is complete (`IsStreamingCompleted`). It fills the world's feed
 * (`PartitionFeed`), which every session the world opens reads at each frame
 * (`../../scene/drive/partitionFrame.ts`): a page that asks none of it never downloads it, and its
 * frames read an empty feed.
 */
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { refusal } from '../../../../sdk-core/src/contracts/nameMatch.ts'
import { GRID_RULES } from '../../../../sdk-core/src/contracts/partitionGridRules.ts'
import {
  resolveSetting,
  resolveSettings,
  sameValue,
  type SettingRule,
  type SettingValue,
  type SettingValues,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  STREAMING_SHAPE_RULES,
  STREAMING_SOURCE_RULES,
  type StreamingSourceOptions,
  type StreamingSourceShape,
  type StreamingSourceShapeValues,
  type StreamingSourceTarget,
} from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import { createListeners, type Listeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import {
  modelPartitions,
  watchPlacement,
  type LoadedModel,
} from '../../session/world/models/loadedModel.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import type { StreamingCellEvent } from '../../geometry/partition/cellEvents.ts'
import type { PartitionFeed, SourceRecord } from '../../geometry/partition/sourceFeed.ts'
import type { PartitionSource, StreamingGrid, WorldPartition } from '../../api/partitionFamily.ts'
import { refusePartitionOff } from './world/word.ts'

/** The world a handle writes through: its feed, moved at each write, and its next frame asked; its
 *  modules, which the refusal of a write that streams names who holds the module off by (`refusePartitionOff`). */
type Owner = Pick<WorldParts, 'partition' | 'invalidate' | 'modules'>

/** What the sources and grids wish moved: every partition wishes again at the next frame. */
const moved = (owner: Owner) => {
  owner.partition.revision++
  owner.invalidate()
}

/** No grid named, no shape: a source's defaults. */
const NONE: readonly never[] = Object.freeze([])

/** `grids` as a source names them: grid names, each a text not empty — told apart without regard
 *  to case when matched (`StreamingGrid.name`) —, copied. */
function gridNames(grids: unknown): readonly string[] {
  if (!Array.isArray(grids) || !grids.every((name) => typeof name === 'string' && name !== ''))
    return refusal('targetGrids')(
      `must be a list of grid names, each a text not empty, got ${String(grids)}`,
    )
  return Object.freeze([...(grids as string[])])
}

/** Whether two lists of resolved shapes are the same, setting by setting. */
const sameShapes = (a: readonly StreamingSourceShapeValues[], b: typeof a) =>
  a.length === b.length &&
  a.every((shape, at) =>
    Object.keys(STREAMING_SHAPE_RULES).every((field) =>
      sameValue(
        shape[field as keyof typeof shape] as SettingValue,
        b[at][field as keyof typeof shape] as SettingValue,
      ),
    ),
  )

/** `shapes` as a source holds them: each shape's settings resolved by their rules, a field none
 *  of them refused by name, frozen. */
function shapesOf(shapes: unknown): readonly StreamingSourceShapeValues[] {
  if (!Array.isArray(shapes))
    return refusal('shapes')(`must be a list of shapes, got ${String(shapes)}`)
  const fields = Object.keys(STREAMING_SHAPE_RULES)
  return Object.freeze(
    shapes.map((shape: unknown) => {
      if (typeof shape !== 'object' || shape === null)
        return refusal('shapes')(`each must be a shape object, got ${String(shape)}`)
      const unknown = Object.keys(shape).find((key) => !fields.includes(key))
      if (unknown) refusal('shapes')(`no field ${unknown}: one of ${fields.join(', ')}`)
      return Object.freeze(resolveSettings(STREAMING_SHAPE_RULES, shape as StreamingSourceShape))
    }),
  )
}

/** A source's own settings, resolved. */
type SourceValues = SettingValues<typeof STREAMING_SOURCE_RULES>
/** What `addSource` takes: the node, its settings by rule, its grids and shapes. */
const SOURCE_FIELDS = ['object', ...Object.keys(STREAMING_SOURCE_RULES), 'targetGrids', 'shapes']

/** The sources no longer the world's: removed (`removeSource`), or let go at the world partition
 *  module's stop (`letGo`). A write to one is kept and moves nothing — no revision, no frame —, as
 *  the page's write to a source it removed always was: none refused, so a page's own clean-up of its
 *  sources runs whatever the module says. */
const released = new WeakSet<object>()

/** A page's source (`PartitionSource`): its settings checked by their rules at each write. */
class SourceHandle implements PartitionSource {
  /** Always `true`: tells a source apart from any other object (`Fields.partitionSource`). */
  readonly isPartitionSource = true as const
  /** The node it stands at (`StreamingSourceOptions.object`). */
  readonly object: Object3D
  readonly #owner: Owner
  readonly #values: SourceValues
  #targetGrids: readonly string[] = NONE
  #shapes: readonly StreamingSourceShapeValues[] = NONE
  /** @internal Made by `WorldPartition.addSource`, whose checks it passed. */
  constructor(owner: Owner, options: StreamingSourceOptions) {
    if (!(options?.object instanceof Object3D))
      refusal('object')(`must be the node the source stands at, got ${String(options?.object)}`)
    const unknown = Object.keys(options).find((key) => !SOURCE_FIELDS.includes(key))
    if (unknown) refusal('addSource')(`no option ${unknown}: one of ${SOURCE_FIELDS.join(', ')}`)
    this.object = options.object
    this.#owner = owner
    this.#values = resolveSettings(STREAMING_SOURCE_RULES, {
      ...options,
      name: options.name ?? options.object.name,
    } as Partial<SourceValues>)
    if (options.targetGrids !== undefined) this.#targetGrids = gridNames(options.targetGrids)
    if (options.shapes !== undefined) this.#shapes = shapesOf(options.shapes)
  }
  /** What a write that changed it moves: every partition wishes again at the next frame, while it
   *  is the world's (`released`). */
  #moved() {
    if (!released.has(this)) moved(this.#owner)
  }
  /** Writes `field` by its rule, then asks the frame that reads it — nothing when it holds that
   *  value already: a write that changes nothing replans nothing. */
  #write(field: Exclude<keyof SourceValues, 'name'>, value: unknown) {
    const rule: SettingRule = STREAMING_SOURCE_RULES[field]
    const next = resolveSetting(rule, value as never)
    const values = this.#values as Record<string, SettingValue>
    if (sameValue(values[field], next)) return
    values[field] = next
    this.#moved()
  }
  /** Its name, for a page's own lists: the node's name unless one is given; `null` gives it
   *  back. */
  get name(): string {
    return this.#values.name
  }
  set name(name: string | null) {
    this.#values.name =
      name === null ? this.object.name : resolveSetting(STREAMING_SOURCE_RULES.name, name)
  }
  /** Whether it streams. @defaultValue true */
  get enabled(): boolean {
    return this.#values.enabled
  }
  set enabled(on: boolean | null) {
    this.#write('enabled', on)
  }
  /** Its priority, 0 (the highest) to 255 (the lowest). @defaultValue 128 */
  get priority(): number {
    return this.#values.priority
  }
  set priority(priority: number | null) {
    this.#write('priority', priority)
  }
  /** What it asks of the cells it reaches. @defaultValue "activated" */
  get targetState(): StreamingSourceTarget {
    return this.#values.targetState
  }
  set targetState(state: StreamingSourceTarget | null) {
    this.#write('targetState', state)
  }
  /** How `targetGrids` reads (`StreamingSourceOptions.targetBehavior`). @defaultValue "include" */
  get targetBehavior(): 'include' | 'exclude' {
    return this.#values.targetBehavior
  }
  set targetBehavior(behavior: 'include' | 'exclude' | null) {
    this.#write('targetBehavior', behavior)
  }
  /** The grids it streams, by name (`StreamingSourceOptions.targetGrids`). @defaultValue [] */
  get targetGrids(): readonly string[] {
    return this.#targetGrids
  }
  set targetGrids(grids: readonly string[] | null) {
    const next = grids === null ? NONE : gridNames(grids)
    if (sameValues(next, this.#targetGrids)) return
    this.#targetGrids = next
    this.#moved()
  }
  /** Its shapes, each resolved; none, one sphere of each grid's range. @defaultValue [] */
  get shapes(): readonly StreamingSourceShapeValues[] {
    return this.#shapes
  }
  set shapes(shapes: readonly StreamingSourceShape[] | null) {
    const next = shapes === null ? NONE : shapesOf(shapes)
    if (sameShapes(next, this.#shapes)) return
    this.#shapes = next
    this.#moved()
  }
}

/** What `loadingRange` gives a grid back to: its compiled range, kept at its first handle. */
const compiled = new WeakMap<PartitionGrid, number>()

/** A model's grid (`StreamingGrid`): its loading range written through the compile's rule. */
class GridHandle implements StreamingGrid {
  /** Always `true`: tells a grid apart from any other object (`Fields.partitionGrid`). */
  readonly isStreamingGrid = true as const
  /** Its name, what a source targets it by (`targetGrids`): a main grid's the job's
   *  (`partitionGrids`), an HLOD grid's as the compile names it; `null` for a model compiled before
   *  grids were named, which no source's list names. */
  readonly name: string | null
  /** Its rank among the model's grids: the main grids first, in the order the job lists them
   *  (`partitionGrids`), then the HLOD grids. */
  readonly rank: number
  /** Whether objects stream on it: a main grid. */
  readonly main: boolean
  /** The HLOD level of the actors it streams, 0 for a main grid. */
  readonly level: number
  /** Its finest cell's side, metres. */
  readonly cellSize: number
  /** The priority its cells load by, the lower the sooner. */
  readonly priority: number
  readonly #grid: PartitionGrid
  readonly #owner: Owner
  readonly #grids: Grids
  readonly #model: LoadedModel
  /** @internal Made by `WorldPartition.grids` for a grid of `model`, the grids whose range the page
   *  moved off the compiled one kept in `grids.written` while their model stands (`watchWritten`). */
  constructor(owner: Owner, grid: PartitionGrid, rank: number, grids: Grids, model: LoadedModel) {
    if (!compiled.has(grid)) compiled.set(grid, grid.range)
    this.#owner = owner
    this.#grids = grids
    this.#model = model
    this.#grid = grid
    this.name = grid.name ?? null
    this.rank = rank
    this.main = grid.main
    this.level = grid.level
    this.cellSize = grid.cell
    this.priority = grid.priority
  }
  /** Metres from a source within which its cells load, above 0, checked as the compile's
   *  `loadingRange` is (`partitionGrid`, the same `TypeError`); `null` gives it back the compiled
   *  one, its value until one is written. Read at the next frame by every placement of the model. */
  get loadingRange(): number {
    return this.#grid.range
  }
  set loadingRange(range: number | null) {
    const next =
      range === null ? compiled.get(this.#grid)! : resolveSetting(GRID_RULES.loadingRange, range)
    if (next === this.#grid.range) return
    // A write that moves the range, never one of the range held: a game loop's write at every
    // frame reads no module's word.
    refusePartitionOff("A grid's loadingRange", this.#owner)
    this.#grid.range = next
    if (next === compiled.get(this.#grid)) this.#grids.written.delete(this.#grid)
    else {
      this.#grids.written.add(this.#grid)
      watchWritten(this.#grids, this.#model)
    }
    moved(this.#owner)
  }
}

/** The model a placement of a partition belongs to, read from the models the scene of `runtime`
 *  holds, kept once found. */
function modelFinder(runtime: WorldParts['runtime']) {
  const models = new WeakMap<object, LoadedModel>()
  return (placement: object) => {
    let model = models.get(placement)
    if (model) return model
    for (const one of runtime.models)
      if (modelPartitions(one).includes(placement as never)) model = one
    if (model) models.set(placement, model)
    return model
  }
}

/** What hears a world's cells: the page's listeners (`WorldPartition.onCell`). */
type Heard = Listeners<[event: StreamingCellEvent<LoadedModel>]>

/** The page's grids: each one's handle, made once, those whose range it moved off the compiled
 *  one, whichever model holds them now, and the models those belong to, each watched once for its
 *  destroy (`watchWritten`). */
type Grids = {
  handles: WeakMap<PartitionGrid, GridHandle>
  written: Set<PartitionGrid>
  watched: WeakSet<LoadedModel>
}

/** `model`, a grid of which the page moved off its compiled range, watched once for its destroy
 *  (`watchPlacement`): its grids leave `grids.written` then — held by none past it, where they stayed
 *  until the module's stop —, and it owes the world no rank. One taken out of the scene and kept
 *  stays written: added again, it streams by the range the page wrote. */
function watchWritten(grids: Grids, model: LoadedModel) {
  if (grids.watched.has(model)) return
  grids.watched.add(model)
  watchPlacement(model, (gone) => {
    for (const cells of modelPartitions(gone))
      for (const grid of cells.grids ?? NONE) grids.written.delete(grid)
    return false
  })
}

/** The grids of `model`'s partition (`WorldPartition.grids`), each one's handle made once in
 *  `grids`, the main grids first. */
function gridHandles(parts: WorldParts, grids: Grids, model: LoadedModel) {
  if (!(model as Partial<LoadedModel> | null)?.isLoadedModel)
    refusal('grids')(`must be given a model scene.load gave, got ${String(model)}`)
  const cells = modelPartitions(model)[0]
  return (cells?.grids ?? []).map((grid, rank) => {
    let handle = grids.handles.get(grid)
    if (!handle)
      grids.handles.set(grid, (handle = new GridHandle(parts, grid, rank, grids, model)))
    return handle
  })
}

/** Whether the session that draws streamed what `asked` wish of the page's `sources`
 *  (`WorldPartition.isStreamingComplete`). */
function streamingComplete(
  { partition: feed, runtime }: WorldParts,
  sources: readonly SourceHandle[],
  asked: readonly PartitionSource[] | undefined,
  into: PartitionSource[],
) {
  // A source not added, or that streams nothing, waits for nothing, as the reference's provider
  // that gives no source.
  const streaming = asked && streamingOf(asked, sources, into)
  if (streaming && !streaming.length) return true
  const answer = runtime.explorer
    ? feed.complete?.(streaming as SourceRecord[] | undefined)
    : undefined
  if (answer !== undefined) return answer
  // No session draws: nothing streams, a partitioned model's cells wait for one.
  return !anyPartitioned(runtime.models)
}

/** The sources of `asked` the page added and that stream, written by index into `into`, which the
 *  partition holds, cut to their count only where it changed: a poll that names its sources makes no
 *  list, where each made one. Read within the poll alone (`PartitionFeed.complete`). */
function streamingOf(
  asked: readonly PartitionSource[],
  sources: readonly SourceHandle[],
  into: PartitionSource[],
) {
  let count = 0
  for (let k = 0; k < asked.length; k++) {
    const source = asked[k]
    if (source.enabled && sources.includes(source as SourceHandle)) into[count++] = source
  }
  if (into.length !== count) into.length = count
  return into
}

/** Whether a model of the walk under way is partitioned (`anyPartitioned`): one flag, so the walk's
 *  visit is one function made once. */
let partitioned = false
const notePartitioned = (model: LoadedModel) => {
  if (!partitioned && modelPartitions(model).length) partitioned = true
}

/** Whether one of `models` is partitioned — a page polls the streaming's completion at every frame,
 *  so the walk creates nothing: it is walked by its own `forEach`
 *  with a visit made once, where a `for…of` made an iterator at each poll. */
function anyPartitioned(models: ReadonlySet<LoadedModel>) {
  partitioned = false
  models.forEach(notePartitioned)
  return partitioned
}

/** What the page's partition let go when the world partition module stops: its sources — the
 *  frames stream around the camera alone —, its cells' listeners and the feed's teller, and every
 *  grid whose range it moved given back its compiled loading range — a model's the scene holds no
 *  longer too, so one added again streams by it —; the next frame wishes again. */
function letGo(
  parts: WorldParts,
  sources: SourceHandle[],
  heard: Heard,
  written: Set<PartitionGrid>,
) {
  const { partition: feed } = parts
  for (const source of sources) released.add(source)
  sources.length = 0
  heard.clear()
  feed.tell = undefined
  for (const grid of written) grid.range = compiled.get(grid)!
  written.clear()
  moved(parts)
}

/** The world's partition over its `parts` (`handle`): its sources, its grids' handles and its
 *  listeners, each call that streams refused while the world partition module is off
 *  (`refusePartitionOff`); and what its module's stop lets go of (`release`, `letGo`). */
function createPartition(parts: WorldParts): { handle: WorldPartition; release(): void } {
  const { partition: feed, runtime } = parts
  const sources: SourceHandle[] = []
  const grids: Grids = { handles: new WeakMap(), written: new Set(), watched: new WeakSet() }
  /** The sources a poll of the streaming's completion names, written in place (`streamingOf`). */
  const streaming: PartitionSource[] = []
  const heard: Heard = createListeners<[event: StreamingCellEvent<LoadedModel>]>()
  const modelOf = modelFinder(runtime)
  const tell: NonNullable<PartitionFeed['tell']> = (event, placement) => {
    const model = modelOf(placement)
    if (model) heard.emit({ ...event, model })
  }
  // A source reads as the record the frames read (`SourceRecord`): its members, its setters aside.
  feed.sources = sources as readonly SourceRecord[]
  const handle: WorldPartition = {
    addSource(options) {
      refusePartitionOff('partition.addSource', parts)
      const source = new SourceHandle(parts, options)
      sources.push(source)
      moved(parts)
      return source
    },
    removeSource(source) {
      const at = sources.indexOf(source as SourceHandle)
      if (at < 0) return false
      released.add(source)
      sources.splice(at, 1)
      moved(parts)
      return true
    },
    get sources() {
      return sources
    },
    grids(model) {
      refusePartitionOff('partition.grids', parts)
      return gridHandles(parts, grids, model)
    },
    isStreamingComplete(asked) {
      refusePartitionOff('partition.isStreamingComplete', parts)
      return streamingComplete(parts, sources, asked, streaming)
    },
    onCell(listener) {
      refusePartitionOff('partition.onCell', parts)
      const remove = heard.subscribe(listener)
      feed.tell = tell
      // The cells told before it, said again to it alone: it hears them as they stand.
      feed.replay?.((event, placement) => {
        const model = modelOf(placement)
        if (model) listener({ ...event, model })
      })
      parts.invalidate()
      return () => {
        remove()
        if (!heard.size) feed.tell = undefined
      }
    },
  }
  return { handle, release: () => letGo(parts, sources, heard, grids.written) }
}

/** Each world's partition, made at its first ask, by the world's feed (`WorldParts.partition`, one
 *  a world): its handle and its release. */
const partitions = new WeakMap<PartitionFeed, ReturnType<typeof createPartition>>()

/** The partition of the world of `parts`, the same at every ask (`world.partition()`). */
export const partitionOf = (parts: WorldParts) => {
  let partition = partitions.get(parts.partition)
  if (!partition) partitions.set(parts.partition, (partition = createPartition(parts)))
  return partition.handle
}

/** The world partition module's stop in the world whose feed is `feed` (`createPartitionLife`): the
 *  page's sources, ranges and cell listeners its partition holds let go (`letGo`), the same handle
 *  kept for the page's next asks; nothing for a world whose page never asked its partition. */
export const releasePartition = (feed: PartitionFeed) => partitions.get(feed)?.release()
