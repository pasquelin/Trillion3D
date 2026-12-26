/**
 * WHETHER A LOADED MODEL A CHANGE SET BROUGHT DRAWS WHOLE (`../leaving.ts`), held hidden till then —
 * `WARMUP_FRAMES` frames at most once joined — while what it replaces draws, as a world grid
 * warms an HLOD before it shows it, its missing pages asked meanwhile: each source
 * it draws from as itself — those its file made, its own row in each, and those its own cells
 * placed rows of drawn as themselves, not as an HLOD actor (`RowCell.proxy`), none of another
 * placement's — with every page of its primitive resident (`PlacementGrowth.sourceResident`, which
 * asks the missing ones below every view's requests), whatever a far view would draw of it. The rows
 * of a source draw its one mesh: one row of each is asked. The sources are walked in turn, one
 * missing never stopping the asks of those after it, until one walk finds all of them resident in
 * a row; each call, for each model, visits `VISITS` rows and asks `ASKS` sources at most, and goes
 * round once at most, from where the call before left it — in the walks of the set that awaits the
 * model (`Walks`), kept till that set ends: a model found whole is asked nothing more while its set
 * waits on others, and a set that awaits it anew walks from the start. The family of a replace
 * (`../../host/families.ts`): a world that replaces no model never loads it; until it lands, a
 * model joined counts as drawn (`ModelJoins.arrival`) — the first replace may be swapped in coarse
 * once warmed, refined as its pages land, never held for the family.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { EngineSceneUpdates } from '../../../placement/engineSceneUpdates.ts'
import type { DrawSource } from '../../../geometry/selection/drawSource.ts'
import { placementIndex, type LoadedModel } from './loadedModel.ts'
import { ModelMeshSource } from './modelMeshSource.ts'
import type { ModelDraws, ModelDress } from './models.ts'

/** The rows a call visits at most, and the sources it asks at most, for one model: the pages each
 *  asks are its source's. */
const VISITS = 16_384,
  ASKS = 64

/** What the call under way may still visit and ask, set again as each starts — none runs inside
 *  another —: a call of every frame a set waits makes no object. */
const budget = { visits: 0, asks: 0 }

/** Where a model's walk stands (`drawnWhole`): its source among its record's draws, the row a
 *  partition's stands at, and how many sources in a row up to it were found resident. */
export type Walk = { source: number; row: number; whole: number }

/** Where the answer of each node a change set awaits stands, kept by its set (`../leaving.ts`,
 *  `arrival`) till it ends: a set that awaits a node anew asks it from the start. */
export type Walks = Map<Object3D, Walk>

/**
 * Whether `model`, joined and shown in `dress`, draws whole once shown (see the module's comment):
 * its walk, kept in `walks`, goes on from where the last call left it; true once it found every
 * source resident in a row — or every page one misses given up for good (`sourcePages`): none of
 * them ever lands —, and from then on, its walk kept whole; at once on a session that cannot tell.
 */
export function drawnWhole(
  draws: ModelDraws,
  model: LoadedModel,
  walks: Walks,
  session?: Pick<EngineSceneUpdates, 'sourceResident' | 'sourcePages'>,
  dress?: ModelDress,
) {
  const resident = session?.sourceResident
  if (!resident) return true
  const pages = session!.sourcePages
  const sources = draws.draws,
    count = sources.length,
    from = placementIndex(model)
  let walk = walks.get(model)
  if (!walk) walks.set(model, (walk = { source: 0, row: 0, whole: 0 }))
  budget.visits = VISITS
  budget.asks = ASKS
  for (let step = 0; step < count && walk.whole < count; step++) {
    // The variant it wears in the place of its file's source, where it wears one.
    const file = sources[walk.source]!,
      source = dress?.get(file as ModelMeshSource) ?? file,
      row = rowOf(file, walk, from)
    if (row === undefined) return false
    if (source.rows && row >= 0) {
      if (--budget.asks < 0) return false
      const whole = pages ? pages(source.rows, row) !== 'missing' : resident(source.rows, row)
      walk.whole = whole ? walk.whole + 1 : 0
    } else walk.whole++
    walk.source = (walk.source + 1) % count
    walk.row = 0
  }
  return walk.whole >= count
}

/** The row of `source` that placement `from` draws as itself: its own in a source its file made;
 *  else the first its cells placed that draws as itself, from the row the walk stands at. -1 for
 *  none; `undefined` once the call's `budget` visited its rows, the walk standing at the next to
 *  read. */
function rowOf(source: DrawSource, walk: Walk, from: number) {
  if (source instanceof ModelMeshSource) return source.base ? -1 : from
  const cells = source.rows?.cells
  for (; cells && walk.row < cells.length; walk.row++) {
    if (--budget.visits < 0) return undefined
    const at = cells[walk.row]
    if (at?.instance === from && !at.proxy) return walk.row
  }
  return -1
}
