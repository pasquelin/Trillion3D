// #1521: compiled models added to a world's scene while its session runs — a second model, one
// whose coplanar layers the session was opened without, a crowd cut in cells a partition reads by
// distance — join the session in place (`world/models/modelJoin.ts`): the session is not opened
// again, and its image is the image of a world opened on all of them, within the bounds of the noise
// its feedback leaves (`appendCases.ts`). A model that
// leaves the scene is parked, and drawn again where the scene takes it back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import { appendCases, assertApart, type Apart } from './appendCases.ts'

appendCases('appendModelsPage.ts', 'appendModels', [
  ['a second model', 'run'],
  ['a model with coplanar layers the session has no slots for', 'runLayers'],
  ['two models, one after the other', 'runTwo'],
  ['a model in a session that draws meshes alone', 'runFirst'],
  ['a model a stream unit holds', 'runSmall'],
  ['a model cut in cells, beside a model', 'runPartitioned'],
  ['a model cut in cells, in a session that draws meshes alone', 'runPartitionedFirst'],
])

interface RemovedResult extends PageProofResult {
  full?: string
  without?: string
  sessions?: number[]
  apart?: { bare: Apart; back: Apart; gone: Apart }
}

test('a model the scene loses is parked, drawn again where the scene takes it back, one session', async () => {
  const result = (await soundPageProof(
    resolve(import.meta.dirname, 'appendModelsPage.ts'),
    'appendModels',
    'runRemoved',
  )) as RemovedResult
  assert.notEqual(result.without, result.full, 'the crowd left the image')
  // The image is that of a world without it, and the crowd is drawn again as it was: each within
  // the bounds of the noise its feedback leaves.
  assertApart(result.apart?.bare)
  assertApart(result.apart?.back)
  assert.throws(() => assertApart(result.apart?.gone), 'the crowd leaving lies beyond the bounds')
  assert.deepEqual(result.sessions, [1, 1], 'the session was never opened again')
})

test('a model with its world DAG joins the session in place: its far cells are drawn by the DAG, as a fresh open draws them', async () => {
  const result = (await soundPageProof(
    resolve(import.meta.dirname, 'appendModelsPage.ts'),
    'appendModels',
    'runWorldDag',
  )) as PageProofResult & {
    apart?: Apart
    gone?: Apart
    sessions: number[]
    clusters: number[]
  }
  assert.deepEqual(result.sessions, [1, 1], 'the session was never opened again')
  // The image is the fresh open's within the bounds of the noise its feedback leaves, and the crowd
  // lies beyond them: a joined session that did not draw it, or in another place, would not pass.
  assertApart(result.apart)
  assert.throws(() => assertApart(result.gone), 'the crowd joining lies beyond the bounds')
  // Its objects lie past their range: the world DAG alone draws it. Two thousand four hundred
  // objects drawn each by its own clusters would be at least that many.
  for (const drawn of result.clusters) assert.ok(drawn < 2400, `${result.clusters} clusters`)
})
