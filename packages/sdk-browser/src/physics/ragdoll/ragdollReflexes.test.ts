import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_REFLEXES } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { ReflexControl } from './ragdollReflexes.ts'
import type { RagdollReflexes } from './ragdollTypes.ts'

test("reflexes set whole take their own names alone: an object's inherited one is refused, none set", () => {
  let asked = 0
  const reflexes = new ReflexControl(() => asked++)
  for (const name of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
    const values = { balance: 0.5, [name]: 0.5 } as unknown as Partial<RagdollReflexes>
    assert.throws(() => reflexes.assign(values), new RegExp(`no reflex ${name}`))
  }
  assert.equal(reflexes.balance, RAGDOLL_REFLEXES.balance.default, 'nothing set')
  assert.equal(asked, 0, 'nothing asked')
  reflexes.assign({ balance: 0.5, writhe: 0 })
  assert.deepEqual([reflexes.balance, reflexes.writhe, asked], [0.5, 0, 1])
})
