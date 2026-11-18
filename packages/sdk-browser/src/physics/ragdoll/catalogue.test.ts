import test from 'node:test'
import assert from 'node:assert/strict'
import * as published from '../../../../sdk-core/src/physics/index.ts'
import { ragdoll } from '../../api/ragdollFamily.ts'
import { families } from '../../session/host/families.ts'
import { ragdollSessions } from '../session/ragdollHook.ts'

test("ragdoll.catalogue holds the package's very values, and loading it loads no ragdoll's code", async () => {
  const catalogue = await ragdoll.catalogue()
  assert.equal(await ragdoll.catalogue(), catalogue, 'the same object at every call')
  const values = Object.entries(catalogue)
  // The behaviours 11, the tuning 9, the spec 9, the acts 2, the staging 2.
  assert.equal(values.length, 33)
  const exports = new Map<string, unknown>(Object.entries(published))
  const same = values.filter(([name, value]) => value !== undefined && exports.get(name) === value)
  assert.equal(same.length, 33, 'each the object the synchronous export of its name is')
  assert.equal(families.ragdoll.arrived, false, 'the ragdoll family not fetched')
  assert.equal(ragdollSessions.make, null, 'no physics session told how its ragdolls are made')
})
