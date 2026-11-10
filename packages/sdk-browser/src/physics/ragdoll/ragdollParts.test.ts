import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { PartControl } from './ragdollParts.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'

// An asset read from a file has JSON's types (`RagdollPart`); the parts a ragdoll hands the page
// come from one its check passed, and name their role and side by the check's own types.
test('a part control names its part’s role and side as the checked asset holds them, typed so', () => {
  const owner = { _strengths: new Float32Array(1), _blends: new Float32Array(1), _asked() {} }
  const part = { bone: 3, role: 'thigh', side: -1 } as RagdollPart
  // Read as the page holds it: through the public type of a part's controls.
  const control: RagdollPartControl = new PartControl(owner, 0, part)
  const role: RagdollRole = control.role
  const side: -1 | 0 | 1 = control.side
  assert.deepEqual([control.bone, role, side], [3, 'thigh', -1])
})
