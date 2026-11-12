// Every row of the catalogue an act or a group of the tuning starts, or that sets a group of the
// tuning first (`tuned`), is proven, in one family's table of proofs
// (`ragdollBehaviourProof.fixture.ts`, `ragdollBehaviourProofsTables.fixture.ts`); each table is
// run by its family's test.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RAGDOLL_BEHAVIOURS,
  type RagdollBehaviour,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { TABLES } from './ragdollBehaviourProofsTables.fixture.ts'

test('every row an act or a group of the tuning starts, or that sets a group first, has its proof, in one table', () => {
  const proven = TABLES.flatMap((table) => Object.keys(table))
  const owed = (RAGDOLL_BEHAVIOURS as readonly RagdollBehaviour[]).filter(
    ({ trigger: { kind }, tuned }) => kind === 'act' || kind === 'tuning' || tuned !== undefined,
  )
  assert.deepEqual(
    owed.map((row) => row.id).filter((id) => !proven.includes(id)),
    [],
  )
  assert.deepEqual(
    proven.filter((id, k) => proven.indexOf(id) !== k),
    [],
    'a row proven in two tables',
  )
})
