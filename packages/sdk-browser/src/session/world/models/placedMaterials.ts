/**
 * THE MATERIALS A PLACEMENT OF A COMPILED MODEL WEARS IN ITS STEAD, drawn by a world
 * (`LoadedModel.setMaterial`): override materials, where the mesh's own sections stay shared by
 * every other placement.
 *
 * A placement wearing material M in slot S draws each mesh of its record that wears S from a
 * VARIANT of that mesh's source (`ModelMeshSource.variant`): the same mesh, primitive and pages, a
 * row per placement like the source, its surface the one the world's material table makes of M
 * (`../materials/materials.ts`, which says by name a parameter no surface draws). The placement's
 * row is parked in the source and shown in the variant; the other placements are left as they are.
 * Placements wearing the same material share one variant, so a dress costs the variant's cluster
 * records once, never a page, a table or an image per placement.
 *
 * A variant made while a session runs joins it as a world's batch does (`addPlacements`), once the
 * record's own join settled; the placement keeps drawing from its source until the variant draws
 * with every page resident (`sourceResident`), then both rows are written at once — no image shows
 * neither. A placement no image drew yet has nothing on the screen to keep: it is held hidden till
 * a dress asked since it was added has joined (`unseen`), never shown in its file's material first.
 * A dress asked while another waits lets that one be worn meanwhile, should it draw sooner: a
 * material that changes every frame is seen, in the last of its looks that joined, as a mesh's is.
 * A session opened since draws every variant from its open (`opened`), which also lets go of those
 * no placement in the scene wears. A slot whose meshes a partition's cells place, or that the
 * compile's flattened HLOD actors draw far away, keeps the file's material there, and the world
 * says so by name (`noticeOverrideNotDrawn`).
 */
import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import type { ModelSession } from './modelJoin.ts'
import { placeSource } from './modelJoinSteps.ts'
import type { ModelDress, WorldModels } from './models.ts'
import type { MaterialEntry } from '../materials/materials.ts'
import { ModelMeshSource } from './modelMeshSource.ts'
import { primitiveFinder } from '../../../scene/primitiveLookup.ts'
import { tableRankOf } from '../../../scene/host/prepared/materials.ts'
import { LIVE_MS } from '../residentWait.ts'
import { refusalOf } from '../../../placement/engineSceneUpdates.ts'
import { createJoinFlights, type JoinFlights } from '../joinFlights.ts'
import { drawnWorldRoots } from '../../../geometry/hlod/drawnChain.ts'
import {
  modelWorldRoots,
  placementIndex,
  placementMaterials,
  type LoadedModel,
  type ModelRecord,
} from './loadedModel.ts'

/** What a surface is made for: triangles, coloured by their vertices or not
 *  (`MaterialsTable.surfaceOf`). */
type SurfaceRead = { lines?: boolean; spriteRadius?: number; colors: unknown }

/** What the placed materials lend of the world (`createPlacedMaterials`). */
export type PlacedMaterialsInputs = {
  models: WorldModels
  /** The world's material table: the entry a material resolves to, its surface for a mesh. */
  materials: {
    entryOf(material: Material): MaterialEntry
    surfaceOf(entry: MaterialEntry, drawn: SurfaceRead, twoSided: boolean): PageSurface
  }
  /** `model`'s rows written whole from it as it stands, linked again at the next frame. */
  write: (model: LoadedModel) => void
  /** Whether the scene lost `model` and the world draws it still, till what replaces it draws
   *  (`../contentsHeld.ts`, `stays`). */
  keeps: (model: LoadedModel) => boolean
  /** The models no image drew yet (`../unseen.ts`): each is held hidden for its dress. One is taken
   *  out as a dress of it is worn or refused, or once it waited `LIVE_MS`. */
  unseen: Set<Object3D>
  /** Whether a model's own join ended (`ModelJoins.settled`): its wait for a dress starts there. */
  settled: (model: LoadedModel) => boolean
  /** The session's join of `record`, while it holds or takes it (`ModelJoins.record`). */
  record: (record: ModelRecord) => Promise<boolean> | undefined
  /** Told, by name, what the session refuses. */
  refused: (what: string, reason: string) => void
  /** Told, by name, a slot some meshes of a model are not drawn in. */
  notDrawn: (what: string, reason: string) => void
}

/** A geometry with vertex colours, and one without: what its surface variant reads them for. */
const COLOURED: SurfaceRead = { colors: true }
const PLAIN: SurfaceRead = { colors: null }

/** What a variant wears and whose record it is of. */
type Worn = { entry: MaterialEntry; record: ModelRecord }

/** How long a placement waited on the dress it asks (`LIVE_MS`), and the one it asked before that
 *  is on its way still, worn meanwhile if it draws first. */
type Wait = { waited: number; earlier?: ModelDress }

/** What the placed materials hold: the dress each placement asks, the placements to read again
 *  (`restyled`: a material written, or listed by the world), those waiting to wear their dress,
 *  the opening each variant joined and what
 *  each wears. */
type DressState = PlacedMaterialsInputs & {
  wanted: WeakMap<LoadedModel, ModelDress>
  restyled: Set<LoadedModel>
  waiting: Map<LoadedModel, Wait>
  joined: WeakMap<ModelMeshSource, number>
  refusedBy: WeakSet<ModelMeshSource>
  joining: JoinFlights
  worn: Map<ModelMeshSource, Worn>
  /** The model, slot and place already said not drawn. */
  said: Set<string>
  openings: number
}

/** The slots `model`'s record draws from meshes its cells place: what a dress does not reach. */
function cellSlots(models: WorldModels, model: LoadedModel) {
  const slots = new Set<number>()
  for (const draw of models.drawsOf(model).draws)
    if (!(draw instanceof ModelMeshSource)) {
      const rank = tableRankOf([draw.declaration].flat()[0] as PageSurface)
      if (rank !== undefined) slots.add(rank)
    }
  return slots
}

/** Says, once a model, slot and place, where `model`'s material in `slot` is not drawn. */
function sayNotDrawn(state: DressState, model: LoadedModel, slot: number) {
  const url = model.record.manifestUrl
  const places = [
    [cellSlots(state.models, model).has(slot), "a partition's cells place its meshes"],
    // Read before any session opens on it: by the rule its session draws a chain (`drawnWorldRoots`).
    [!!drawnWorldRoots(modelWorldRoots(model)), "the compile's HLOD actors draw it far"],
  ] as const
  for (const [there, where] of places) {
    const key = `${url}:${slot}:${where}`
    if (!there || state.said.has(key)) continue
    state.said.add(key)
    state.notDrawn(`the material of slot ${slot} of ${url}`, where)
  }
}

/** The dress `model` asks now: for each source its record made that wears a slot it dresses, the
 *  variant wearing that slot's material, made where none is — listed in `made`. */
function dressOf(state: DressState, model: LoadedModel, made: ModelMeshSource[]) {
  const { models, materials } = state
  const { worn } = placementMaterials(model)
  const dress = new Map<ModelMeshSource, ModelMeshSource>()
  for (const base of models.bases(model)) {
    const material = base.slot === undefined ? undefined : worn.get(base.slot)
    if (!material) continue
    // One entry, and one variant, for every placement wearing the same parameters.
    const entry = materials.entryOf(material)
    const read = base.attributes.color ? COLOURED : PLAIN
    const variant = models.variant(model, base, entry, materials.surfaceOf(entry, read, base.cloth))
    if (variant.made) made.push(variant.source)
    state.worn.set(variant.source, { entry, record: model.record })
    dress.set(base, variant.source)
  }
  for (const slot of worn.keys()) sayNotDrawn(state, model, slot)
  return dress
}

/** `variant`, made while `session` runs, joins it once the record's own join settled: drawn from
 *  then on, or refused by name. */
async function join(
  state: DressState,
  model: LoadedModel,
  variant: ModelMeshSource,
  session: ModelSession,
) {
  const opening = state.openings,
    url = model.record.manifestUrl
  const refuse = (reason: string) => {
    // A join its session's close ended refuses nothing (`refusalOf`): the next opening takes it.
    const why = refusalOf(session, reason)
    if (!why) return
    state.refusedBy.add(variant)
    state.refused(`a material of a placement of ${url}`, why)
  }
  try {
    if (!(await state.record(model.record))) return void state.refusedBy.add(variant)
    const find = primitiveFinder(state.models.drawsOf(model).primitives)
    const reason = await placeSource(session, find, variant)
    // The session it joined is gone: the next one opened with it.
    if (opening !== state.openings) return
    if (reason) refuse(reason)
    else state.joined.set(variant, opening)
  } catch (error) {
    refuse(String(error))
  }
}

/** Whether `model` can be shown in `dress` in `session` — every variant joined, its pages
 *  resident for the model's row, the row it leaves drawing until then, or waited on them
 *  `LIVE_MS`, `dt` more counted (`../residentWait.ts`); one no image drew (`unseen`) waits on their
 *  joins alone —, must wait, or never can: a variant was refused. */
function readiness(
  state: DressState,
  model: LoadedModel,
  dress: ModelDress,
  session: ModelSession,
  dt: number,
) {
  const row = placementIndex(model),
    fresh = state.unseen.has(model),
    wait = state.waiting.get(model)!
  for (const variant of dress.values()) {
    if (state.refusedBy.has(variant)) return 'refused'
    if (state.joined.get(variant) !== state.openings) return 'wait'
    if (fresh || !session.sourceResident || session.sourceResident(variant.rows, row)) continue
    // Counted once a step, whatever the variants it waits on.
    wait.waited += dt
    dt = 0
    if (wait.waited < LIVE_MS) return 'wait'
  }
  return 'ready'
}

/** Whether two dresses show a placement in the same variants. */
function sameDress(a: ModelDress | undefined, b: ModelDress) {
  if (a?.size !== b.size) return false
  for (const [base, variant] of b) if (a.get(base) !== variant) return false
  return true
}

/**
 * THE PLACED MATERIALS OF A WORLD (see the module's comment): `restyle` hears a placement's
 * materials written, `seat` reads the dress of every placement that asks a new one and joins the
 * variants made, `handOver` shows each placement in its dress once it draws, `opened` gives a
 * session opening every dress at once; `entries` are the material entries the variants wear,
 * which the world's table keeps.
 */
export function createPlacedMaterials(inputs: PlacedMaterialsInputs) {
  const state: DressState = {
    ...inputs,
    ...{ wanted: new WeakMap(), joined: new WeakMap() },
    ...{ refusedBy: new WeakSet(), joining: createJoinFlights(), worn: new Map() },
    ...{ restyled: new Set(), waiting: new Map(), said: new Set(), openings: 0 },
  }
  return joined({
    /** A material `model` wears was written, or the world listed it: its dress is read again at
     *  the next seat. */
    restyle: (model: LoadedModel) => void state.restyled.add(model),
    seat: (members: ReadonlySet<LoadedModel>, session?: ModelSession) =>
      seatDresses(state, members, session),
    /** `handDressesOver`, `dt` the time since the world's last step (`../residentWait.ts`). */
    handOver: (session?: ModelSession, dt = 0) => handDressesOver(state, dt, session),
    /** Whether `model`, which no image drew, is held hidden for its dress: read at the next seat, or
     *  waiting to be worn, `LIVE_MS` at most. */
    dressing: (model: LoadedModel) =>
      state.unseen.has(model) &&
      (state.waiting.has(model) ||
        (state.restyled.has(model) && placementMaterials(model).worn.size > 0)),
    /** Whether a placement waits to wear its dress. */
    get waiting() {
      return state.waiting.size > 0
    },
    opened: (members: ReadonlySet<LoadedModel>) => openDresses(state, members),
    entries: () => new Set([...state.worn.values()].map(({ entry }) => entry)),
    /** Settles once the variants handed to the session have been taken or refused. */
    get flying() {
      return state.joining.flying
    },
    /** The variants taken or refused so far. */
    get ended() {
      return state.joining.ended
    },
  })
}

/** `createPlacedMaterials`'s `seat`: each member restyled or listed since that asks a new dress
 *  has it made — a dress of the same variants, a material written in place, is worn already —;
 *  the variants it made join `session`, and it waits to wear them. A session that takes no source
 *  in place leaves it in its file's materials, said by name. Cost: the placements read again
 *  alone, whatever the members. */
function seatDresses(state: DressState, members: ReadonlySet<LoadedModel>, session?: ModelSession) {
  for (const model of state.restyled) {
    if (!members.has(model)) continue
    // Never dressed, it wears its file's materials already: nothing to write.
    if (!placementMaterials(model).worn.size && !state.wanted.has(model)) continue
    const made: ModelMeshSource[] = []
    const dress = dressOf(state, model, made)
    const wait = state.waiting.get(model),
      before = state.wanted.get(model)
    if (!made.length && sameDress(before, dress)) {
      if (!wait) state.unseen.delete(model)
      continue
    }
    state.wanted.set(model, dress)
    // One held hidden keeps its count: dressed again every frame, it is shown all the same.
    state.waiting.set(model, {
      waited: wait && state.unseen.has(model) ? wait.waited : 0,
      earlier: wait && (wait.earlier ?? before),
    })
    if (!session) continue
    if (!session.addPlacements) {
      state.waiting.delete(model)
      state.unseen.delete(model)
      state.refused(`the materials of ${model.record.manifestUrl}`, 'no source joins the session')
      continue
    }
    for (const variant of made) state.joining.fly(join(state, model, variant, session))
  }
  state.restyled.clear()
}

/**
 * `createPlacedMaterials`'s `handOver`: each waiting placement that can wear its dress in `session`
 * — else the one it asked before (`Wait`) — is shown in it, its rows written whole; one a refusal
 * keeps from it is left in what it wears. One the world keeps drawn as it leaves (`keeps`) stays as
 * it is: written, it would be hidden, out of the scene, before what replaces it draws. True while
 * one still waits. A frame where none waits walks nothing: a walk of an empty table makes its
 * iterator still.
 */
function handDressesOver(state: DressState, dt: number, session?: ModelSession) {
  if (!session || !state.waiting.size) return false
  for (const model of state.waiting.keys()) {
    if (state.keeps(model)) continue
    const wait = state.waiting.get(model)!
    let dress = state.wanted.get(model)
    const last = model._alive && dress ? readiness(state, model, dress, session, dt) : 'refused'
    let now = last
    if (last !== 'ready' && model._alive && wait.earlier) {
      dress = wait.earlier
      now = readiness(state, model, dress, session, 0)
      if (now !== 'wait') wait.earlier = undefined
    }
    if (last !== 'wait' && now !== 'wait') state.waiting.delete(model)
    else if (now !== 'ready') {
      if (state.unseen.has(model) && state.settled(model) && (wait.waited += dt) >= LIVE_MS) {
        // On the screen from now on: its dress waits on its pages, as any other's.
        wait.waited = 0
        state.unseen.delete(model)
      }
      continue
    }
    state.unseen.delete(model)
    if (now === 'refused') continue
    state.models.dress(model, dress)
    state.write(model)
  }
  return state.waiting.size > 0
}

/** `createPlacedMaterials`'s `opened`: a session opens on `members`, every variant a member wears
 *  in it, each member shown in its dress from its open; the variants none wears are let go. */
function openDresses(state: DressState, members: ReadonlySet<LoadedModel>) {
  const openings = ++state.openings
  const kept = new Set<ModelMeshSource>()
  for (const model of members) {
    const dress = state.wanted.get(model)
    for (const variant of dress?.values() ?? []) kept.add(variant)
    state.models.dress(model, dress)
  }
  for (const [variant, { record }] of state.worn)
    if (kept.has(variant)) {
      // Opened with it: a refusal of the session before is no longer its.
      state.joined.set(variant, openings)
      state.refusedBy.delete(variant)
    } else {
      state.worn.delete(variant)
      state.models.drop(record, variant)
    }
  state.waiting.clear()
}
