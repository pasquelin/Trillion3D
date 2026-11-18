import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { advanceMixers } from '../../../../sdk-core/src/world/animation/index.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { getUpClipsOf, heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { madeIn } from './ragdollWords.fixture.ts'

/** An active ragdoll made on the page, its get-up at 1 by clips of `seconds`, its bodies at rest 2 m
 *  along z from the animation — how its bodies lie before it is told fallen, `lying` setting them
 *  when given —: it rises at the next frame. `frame()` advances its clips first. */
export function lyingActive(seconds = 0.1, lying?: (ragdoll: Ragdoll) => void) {
  const page = ragdollPage()
  const placed = page.place()
  const { ragdoll } = placed
  const told = heard(ragdoll)
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.getUpClips = getUpClipsOf(seconds)
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  lying?.(ragdoll)
  page.tick(id, ragdoll, RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.rested, [0, 0, 2])
  const frame = () => {
    advanceMixers(page.scene, PHYSICS_STEP)
    page.frame()
  }
  return { page, told, frame, ...placed }
}
