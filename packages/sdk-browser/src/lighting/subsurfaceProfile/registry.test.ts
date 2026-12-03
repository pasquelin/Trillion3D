// The subsurface profiles a page names hold rows while their materials wear them: a page that names
// profile after profile keeps the rows its materials wear, never one for each profile it ever named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { holdSubsurfaceProfile, registeredSubsurfaceProfiles } from './registry.ts'

/** A material's record: what it gives back when it is disposed. */
const record = () => ({ released: new Set<() => void>() })
const dispose = (owner: ReturnType<typeof record>) => owner.released.forEach((hook) => hook())

test('a material dragged across 300 profiles holds one row at a time, and none once disposed', () => {
  const slider = record()
  try {
    let row = 0
    for (let step = 0; step < 300; step++)
      row = holdSubsurfaceProfile(slider, { meanFreePathDistance: 0.1 + step / 1000 })
    assert.ok(row > 0)
    const held = registeredSubsurfaceProfiles().profiles
    assert.ok(held.length <= 2, `the rows it holds, not every profile it named: ${held.length}`)
  } finally {
    dispose(slider)
  }
  assert.equal(registeredSubsurfaceProfiles().profiles.length, 0, 'disposed: the table is empty')
})

test('two materials on one profile share its row, which lasts while either wears it', () => {
  const [a, b, c] = [record(), record(), record()]
  try {
    const skin = { meanFreePathDistance: 0.42 }
    const row = holdSubsurfaceProfile(a, skin)
    assert.equal(holdSubsurfaceProfile(b, skin), row)
    dispose(a)
    assert.equal(registeredSubsurfaceProfiles().profiles.length, row, 'still worn by the other')
    assert.equal(holdSubsurfaceProfile(c, { meanFreePathDistance: 0.43 }), row + 1)
    dispose(b)
    assert.equal(holdSubsurfaceProfile(a, undefined), 0, 'no profile: the default skin')
  } finally {
    // Every record given back: the table the next tests read holds none of them.
    for (const owner of [a, b, c]) dispose(owner)
  }
})

test("a record's hook run twice gives its row back once: the other wearer keeps it", () => {
  const [a, b, c] = [record(), record(), record()]
  try {
    const skin = { meanFreePathDistance: 0.44 }
    const row = holdSubsurfaceProfile(a, skin)
    holdSubsurfaceProfile(b, skin)
    dispose(a)
    dispose(a)
    assert.equal(registeredSubsurfaceProfiles().profiles[row - 1].meanFreePathDistance, 0.44)
    assert.equal(holdSubsurfaceProfile(c, skin), row, 'still the row of the one wearing it')
  } finally {
    for (const owner of [a, b, c]) dispose(owner)
  }
})

test("a record the page lets go of, never disposed — a closed world's —, gives its row back as it is collected", async () => {
  // Whichever row it takes — the other tests' records let go free theirs as they are collected.
  const row = (() => holdSubsurfaceProfile(record(), { meanFreePathDistance: 0.47 }))()
  const worn = () => registeredSubsurfaceProfiles().profiles[row - 1]?.meanFreePathDistance
  assert.equal(worn(), 0.47)
  assert.ok(await collectUntil(() => worn() !== 0.47, 20, 5), 'its row freed')
})
