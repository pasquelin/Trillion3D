// What one placement wears in its model's slots: its dress's version moves with every change its
// world hears, a slot dressed or a worn material written, and no write once it is heard no more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { PlacementMaterials } from './modelMaterials.ts'

test("a placement's dress counts each change its world hears", () => {
  let told = 0
  const dress = new PlacementMaterials(() => told++)
  const worn = material.meshStandard({})
  dress.hear(true)
  dress.set(0, worn)
  assert.equal(dress.version, 1)
  worn.transparent = true
  assert.equal(dress.version, 2, 'a worn material written in place')
  assert.equal(told, 2)
  dress.hear(false)
  worn.alphaTest = 0.5
  assert.equal(dress.version, 2, 'heard no more')
  dress.set(0, null)
  assert.equal(dress.version, 3)
})
