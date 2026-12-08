// What the proofs of a node its page replaces in one frame share (`replaceNextFrame.test.ts`, a
// mesh; `replaceModelNextFrame.test.ts`, a loaded model): frames led as a loaded page leads them,
// each read for the nodes its image draws, and the rule every image keeps — the node, then its copy
// once it draws, never both, never neither.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as task } from 'node:timers/promises'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { meshes } from '../../scene/meshes.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { placementIndex, type LoadedModel } from './models/loadedModel.ts'
import { ModelMeshSource } from './models/modelMeshSource.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running, type World } from './restyle.fixture.ts'

/** Frames led while the copy's work runs: far past a cut and a join on the mock device. */
const FRAMES = 30

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** How a frame draws a node: whole — every row of it live, every page resident —, in part — a row
 *  live, a page missing —, or not at all (`false`). */
export type Seen = boolean | 'part'

/** A frame led as a page leads it: drawn, the nodes of `nodes` its image draws whole — `sees`
 *  says — read; none when it drew no image, the display showing the one before. */
export function drawnIn<T>(world: World, nodes: readonly T[], sees: (node: T) => Seen) {
  const metrics = world.runtime.render() as FrameMetrics | null
  return metrics?.frameVerdict === 'drawn' ? nodes.filter((node) => sees(node) === true) : undefined
}

/** A frame led as a page leads it: the nodes its image draws whole and those it draws any row of,
 *  none when it drew no image, and whether it asked the session for the next (`invalidate`), which
 *  a world whose session leads its frames draws alone. */
export type Led<T> = { drawn?: readonly T[]; live?: readonly T[]; asked: boolean }

/** How frames are led: how many, and what runs between two — a task, as a loaded page's frames
 *  come while the copy's work runs, by default. */
type Leading = { frames?: number; between?: () => Promise<unknown> }

/** Frames led as `leading` says, each read for the nodes of `nodes` it draws (`sees`). */
export async function pageFrames<T>(
  world: World,
  nodes: () => readonly T[],
  sees: (node: T) => Seen,
  { frames = FRAMES, between = task }: Leading = {},
) {
  const led: Led<T>[] = []
  const explorer = world.runtime.explorer!,
    ask = explorer.invalidate
  let asks = 0
  explorer.invalidate = () => (asks++, ask())
  for (let frame = 0; frame < frames; frame++) {
    const before = asks,
      drawn = drawnIn(world, nodes(), sees),
      live = drawn && nodes().filter((node) => sees(node) !== false)
    led.push({ drawn, live, asked: asks > before })
    await between()
  }
  explorer.invalidate = ask
  return led
}

/** `nodes` by the names `named` gives them: what an assertion compares and prints, never a node
 *  (a model's graph is too large to print). */
export const namesIn = <T>(nodes: readonly T[] | undefined, named: Record<string, T>) =>
  nodes?.map((node) => Object.keys(named).find((name) => named[name] === node) ?? '?')

/** The placements of `model`'s record that `world` draws still though its scene lost them
 *  (`leftBehind`), -1 for anything else. */
export const leftOf = (world: World, model: LoadedModel) =>
  (world.runtime.leftBehind() ?? []).map((left) =>
    'graph' in left && left.graph === model.record.scene.source ? left.placement : -1,
  )

/** The images `led` drew, each the nodes it drew whole. */
export const imagesOf = <T>(led: readonly Led<T>[]) =>
  led.flatMap(({ drawn }) => (drawn ? [drawn] : []))

/** Every image `led` drew draws one of `node` and `copy`, and no row of the other: `node` whole,
 *  then `copy` from an image on — whole, or coarse first where its pages miss past the warm-up
 *  (`leaving.ts`, `WARMUP_FRAMES`). Returns the first image that draws the copy. */
export function handedOn<T>(led: readonly Led<T>[], node: T, copy: T, what: string) {
  const images = led.filter(({ drawn }) => drawn)
  images.forEach(({ live }, at) =>
    assert.ok(live!.length === 1, `${what}: image ${at} draws one of them, not ${live!.length}`),
  )
  const first = images.findIndex(({ live }) => live![0] === copy)
  assert.ok(first > 0, `${what}: the copy drawn from image ${first}`)
  assert.ok(
    images.every(({ drawn, live }, at) => (at < first ? drawn![0] === node : live![0] === copy)),
    `${what}: the node, whole, until its copy draws, the copy after`,
  )
  return first
}

/** Each frame `led` led while the node waits on its copy asks the next — the first aside, the scene
 *  not read yet. */
export function askedOn<T>(led: readonly Led<T>[], copy: T, what: string) {
  const first = led.findIndex(({ live }) => live?.[0] === copy)
  assert.ok(
    led.slice(1, first).every(({ asked }) => asked),
    `${what}: each asks the next`,
  )
}

/** How `world` draws `mesh` now: from a live row, every page resident or not. */
export const meshSeen =
  (world: World) =>
  (mesh: Mesh): Seen => {
    const seat = world.seatOf(mesh),
      rows = seat?.batch.rows
    return !!rows && rows.live[seat.row] === 1 && (world.draws(mesh) || 'part')
  }

/** The rows of `source`, a source a session draws, that draw `model` — `graph` its record's graph
 *  meshes —: its row in a source its record's file made, each row its own cells placed; none for a
 *  source of another record, or a variant. */
function rowsOf(source: DrawSource, model: LoadedModel, graph: ReadonlySet<object>) {
  const rows = source.rows,
    at = placementIndex(model)
  if (!rows) return []
  if (source instanceof ModelMeshSource) {
    const own = !source.base && [...(rows.sourceModels ?? [])].some((mesh) => graph.has(mesh))
    return own ? [at] : []
  }
  if (!source.node || !graph.has(source.node)) return []
  return [...rows.live.keys()].filter((row) => rows.cells?.[row]?.instance === at)
}

/** How `world` draws `model` now, among the sources of `sources`: whole, every live row of it with
 *  every page of its source resident (`sourceResident`); in part, a page of one missing; or none of
 *  its rows live. */
function modelSeen(world: World, sources: readonly DrawSource[], model: LoadedModel): Seen {
  const resident = world.runtime.explorer?.sourceResident,
    graph = new Set<object>(meshes(model.record.scene.source))
  let seen: Seen = false
  for (const source of new Set(sources))
    for (const row of rowsOf(source, model, graph)) {
      if (source.rows!.live[row] !== 1) continue
      if (!resident?.(source.rows!, row)) return 'part'
      seen = true
    }
  return seen
}

/** A world drawing the model `load` reads once the world stands — its first image shown, the
 *  model drawn whole —, the sources its sessions draw from — those each opened on, those joined
 *  since (`addPlacements`) —, and how a node draws (`Seen`): a model (`modelSeen`), a mesh
 *  (`meshSeen`). */
export async function drawingModel(t: TestContext, load: () => Promise<LoadedModel>) {
  const sources: DrawSource[] = []
  const world = engineWorld(t, (source) => appendAll(sources, source.scene.draws ?? []))
  const model = await load()
  const mesh = meshSeen(world)
  const draws = (node: Object3D) =>
    (node as LoadedModel).isLoadedModel
      ? modelSeen(world, sources, node as LoadedModel)
      : mesh(node as Mesh)
  world.scene.add(model)
  await running(world, () => draws(model) === true)
  const explorer = world.runtime.explorer!,
    add = explorer.addPlacements!.bind(explorer)
  explorer.addPlacements = (source, primitive) => (sources.push(source), add(source, primitive))
  return { world, model, sources, draws }
}

/** Frames led a few milliseconds apart, as a display's come while a copy's pages arrive slowly
 *  (`slowPages`): past their arrival. */
export const SLOWLY = { frames: 60, between: () => pause(4) }

/** How late each file read arrives once pages come slowly, and how many frames late the pages of a
 *  source the session joins land meanwhile. */
const SLOW_MS = 25,
  HELD_FRAMES = 12

/** The tasks a slow read's turn comes in at most (`slowRead`): far past a few reads' turns. */
const READ_TASKS = 50

/** From now on, the pages of each source `sources` gains that `held` picks — every one by default
 *  — land no sooner than `HELD_FRAMES` frames after the frame that finds it joining, as pages
 *  streamed while the frames go on (`sourceResident`, `sourcePages`): between two frames, never
 *  within one. */
export function latePages(
  world: World,
  sources: readonly DrawSource[],
  held: (source: DrawSource) => boolean = () => true,
) {
  const before = new Set(sources),
    joining = new Map<PlacementRows, number>()
  const explorer = world.runtime.explorer!,
    resident = explorer.sourceResident!.bind(explorer),
    { runtime } = world,
    render = runtime.render.bind(runtime)
  let frame = 0
  runtime.render = (...asked) => {
    frame++
    for (const source of sources)
      if (source.rows && !joining.has(source.rows) && !before.has(source) && held(source))
        joining.set(source.rows, frame)
    return render(...asked)
  }
  const landed = (rows: PlacementRows) => frame - (joining.get(rows) ?? -HELD_FRAMES) >= HELD_FRAMES
  const pages = explorer.sourcePages!.bind(explorer)
  explorer.sourceResident = (rows, row) => resident(rows, row) && landed(rows)
  explorer.sourcePages = (rows, row) => (landed(rows) ? pages(rows, row) : 'missing')
}

/** From now on, every file read arrives `SLOW_MS` late, as over a slow network, and every page a
 *  source `sources` gains lands late (`latePages`). */
export function slowPages(t: TestContext, world: World, sources: readonly DrawSource[]) {
  const served = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (...asked: Parameters<typeof fetch>) => {
    await pause(SLOW_MS)
    return served(...asked)
  })
  latePages(world, sources)
}

/** Whether `model` joined the session whose sources `sources` holds: a row of it in one, live or
 *  not. */
export function joinedIn(sources: readonly DrawSource[], model: LoadedModel) {
  const graph = new Set<object>(meshes(model.record.scene.source))
  return sources.some((source) => rowsOf(source, model, graph).length > 0)
}

/** From now on, the read of `mesh`'s content — the key of its resource hashed (`cuts.ts`), the
 *  first word of its packed bytes the count of its positions (`packDrawn`) — ends `frames` frames
 *  after `until` first holds once it began: the resolution that reads it reads on while they draw.
 *  Returns whether it was held (`held`), and the tasks led till it is, `READ_TASKS` at most
 *  (`begun`): a fresh read runs at its turn of the main thread, the reads before it first
 *  (`createReadTurns`), a task or more after its resolution asked it. */
export function slowRead(
  t: TestContext,
  world: World,
  mesh: Mesh,
  until: () => boolean,
  frames = 2,
) {
  const count = mesh.geometry.attributes.position!.array.length,
    subtle = globalThis.crypto.subtle,
    digest = subtle.digest.bind(subtle),
    { runtime } = world,
    render = runtime.render.bind(runtime)
  let left = -1,
    release = () => {}
  runtime.render = (...asked) => {
    if (left > 0 && until() && --left === 0) release()
    return render(...asked)
  }
  t.mock.method(subtle, 'digest', async (...asked: Parameters<SubtleCrypto['digest']>) => {
    const bytes = asked[1]
    if (left < 0 && bytes instanceof ArrayBuffer && new Uint32Array(bytes, 0, 1)[0] === count) {
      left = frames
      await new Promise<void>((settle) => (release = settle))
    }
    return digest(...asked)
  })
  const held = () => left >= 0
  const begun = async () => {
    for (let tasks = 0; !held() && tasks < READ_TASKS; tasks++) await task()
    return held()
  }
  return { held, begun }
}

/** A page replacing `model` by `copy` one change a resolution: the copy added — as `scene.load`
 *  adds the model it read —, the old one removed once that resolved, each read apart. */
export async function eachReadApart(world: World, model: Object3D, copy: Object3D) {
  world.scene.add(copy)
  await task()
  world.scene.remove(model)
  await task()
}
