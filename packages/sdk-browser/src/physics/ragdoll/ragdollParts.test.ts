import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { PartControl } from './ragdollParts.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

// An asset read from a file has JSON's types (`RagdollPart`); the parts a ragdoll hands the page
// come from one its check passed, and name their role and side by the check's own types.
test('a part control names its part’s role and side as the checked asset holds them, typed so', () => {
  const owner = {
    ...{ _strengths: new Float32Array(1), _blends: new Float32Array(1), _engines: null, parts: [] },
    _asked() {},
  }
  const part = { bone: 3, role: 'thigh', side: -1 } as RagdollPart
  // Read as the page holds it: through the public type of a part's controls.
  const control: RagdollPartControl = new PartControl(owner, 0, part)
  const role: RagdollRole = control.role
  const side: -1 | 0 | 1 = control.side
  assert.deepEqual([control.bone, role, side], [3, 'thigh', -1])
})

test('a part held over an asset swapped: its rank still on its bone, it works; else a RangeError, no other part touched', () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  const [pelvis, head, arm] = [ragdoll.part('pelvis'), ragdoll.part('head'), ragdoll.part(4)]
  // The head goes: the parts after it move up one rank.
  const gone = head.index,
    rank = (k: number) => (k > gone ? k - 1 : k)
  const parts = asset.parts
    .filter((_, k) => k !== gone)
    .map((p) => ({ ...p, parent: p.parent < 0 ? -1 : rank(p.parent) }))
  ragdoll.setAsset({ parts })
  page.frame()
  pelvis.strength = 3
  assert.equal(ragdoll.parts[0].strength, 3, 'its rank on its bone: it works')
  assert.throws(() => (head.strength = 2), /part 3 on bone 3 is gone.*setAsset/)
  assert.throws(() => (arm.blend = 0.5), RangeError)
  assert.throws(() => arm.strength, RangeError)
  assert.throws(() => ragdoll.below(arm), RangeError)
  assert.equal(arm._engine, -1, 'a joint on it holds no body')
  assert.deepEqual(
    ragdoll.parts.slice(1).map((p) => [p.strength, p.blend]),
    ragdoll.parts.slice(1).map(() => [1, 1]),
    'no other part touched',
  )
})

test('a part held over an asset swapped, its bone at its rank, is the new part: it moves with its body (no module)', () => {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  ragdoll.mode = 'limp'
  page.frame()
  page.writer.take()
  const held = ragdoll.part('lowerArm', 1)
  ragdoll.setAsset(asset)
  page.frame()
  const id = ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  assert.equal(ragdoll.part('lowerArm', 1), held, 'the very part')
  const z = held.position.z
  page.tick(id, ragdoll, 0, [0, 0, 1])
  page.frame()
  assert.ok(Math.abs(held.position.z - z - 1) < 1e-6, `moved with its body to z ${held.position.z}`)
})
