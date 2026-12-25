// What the random walk of the nodes that leave a scene and come back reads (`returnsWalk.test.ts`): what
// a session holds of the rows it was sent and of the links it was given, and the same for a world made
// new on the same scene.
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { rowDrawDistance, type PlacementRows } from '../../placement/rows/rows.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { placementIndex, placementRows, type LoadedModel } from './models/loadedModel.ts'
import { rowSwitches } from './models/placedRows.ts'
import type { ModelSession } from './models/modelJoin.ts'
import type { PoseComposer } from './poses/poseState.ts'
import { eachRun } from './poses/rowRuns.fixture.ts'
import { box } from './contentsAhead.fixture.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'

type Contents = ReturnType<typeof contentsLinked>['contents']
/** A row as a session draws it: its matrix, then whether it is drawn, how it casts, how far. */
type Row = number[]
type Link = { parent: object; local: Float64Array }

/** What a session holds: each row as it was last sent — whole as it first takes the buffer —, and
 *  each row linked, drawn at its parent's world times its local whatever matrix it was sent. */
export function heldBySession(composed: boolean) {
  const sent = new Map<PlacementRows, Row[]>(),
    // What each row was seated to draw as it was sent: a placement's own object reads its switches.
    objects = new Map<PlacementRows, unknown[]>(),
    links = new Map<PlacementRows, Map<number, Link>>(),
    worlds = new Map<object, Float64Array>()
  // `relinks`: the images that made every link again; `due`: the most the rule before #1787 made, one
  // for each seating, and one for each image since, whose own is to come.
  const counts = { rows: 0, links: 0, relinks: 0, seatings: 0, due: 0, epoch: -1 }
  const read = (rows: PlacementRows, index: number): Row => [
    ...rows.matrices.subarray(index * 16, index * 16 + 16),
    rows.live[index],
    rows.casting[index],
    rowDrawDistance({ rows, index })?.max ?? 0,
  ]
  const take = (rows: PlacementRows) => {
    let held = sent.get(rows)
    if (!held)
      sent.set(rows, (held = Array.from({ length: rows.capacity }, (_, at) => read(rows, at))))
    if (!objects.has(rows)) objects.set(rows, [...(rows.sources ?? [])])
    return held
  }
  const composer: PoseComposer = {
    key: {},
    epoch: 0,
    link(parent, world, given, whole) {
      counts.links++
      if (whole)
        for (const held of links.values())
          for (const [at, link] of held) if (link.parent === parent) held.delete(at)
      worlds.set(parent, Float64Array.from(world))
      for (const { rows, index, local } of given) {
        if (!links.has(rows)) links.set(rows, new Map())
        links.get(rows)!.set(index, { parent, local: Float64Array.from(local) })
      }
      return true
    },
  }
  return {
    counts,
    composer: composed ? composer : undefined,
    send: eachRun((rows: PlacementRows, from: number, to: number) => {
      counts.rows += to - from + 1
      const held = take(rows)
      for (let at = from; at <= to; at++) {
        held[at] = read(rows, at)
        objects.get(rows)![at] = rows.sources?.[at]
      }
    }),
    /** Row `at` of `rows` as the session draws it: one hidden, at no pose. */
    row(rows: PlacementRows, at: number): Row {
      const sentRow = take(rows)[at],
        link = links.get(rows)?.get(at)
      if (!sentRow[16]) return [0]
      const world =
        link && multiplyMatrix4(new Float64Array(16), worlds.get(link.parent)!, link.local)
      const row = world ? [...world, ...sentRow.slice(16)] : [...sentRow]
      const object = objects.get(rows)![at]
      if (object) row.push(Number(rowSwitches(object as never).ownerNoSee))
      return row
    },
  }
}
type Held = ReturnType<typeof heldBySession>

/** A session that takes every row and mesh it is handed. */
const session: ModelSession = {
  growsInPlace: () => true,
  growPlacements() {},
  addPlacements: () => Promise.resolve(undefined),
  preparePartitions: () => Promise.resolve(),
  followPartitions() {},
  leavePartitions() {},
  sourceResident: () => true,
}

/** Resolves and seats what changed in `contents`, then draws it. */
export async function frameInto(contents: Contents, scene: Object3D, held: Held) {
  await contents.resolve()
  contents.seat(session)
  held.counts.due = held.counts.seatings++
  drawInto(contents, scene, held)
  await contents.joining
}

/** Frames till what the scene brought is seated, joined and drawn, and what it lost let go. */
export async function settleInto(contents: Contents, scene: Object3D, held: Held) {
  for (let k = 0; k < 12; k++) await frameInto(contents, scene, held)
}

/** Draws what stands in `contents` into `held`. */
export function drawInto(contents: Contents, scene: Object3D, held: Held) {
  contents.handOver(session)
  const { counts } = held
  counts.due++
  if (counts.epoch !== contents.seatEpoch) counts.relinks++
  counts.epoch = contents.seatEpoch
  // Every link is made again once rows were taken or freed, as `sessionWrites.ts` asks.
  const composer = held.composer && { ...held.composer, epoch: contents.seatEpoch }
  contents.poses.apply(scene, contents.seats, contents.models, held.send, composer)
  contents.cuts.dynamic.drew({} as never)
}

/** Each row `contents` draws `nodes` from, by the rank of its node, of those `looked` at alone: a batch's by what it draws, a
 *  model's by its mesh. A node out of the scene has none. */
export function rowsDrawn(
  contents: Contents,
  held: Held,
  nodes: readonly Object3D[],
  looked = nodes,
) {
  const drawn: Record<string, Row> = {}
  nodes.forEach((node, k) => {
    if (!looked.includes(node)) return
    const seat = contents.seats.get(node as Mesh)
    if (seat) {
      const { batch, row } = seat
      const count = isInstancedNode(node) ? node.instanceMatrix.count : 1
      for (let at = 0; at < count; at++)
        drawn[
          `${k} ${batch.cut.key.slice(0, 4)} ${batch.entry.material.color.r},${batch.entry.material.color.g} ${at}`
        ] = held.row(batch.rows!, row + at)
    }
    if (!contents.loaded.has(node as LoadedModel)) return
    const model = node as LoadedModel,
      { rowed, world } = contents.models.drawsOf(model)
    const sources = [...rowed.map(({ rows }) => rows), ...(world ? [world.rows] : [])]
    sources.forEach((rows, s) => {
      for (let at = 0; at < placementRows(model); at++)
        drawn[`${k} mesh ${s} ${at}`] = held.row(rows, placementIndex(model) + at)
    })
  })
  return drawn
}

/** The rows a world made new on `scene`, which writes every node as it stands, draws `nodes` from. */
export async function rowsOfNew(scene: Object3D, nodes: readonly Object3D[]) {
  const { contents } = contentsLinked(scene),
    held = heldBySession(false)
  contents.changed(scene)
  await settleInto(contents, scene, held)
  const drawn = rowsDrawn(contents, held, nodes)
  contents.dispose()
  contents.cuts.dispose()
  return drawn
}

/** How the rows `drawn` differ from those `wanted`, said for the first that does, none when they do
 *  not; `shared`, those both hold alone. */
export function differs(drawn: Record<string, Row>, wanted: Record<string, Row>, shared: boolean) {
  for (const key of new Set([...Object.keys(drawn), ...Object.keys(wanted)])) {
    const [a, b] = [drawn[key], wanted[key]]
    if (shared && !(a && b)) continue
    if (!a || !b || a.length !== b.length || a.some((v, i) => !(Math.abs(v - b[i]) < 1e-4)))
      return `${key}: drawn ${a}, wanted ${b}`
  }
  return undefined
}

export type Picks = { random: () => number; pick: <T>(list: readonly T[]) => T }

export const picks = (seed: number): Picks => {
  const random = mulberry32(seed)
  return { random, pick: (list) => list[Math.floor(random() * list.length)] }
}

/** Whether `node` is `above` or hangs under it. */
export function under(node: Object3D, above: Object3D) {
  for (let up: Object3D | null = node; up; up = up.parent) if (up === above) return true
  return false
}

/** The times a new mesh of `scene`, then its leaving, had every link made again. */
export async function spawnInto(contents: Contents, scene: Object3D, held: Held) {
  const node = box(1),
    made: number[] = []
  for (const act of ['add', 'remove'] as const) {
    const before = held.counts.relinks
    scene[act](node)
    drawInto(contents, scene, held)
    await settleInto(contents, scene, held)
    made.push(held.counts.relinks - before)
  }
  return made
}
