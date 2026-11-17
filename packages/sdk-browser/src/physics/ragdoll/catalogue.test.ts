import test from 'node:test'
import assert from 'node:assert/strict'
import * as kit from '../../../../sdk-core/src/llm/index.ts'
import * as published from '../../../../sdk-core/src/physics/index.ts'
import { ragdoll } from '../../api/ragdollFamily.ts'
import { families } from '../../session/host/families.ts'
import { ragdollSessions } from '../session/ragdollHook.ts'

test("ragdoll.catalogue holds the package's very values, its tables the LLM kit's alone, and loading it loads no ragdoll's code", async () => {
  const catalogue = await ragdoll.catalogue()
  assert.equal(await ragdoll.catalogue(), catalogue, 'the same object at every call')
  const values = Object.entries(catalogue)
  // The behaviours 11, the tuning 9, the spec 9, the acts 2, the staging 2.
  assert.equal(values.length, 33)
  // The closed lists are the main entry's (`physics/index.ts`), the tables the LLM kit's alone
  // (`trillion3d/llm`): the core a page downloads before its first image holds none of them.
  const main = new Map<string, unknown>(Object.entries(published))
  const exports = new Map<string, unknown>([...Object.entries(kit), ...main])
  const same = values.filter(([name, value]) => value !== undefined && exports.get(name) === value)
  assert.equal(same.length, 33, 'each the object the synchronous export of its name is')
  for (const table of ['RAGDOLL_BEHAVIOURS', 'RAGDOLL_ACTS', 'RAGDOLL_TUNING', 'RAGDOLL_STAGING'])
    assert.equal(main.has(table), false, `${table} is no export of the main entry`)
  assert.equal(families.ragdoll.arrived, false, 'the ragdoll family not fetched')
  assert.equal(ragdollSessions.make, null, 'no physics session told how its ragdolls are made')
})
