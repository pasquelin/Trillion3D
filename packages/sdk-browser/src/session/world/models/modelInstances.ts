import type { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import type { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import {
  defineInstancePlacements,
  InstanceMatrices,
  invalidInstances,
  type InstancePlacements,
} from '../../../../../sdk-core/src/world/object/instancePlacements.ts'
import { modelInstancing } from '../../../../../sdk-core/src/world/object/instances.ts'
import { lcgFractions } from '../../../../../math/src/sequence/random.ts'
import { fnv1a } from '../../../../../math/src/scalar/textHash.ts'
import { GOLDEN_U32 } from '../../../../../math/src/constants.ts'
import { LoadedModel, placementIndex, placeRun, type ModelRecord } from './loadedModel.ts'
import { copiesRefused, readCell, retryCell } from './modelCellRead.ts'

/** Who a refusal names (`invalidInstances`). */
const OWNER = "A model's instances'"

/** The seed a model's instances draw their copies' random numbers from when the page gives none:
 *  its model's address and its rank among its record's placements mixed, the same in every world
 *  built alike, never 0 — the reference seeds a component from its path, 42 for a hash of 0. */
const seedOf = (record: ModelRecord, rank: number) =>
  (fnv1a(record.manifestUrl) ^ Math.imul(rank, GOLDEN_U32)) | 0 || 42

/** `value`, refused by name unless it is a distance in metres, 0 or more. */
function distance(name: string, value: number) {
  if (!(value >= 0) || !Number.isFinite(value))
    throw invalidInstances(OWNER, `${name} is a distance in metres, 0 or more`, { [name]: value })
  return value
}

/** `source`'s record, for instances of `capacity` copies of it: refused by name when the capacity
 *  is no whole number, or when its partition streams it by cells (`copiesRefused`), before anything
 *  is made. A model whose one cell is still to read, or did not read before, is copied: its cell is
 *  read, and its rows join once it has (`readCell`, `retryCell`). */
function sourceRecord(source: LoadedModel, capacity: number): ModelRecord {
  if (!Number.isInteger(capacity) || capacity < 0)
    throw invalidInstances(OWNER, 'capacity is a whole number of copies', { capacity })
  const { record } = source
  retryCell(record)
  const why = record.scene.partitions.length ? copiesRefused(record) : undefined
  if (why) throw invalidInstances(OWNER, why, { model: record.manifestUrl })
  return record
}

/**
 * A COMPILED MODEL DRAWN AT MANY PLACEMENTS AS ONE OBJECT (`object.instances(model, {capacity})`),
 * as the reference's instanced static mesh component: copy `i` a matrix in the object's own frame
 * — it stands at the object's world times its matrix —, the first `count` drawn. It is one more
 * placement of the model's record (`placeModel`) that holds a run of `capacity` ranks rather than
 * one: each mesh of the model is one source drawn at one row per copy, beside the rows of the
 * model's other placements — the same pages, images and buffers, the same batch. A model its
 * compile partitioned whole into one cell — a small one, by default — is that cell at each copy:
 * every node of it a row of its mesh the copy holds beside the cells' (`modelInstanceCell.ts`).
 * Nothing is made per copy but its rows: no node, no placement, no light of the file, no body.
 *
 * Every copy is culled and its detail chosen on its own; `maxDrawDistance` (0, none) is tested per
 * copy, at its centre, as the reference's `InstanceEndCullDistance`, and stands in for the
 * distance each mesh of the file names; `instanceStartCullDistance` (0) is where its fade begins,
 * which a graph reads (`perInstanceFadeAmount`); `visible`, `castShadow` (true, the file's meshes
 * casting as they say) and a material set in a slot (`setMaterial`) are one for all. Each copy
 * draws a random number of its own, the `index`-th of the sequence `instancingRandomSeed` starts
 * (the reference's `FRandomStream` of `InstancingRandomSeed`), which a graph reads
 * (`perInstanceRandom`). The copies are decoration: `collision` is `false`.
 *
 * Costs, `S` the meshes of the model, its one cell's nodes among them: per frame, none on the CPU
 * while nothing is written — the rows are read in place, each copy `S` roots of the cut —; per
 * move of the object, its world sent alone once the session composes its rows
 * (`../poses/poseLinks.ts`), whatever the copies; per `setMatrices` of `k` copies, `k` matrices
 * copied at once, then `k · S` products of matrices, `k · S` rows sent and as many linked before
 * the next frame; per change of `count`, the flags of the
 * copies it draws or stops drawing; per show, shadow, distance or material of the object, the rows
 * of every copy that may be drawn — the `count`, never the capacity — written and linked again,
 * `count · S` products.
 */
export class ModelInstances extends LoadedModel implements InstancePlacements {
  /** Always `true`: tells a model's instances apart from a single placement of it. */
  get isModelInstances(): true {
    return true
  }
  /** @internal Its copies, held as an instanced mesh holds its placements, each run written told
   *  to its world (`SceneLink.instances`). */
  private readonly _placements: InstanceMatrices
  #seed: number
  #randoms: Float32Array | undefined
  #startCull = 0
  #densityScaling = false
  constructor(source: LoadedModel, capacity: number) {
    super(sourceRecord(source, capacity))
    placeRun(source, this, capacity)
    const told = (from: number, to: number) => this._link?.instances?.(this, from, to)
    this._placements = new InstanceMatrices(capacity, OWNER, told)
    this.#seed = seedOf(this.record, placementIndex(this))
    this.castShadow = true
    // The first copies of a model that is one cell read it; once read, its world places its rows.
    void readCell(this.record)?.then(() => this._link?.content(this))
  }
  /** One matrix per copy, column after column; its length is the capacity. */
  declare readonly instanceMatrix: BufferAttribute
  /** How many copies are drawn, the first ones: a whole number up to the capacity. */
  declare count: number
  /** Sets copy `index`'s matrix, in the object's own frame. */
  declare setMatrixAt: (index: number, matrix: Matrix4) => void
  /** Copies copy `index`'s matrix into `target`. */
  declare getMatrixAt: (index: number, target: Matrix4) => Matrix4
  /** Sets the matrices of copies `start` onward from `matrices`, sixteen numbers each, column
   *  after column: a run written at once. */
  declare setMatrices: (matrices: ArrayLike<number>, start?: number) => void
  /** The seed of the copies' random numbers, a whole number other than 0 (the reference's
   *  `InstancingRandomSeed`): copy `i` draws the `i`-th number in `[0, 1)` of the sequence it starts,
   *  read by a graph's `perInstanceRandom`. By default its model's address and its rank among the
   *  model's placements mixed, the same in every world built alike. */
  get instancingRandomSeed() {
    return this.#seed
  }
  set instancingRandomSeed(seed: number) {
    if (!Number.isInteger(seed) || seed === 0 || seed !== (seed | 0))
      throw invalidInstances(OWNER, 'seed is a whole 32-bit number other than 0', { seed })
    if (seed === this.#seed) return
    this.#seed = seed
    this.#randoms = undefined
    this.#rewrite()
  }
  /** @internal The random number of each copy, made once a seed (`instancingRandomSeed`): copy
   *  `i`'s at `i`. */
  get instanceRandoms(): Float32Array {
    if (this.#randoms) return this.#randoms
    const next = lcgFractions(this.#seed),
      randoms = new Float32Array(this.instanceMatrix.count)
    for (let i = 0; i < randoms.length; i++) randoms[i] = next()
    return (this.#randoms = randoms)
  }
  /** Metres from the eye at which each copy's fade begins (the reference's
   *  `InstanceStartCullDistance`), down to nothing left at `maxDrawDistance`: what a graph's
   *  `perInstanceFadeAmount` reads, both at the view's distance scale; 0, the default, none. */
  get instanceStartCullDistance() {
    return this.#startCull
  }
  set instanceStartCullDistance(metres: number) {
    distance('instanceStartCullDistance', metres)
    if (metres === this.#startCull) return
    this.#startCull = metres
    this.#rewrite()
  }
  /** The distances a copy fades from and is culled at, as the reference's `SetCullDistances`:
   *  `instanceStartCullDistance` and `maxDrawDistance`, each in metres, 0 for none. */
  setCullDistances(start: number, end: number) {
    distance('start', start)
    distance('end', end)
    this.instanceStartCullDistance = start
    this.maxDrawDistance = end
  }
  /** Whether the copies follow the world's foliage density (`world.foliage.foliageDensityScale`,
   *  the reference's `bEnableDensityScaling` and `foliage.DensityScale`): copy `i` is drawn only
   *  where its random number is not above the density, as the reference's cluster build keeps an
   *  instance; `false`, the default, every copy among the `count`. */
  get enableDensityScaling() {
    return this.#densityScaling
  }
  set enableDensityScaling(on: boolean) {
    if (on === this.#densityScaling) return
    this.#densityScaling = on
    this.#rewrite()
  }
  /** Every copy that may be drawn is written again before the next frame. */
  #rewrite() {
    if (this.count > 0) this._link?.instances?.(this, 0, this.count - 1)
  }
  /** Always `false`: the copies are decoration, no ground nor body of the model's cook is made for
   *  them. A `true` is refused by name (`INVALID_INSTANCES`). */
  override get collision() {
    return false
  }
  override set collision(on: boolean) {
    if (on) throw invalidInstances(OWNER, 'copies collide with nothing', { collision: on })
  }
}

defineInstancePlacements(ModelInstances.prototype)

/** Whether `node` is a model's instances. */
export const isModelInstances = (node: object): node is ModelInstances =>
  (node as Partial<ModelInstances>).isModelInstances === true

/** `object.instances` of a compiled model is answered from now on: what every world's loader says
 *  as it is made (`../loader.ts`) — a model a page holds was read by one —, never a module's side
 *  effect, which the package's `sideEffects: false` lets a bundle drop. */
export function answerModelInstances() {
  modelInstancing.place = (model, capacity) => new ModelInstances(model as LoadedModel, capacity)
}
