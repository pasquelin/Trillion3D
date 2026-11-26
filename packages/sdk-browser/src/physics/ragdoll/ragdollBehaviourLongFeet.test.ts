// Each row the catalogue shows by `STEP`, a shove on the trunk that promises a step on level ground
// that holds its soles, pushes the body by its own measure (`ragdollBehaviours.ts` STEP, a tip:
// `ragdollPerform.ts` tipOf): its capture point carried a set share of its leg past its soles'
// front, whatever the length of its feet. Realism: a person shoved as the row says takes a step,
// on short feet or long; a shove of a set speed carries a body standing on its calves' ends past
// them, and leaves one on long feet within its soles, held there by its ankles with no step.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { seen } from './ragdollBehaviourStand.fixture.ts'
import { FOOT } from './ragdollFeet.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far each long foot's toes stand ahead of its ankle, metres: well past a person's
 *  (`FOOT.toes`), so far that a shove that steps the body standing on its calves' ends leaves its
 *  capture point within these soles. */
const TOES = 0.3

/** `asset` on long feet: the humanoid on a person's feet (`shod`), each foot's toes `TOES` ahead of
 *  its ankle, its heel, rounding and mass a person's (`FOOT`), its capsule lying flat under its
 *  ankle along its front. */
function longFeet(asset: RagdollAsset): RagdollAsset {
  const { heel, radius } = FOOT
  const parts = shod(asset).parts.map((part) => {
    if (part.role !== 'foot') return part
    const [right, up] = part.center
    const center = [right, up, (heel - TOES) / 2]
    return { ...part, center, halfHeight: (heel + TOES) / 2 - radius }
  })
  return { parts }
}

/** The rows the catalogue shows by `STEP`. */
const STEP_ROWS: readonly Parameters<Ragdoll['perform']>[0][] = [
  'balance',
  'balanceSettings',
  'balanceReset',
  'tripLow',
]

for (const id of STEP_ROWS)
  test(`shown as the ${id} row says, a body on long feet stumbles, then stands`, async () => {
    // The row's push carries its capture point past its soles' front, as far as it carries any
    // body's: a step catches it, and it stands on its long feet again.
    const { ragdoll, told } = await seen(id, {}, undefined, { asset: longFeet })
    const said = told.join(', ') || 'nothing'
    assert.ok(told.includes('stumbled'), `it stepped (told ${said})`)
    assert.ok(!told.includes('lostBalance'), `its balance kept (told ${said})`)
    assert.ok(ragdoll.is('standing'), `it stands (told ${said})`)
  })
