import { lcgFractions } from '../../../../../math/src/sequence/random.ts'
import { fnv1a } from '../../../../../math/src/scalar/textHash.ts'
import { GOLDEN_U32 } from '../../../../../math/src/constants.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { transformPointRow } from '../../../../../math/src/vector/vector.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import {
  INSTANCE_DATA_STRIDE,
  rowColumn,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import { placementIndex, placementRows } from './loadedModel.ts'
import type { RecordDraws } from './models.ts'
import { eachCellRow } from './modelInstanceCell.ts'
import { fadeGroupOf, forgetFadeGroup } from './copyFades.ts'
import { COPY_RANDOM_PARTS } from '../../../materials/graph/instanceWgsl.ts'
import { densityOf, forgetDensity, scalingSettings } from './copyDensity.ts'
import type { ModelInstances } from './modelInstances.ts'

/** Each model's instances' random numbers, and the seed it was given (`instancingRandomSeed`) and
 *  the count they were drawn for. */
const drawn = new WeakMap<ModelInstances, { given: number; values: Float32Array }>()

/** The seed `model`'s copies draw from: the one it was given (`instancingRandomSeed`), else its
 *  model's address and its rank among its record's placements mixed, the same in every world built
 *  alike, never 0 — the reference seeds a component anew where it was given 0. */
const seedOf = (model: ModelInstances) =>
  model.instancingRandomSeed ||
  (fnv1a(model.record.manifestUrl) ^ Math.imul(placementIndex(model), GOLDEN_U32)) | 0 ||
  42

/** @internal A drawn number held to the part of `COPY_RANDOM_PARTS` it lies in, at the part's middle:
 *  exact in single precision, and the one value every pass reads of a copy — the translucent one's
 *  lane holds no finer (`../../../blend/copyLane.ts`) —, under 1. What a row carries for the
 *  passes alone (`seat`): which copies a density keeps is read from the number drawn (`keptAt`). */
export const copyRandomOf = (drawn: number) =>
  (Math.floor(drawn * COPY_RANDOM_PARTS) + 0.5) / COPY_RANDOM_PARTS

/** The random number of each copy of `model`, copy `i`'s at `i`: the `i`-th of the sequence its seed
 *  starts (`seedOf`, the reference's `FRandomStream`), drawn once a seed. The seed it was given
 *  decides: one of 0 is its address's and its rank's, the model's for its life — so a call that
 *  finds them drawn hashes nothing. */
function randomsOf(model: ModelInstances) {
  const given = model.instancingRandomSeed,
    count = model.instanceMatrix.count
  const held = drawn.get(model)
  if (held?.given === given && held.values.length === count) return held.values
  const next = lcgFractions(seedOf(model)),
    values = new Float32Array(count)
  for (let i = 0; i < count; i++) values[i] = next()
  drawn.set(model, { given, values })
  return values
}

/** Scratch: the inverse of a mesh's pose within its model. */
const inverse = new Float64Array(MATRIX_VALUES)

/** The centre of `model`'s box — the whole copy's, every mesh of it — in the frame of a mesh posed
 *  by `local` within the model: what each of the copy's meshes measures its fade to, as the
 *  reference measures an instance's to its `LocalBoundsCenter`; the mesh's origin for an empty box. */
function centreIn(model: ModelInstances, local: ArrayLike<number>) {
  const { min, max } = model.bounds,
    centre = new Float64Array(3)
  if (!(max.x >= min.x)) return centre
  const x = (min.x + max.x) / 2,
    y = (min.y + max.y) / 2,
    z = (min.z + max.z) / 2
  invertMatrix4(inverse, local)
  for (let row = 0; row < 3; row++) centre[row] = transformPointRow(inverse, row, x, y, z)
  return centre
}

/** What the rule of the copies drawn reads (`keptAt`): their random numbers, and the foliage
 *  density they are drawn at. */
type Drawn = { readonly random: Float32Array; readonly scale: number }

/** Whether copy `at` of `copies` is drawn at their density: always at 1 or more, never at 0, else
 *  where its random number is not above it, as the reference's cluster build keeps an instance
 *  (`FClusterBuilder::Init`). Both read from their record: no number handed to the rule. */
const keptAt = (copies: Drawn, at: number) =>
  copies.scale >= 1 || (copies.scale > 0 && copies.random[at] <= copies.scale)

/**
 * What a write of `model`'s copies gives each (`modelInstanceRows.ts`): its random number
 * (`randomsOf`), its object's fade group (`copyFades.ts`), whether it is drawn at its world's
 * foliage density (`copyDensity.ts`) — always where the object scales with none, never at 0, else
 * where its number is not above it, as the reference's cluster build keeps an instance
 * (`FClusterBuilder::Init`) —, and the centre of the copy's box in a mesh's frame (`centreIn`),
 * found once a mesh of a write.
 */
export function copyData(model: ModelInstances) {
  const random = randomsOf(model),
    group = fadeGroupOf(model),
    scale = densityOf(model)
  const data = {
    random,
    group,
    scale,
    kept: (at: number): boolean => keptAt(data, at),
    /** The centre of the whole copy in the frame of a mesh posed by `local` within the model. */
    centreIn: (local: ArrayLike<number>) => centreIn(model, local),
    /** Copy `at`'s random number, held to its part for the passes (`copyRandomOf`), and fade group
     *  seated in row `row` of `rows`, the copy's centre `centre` in that row's mesh frame
     *  (`centreIn`). */
    seat: (rows: PlacementRows, row: number, at: number, centre: ArrayLike<number>) =>
      seatInstanceData(rows, row, copyRandomOf(random[at] ?? 0), group, centre),
  }
  return data
}

/** What a write of a model's copies gives each (`copyData`). */
export type CopyData = ReturnType<typeof copyData>

/** What a query reads of a model's copies (`keptCopies`): their random numbers and their density,
 *  written over at each query, and the rule over both. */
type KeptCopies = {
  random: Float32Array
  scale: number
  readonly kept: (at: number) => boolean
}
const keptOf = new WeakMap<ModelInstances, KeptCopies>()

/** Whether each copy of `model` is drawn at its world's foliage density, by the rule its rows are
 *  (`CopyData.kept`): what a query of the copies' surface reads apart from a write
 *  (`../../../foliage/copyIndex.ts`). It reads the density and follows nothing — a query writes no
 *  row, so a new density has none of it to write again, and a model destroyed unplaced is held by
 *  none —; one record a model, written over at each query. */
export function keptCopies(model: ModelInstances): Pick<CopyData, 'kept'> {
  let held = keptOf.get(model)
  if (!held) {
    const made: KeptCopies = {
      random: randomsOf(model),
      scale: 1,
      kept: (at) => keptAt(made, at),
    }
    keptOf.set(model, (held = made))
  }
  const settings = scalingSettings(model)
  held.random = randomsOf(model)
  held.scale = settings ? settings.get('foliageDensityScale') : 1
  return held
}

/** No copy's centre: the origin. */
const ORIGIN = [0, 0, 0] as const

/** Row `row` of `rows` carries `random`, `group` and `centre` from now on, noted moved
 *  (`instanceMoved`). */
function seat(
  column: Float32Array,
  rows: PlacementRows,
  row: number,
  random: number,
  group: number,
  centre: ArrayLike<number>,
) {
  const at = INSTANCE_DATA_STRIDE * row
  column[at] = random
  column[at + 1] = group
  for (let a = 0; a < 3; a++) column[at + 2 + a] = centre[a]!
  ;(rows.instanceMoved ??= new Set()).add(row)
}

/** Whether row `at` of `column` holds `random`, `group` and `centre` already. */
function holds(
  column: Float32Array,
  at: number,
  random: number,
  group: number,
  centre: ArrayLike<number>,
) {
  if (column[at] !== Math.fround(random) || column[at + 1] !== group) return false
  for (let a = 0; a < 3; a++) if (column[at + 2 + a] !== Math.fround(centre[a]!)) return false
  return true
}

/** Row `row` of `rows` is a copy whose random number is `random`, whose fade group is `group` and
 *  whose bounds centre in the row's mesh frame is `centre` from now on (`PlacementRows.instanceData`),
 *  the row noted moved where any changed; the column is made by the first row that names a number
 *  or a group, the rows of every other placement reading 0. */
export function seatInstanceData(
  rows: PlacementRows,
  row: number,
  random: number,
  group: number,
  centre: ArrayLike<number> = ORIGIN,
) {
  const column = random || group ? rowColumn(rows, 'instanceData') : rows.instanceData
  const at = INSTANCE_DATA_STRIDE * row
  if (!column || holds(column, at, random, group, centre)) return
  seat(column, rows, row, random, group, centre)
}

/** Rows `from` up to `to`, excluded, carry no copy's data: a row that carried some is noted moved,
 *  its record made again for its next owner. */
function clear(rows: PlacementRows, from: number, to: number) {
  const column = rows.instanceData
  if (!column) return
  for (let row = from; row < to; row++)
    if (!holds(column, INSTANCE_DATA_STRIDE * row, 0, 0, ORIGIN))
      seat(column, rows, row, 0, 0, ORIGIN)
}

/** `model` destroyed: its rows in `draws`, and those it took of its model's one cell, carry no
 *  copy's data for their next owner; its fade group let go, a new density writes it no more. */
export function forgetCopies(model: ModelInstances, draws: Pick<RecordDraws, 'rowed'>) {
  const first = placementIndex(model),
    end = first + placementRows(model)
  for (let s = 0; s < draws.rowed.length; s++) clear(draws.rowed[s]!.rows, first, end)
  eachCellRow(model, 0, end - first - 1, ({ rows }, at) => clear(rows, at, at + 1))
  forgetFadeGroup(model)
  forgetDensity(model)
}
