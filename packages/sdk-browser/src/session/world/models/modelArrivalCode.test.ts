// A loaded model a change set brought draws whole once one row of each source it draws from as
// itself has every page resident: its own row in each source its file made — none of a variant's
// —, and among the rows of a partition's sources, a row its own cells placed that draws as itself —
// never another placement's, nor one an HLOD actor draws. The sources are walked in turn, one
// missing never stopping the asks of those after it; each call goes on from where the one before
// stopped in the walks it is handed — those of the change set that awaits the model —, a bounded
// count of rows visited and sources asked; a walk that found the model whole stays so till its set
// ends, and a set that awaits the model anew walks from the start.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PlacementRows } from '../../../placement/rows/rows.ts'
import type { SourcePages } from '../../../placement/engineSceneUpdates.ts'
import { drawnWhole, type Walks } from './modelArrivalCode.ts'
import { placeModel, placementIndex } from './loadedModel.ts'
import { ModelMeshSource } from './modelMeshSource.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import type { ModelDraws } from './models.ts'

/** A source a partition placed rows of: row `row` its cells' of placement `of[row]`, drawn as an
 *  HLOD actor when `proxied` holds it. */
const partition = (of: number[], proxied: number[] = []) => ({
  rows: {
    cells: of.map((instance, row) => {
      return { cell: 0, node: row, instance, hlod: 0, proxy: proxied.includes(row) }
    }),
  } as unknown as PlacementRows,
})

/** A source its file made, a variant's when `base`. */
const own = (base?: object) =>
  Object.assign(Object.create(ModelMeshSource.prototype) as object, {
    rows: {} as PlacementRows,
    base,
  })

/** The draws of `sources`, and an ask that records each source and row it is asked, resident as
 *  `state.resident` says of that source at the call. */
function reading(sources: { rows: PlacementRows }[]) {
  const asked: [number, number][] = [],
    state = { resident: (_source: number) => false }
  const ask = (rows: PlacementRows, row: number) => {
    const source = sources.findIndex((each) => each.rows === rows)
    asked.push([source, row])
    return state.resident(source)
  }
  const walks: Walks = new Map()
  return { draws: { draws: sources } as unknown as ModelDraws, asked, ask, state, walks }
}

test('a copy waits on one row of each source its view draws it from as itself', () => {
  const model = placeModel(loadedModel(meshLinks(1)).loaded)
  assert.equal(placementIndex(model), 1)
  const { draws, asked, ask, state, walks } = reading([
    own(),
    own({}),
    partition([0, 0, 1, 1]),
    partition([1, 0], [0]),
    partition([0]),
  ])
  assert.equal(
    drawnWhole(draws, model, walks, { sourceResident: ask }),
    false,
    'its own row missing a page',
  )
  assert.deepEqual(
    asked,
    [
      [0, 1],
      [2, 2],
    ],
    'each source asked once, a missing one never stopping the walk',
  )
  state.resident = () => true
  assert.equal(drawnWhole(draws, model, walks, { sourceResident: ask }), true)
  assert.deepEqual(
    asked.slice(2),
    [
      [0, 1],
      [2, 2],
    ],
    'asked again in turn, till all of them were found resident in a row',
  )
  assert.equal(
    drawnWhole(draws, model, walks, undefined),
    true,
    'at once on a session that cannot tell',
  )
})

test('a call visits a bounded count of rows and asks a bounded count of sources, from where the one before stopped', () => {
  const model = loadedModel(meshLinks(1)).loaded
  const others = partition([...new Array<number>(20_000).fill(1), 0])
  const visits = reading([others])
  visits.state.resident = () => true
  assert.equal(
    drawnWhole(visits.draws, model, visits.walks, { sourceResident: visits.ask }),
    false,
    'another placement’s rows read',
  )
  assert.equal(drawnWhole(visits.draws, model, visits.walks, { sourceResident: visits.ask }), true)
  assert.deepEqual(visits.asked, [[0, 20_000]])
  const asks = reading(Array.from({ length: 70 }, () => own()))
  asks.state.resident = () => true
  assert.equal(
    drawnWhole(asks.draws, model, asks.walks, { sourceResident: asks.ask }),
    false,
    '64 sources asked',
  )
  assert.equal(drawnWhole(asks.draws, model, asks.walks, { sourceResident: asks.ask }), true)
  assert.equal(asks.asked.length, 70, 'each once')
})

test('a walk a change set awaits its model anew for starts over: what an earlier wait found resident is asked again', () => {
  const model = loadedModel(meshLinks(1)).loaded
  const { draws, ask, state, walks } = reading([
    own(),
    partition([...new Array(20_000).fill(1), 0]),
  ])
  state.resident = () => true
  assert.equal(drawnWhole(draws, model, walks, { sourceResident: ask }), false, 'its cells read on')
  // Its own row's pages let go since: the walk that resumes would find the cells and stop there.
  state.resident = (source) => source === 1
  const anew: Walks = new Map()
  assert.equal(
    drawnWhole(draws, model, anew, { sourceResident: ask }),
    false,
    'its own row asked again',
  )
  assert.equal(drawnWhole(draws, model, walks, { sourceResident: ask }), true, 'the walk resumed')
})

test('a source whose missing pages were all given up for good is waited for no more, in one walk of its pages', () => {
  const model = loadedModel(meshLinks(1)).loaded
  const { draws, ask, asked, walks } = reading([own()])
  const pages = (answer: SourcePages) => ({ sourceResident: ask, sourcePages: () => answer })
  assert.equal(drawnWhole(draws, model, walks, pages('missing')), false, 'one may land')
  assert.equal(drawnWhole(draws, model, walks, pages('given-up')), true, 'none of them ever lands')
  assert.equal(drawnWhole(draws, model, walks, pages('resident')), true)
  assert.deepEqual(asked, [], 'its pages walked once, by the one call')
})

test('a walk that found its model whole is kept: the calls after it, while its set waits on others, ask nothing', () => {
  const model = loadedModel(meshLinks(1)).loaded
  const { draws, ask, asked, state, walks } = reading([own(), own()])
  state.resident = () => true
  assert.equal(drawnWhole(draws, model, walks, { sourceResident: ask }), true)
  for (let frame = 0; frame < 3; frame++)
    assert.equal(drawnWhole(draws, model, walks, { sourceResident: ask }), true, 'whole still')
  assert.equal(asked.length, 2, 'each source asked once in all')
})
