import { lcgFractions } from '../../../../../math/src/sequence/random.ts'
import { fnv1a } from '../../../../../math/src/scalar/textHash.ts'
import { GOLDEN_U32 } from '../../../../../math/src/constants.ts'
import {
  INSTANCE_DATA_STRIDE,
  rowColumn,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import { placementIndex, placementRows } from './loadedModel.ts'
import type { RecordDraws } from './models.ts'
import { eachCellRow } from './modelInstanceCell.ts'
import { fadeGroupOf, forgetFadeGroup } from './copyFades.ts'
import { densityOf, forgetDensity } from './copyDensity.ts'
import type { ModelInstances } from './modelInstances.ts'

/** Each model's instances' random numbers, and the seed and count they were drawn for. */
const drawn = new WeakMap<ModelInstances, { seed: number; values: Float32Array }>()

/** The seed `model`'s copies draw from: the one it was given (`instancingRandomSeed`), else its
 *  model's address and its rank among its record's placements mixed, the same in every world built
 *  alike, never 0 — the reference seeds a component anew where it was given 0. */
const seedOf = (model: ModelInstances) =>
  model.instancingRandomSeed ||
  (fnv1a(model.record.manifestUrl) ^ Math.imul(placementIndex(model), GOLDEN_U32)) | 0 ||
  42

/** The random number of each copy of `model`, copy `i`'s at `i`: the `i`-th of the sequence its seed
 *  starts (`seedOf`, the reference's `FRandomStream`), drawn once a seed. */
function randomsOf(model: ModelInstances) {
  const seed = seedOf(model),
    count = model.instanceMatrix.count
  const held = drawn.get(model)
  if (held?.seed === seed && held.values.length === count) return held.values
  const next = lcgFractions(seed),
    values = new Float32Array(count)
  for (let i = 0; i < count; i++) values[i] = next()
  drawn.set(model, { seed, values })
  return values
}

/**
 * What a write of `model`'s copies gives each (`modelInstanceRows.ts`): its random number
 * (`randomsOf`), its object's fade group (`copyFades.ts`), and whether it is drawn at its world's
 * foliage density (`copyDensity.ts`) — always where the object scales with none, never at 0, else
 * where its number is not above it, as the reference's cluster build keeps an instance
 * (`FClusterBuilder::Init`).
 */
export function copyData(model: ModelInstances) {
  const random = randomsOf(model),
    group = fadeGroupOf(model),
    scale = densityOf(model)
  return {
    random,
    group,
    kept: (at: number) => scale >= 1 || (scale > 0 && random[at] <= scale),
    /** Copy `at`'s random number and fade group seated in row `row` of `rows`. */
    seat: (rows: PlacementRows, row: number, at: number) =>
      seatInstanceData(rows, row, random[at] ?? 0, group),
  }
}

/** What a write of a model's copies gives each (`copyData`). */
export type CopyData = ReturnType<typeof copyData>

/** Moves with every row whose copy's data changed, in any session: what the scene trace's copy
 *  words stand by (`sceneCopies.ts`). */
let epoch = 0

/** The count of the copies' data changes (`epoch`). */
export const copiesEpoch = () => epoch

/** Row `row` of `rows` carries `random` and `group` from now on, noted moved (`instanceMoved`). */
function seat(
  column: Float32Array,
  rows: PlacementRows,
  row: number,
  random: number,
  group: number,
) {
  const at = INSTANCE_DATA_STRIDE * row
  column[at] = random
  column[at + 1] = group
  ;(rows.instanceMoved ??= new Set()).add(row)
  epoch++
}

/** Row `row` of `rows` is a copy whose random number is `random` and whose fade group is `group`
 *  from now on (`PlacementRows.instanceData`), the row noted moved where either changed; the column
 *  is made by the first row that names any, the rows of every other placement reading 0. */
export function seatInstanceData(rows: PlacementRows, row: number, random: number, group: number) {
  const column = random || group ? rowColumn(rows, 'instanceData') : rows.instanceData
  const at = INSTANCE_DATA_STRIDE * row
  if (!column || (column[at] === Math.fround(random) && column[at + 1] === group)) return
  seat(column, rows, row, random, group)
}

/** Rows `from` up to `to`, excluded, carry no copy's data: a row that carried some is noted moved,
 *  its record made again for its next owner. */
function clear(rows: PlacementRows, from: number, to: number) {
  const column = rows.instanceData
  if (!column) return
  for (let row = from; row < to; row++) {
    const at = INSTANCE_DATA_STRIDE * row
    if (column[at] || column[at + 1]) seat(column, rows, row, 0, 0)
  }
}

/** `model` destroyed: its rows in `draws`, and those it took of its model's one cell, carry no
 *  copy's data for their next owner; its fade group let go, a new density writes it no more. */
export function forgetCopies(model: ModelInstances, draws: Pick<RecordDraws, 'rowed'>) {
  const first = placementIndex(model),
    end = first + placementRows(model)
  for (const source of draws.rowed) clear(source.rows, first, end)
  eachCellRow(model, 0, end - first - 1, ({ rows }, at) => clear(rows, at, at + 1))
  forgetFadeGroup(model)
  forgetDensity(model)
}
