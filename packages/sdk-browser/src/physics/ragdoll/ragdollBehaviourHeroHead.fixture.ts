/**
 * The site's hero's head on the test humanoid, as the wall's tests give it (`ragdollActs.h` law
 * 13, `ragdollScenery.ts` `Scenery.reach`): a ball about its head's centre, as big as each test
 * names it for its leg (`heroHead`); and the slide's row staged on the body whose head reaches as
 * far behind its pelvis's back as the hero's, thrown back against its wall as hard as the hero was
 * seen thrown (`thrownBack`). Lengths in metres, speeds in metres a second; its front -z, the
 * wall's face across z.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  ragdollBehaviour,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, HUMANOID, withPerson } from './ragdollBehaviour.fixture.ts'
import { staged, wallFace } from './ragdollBehaviourStand.fixture.ts'

/** The site's hero's leg and its head's and its pelvis's radii, m: its head a ball about a centre
 *  over its pelvis's, reaching that far behind it. */
export const HERO = { leg: 0.782, head: 0.281, pelvis: 0.121 }

/** How far behind its pelvis's back the head of `thrownBack`'s body reaches, for its leg, as the
 *  hero's, m: 0.16 m on the hero's 0.782 m leg, 0.184 m on the test humanoid's 0.9 m — a ball of
 *  0.304 m about its head's centre, its pelvis's radius with it. */
const BEHIND = ((HERO.head - HERO.pelvis) / HERO.leg) * HUMANOID.leg
/** Thrown back as the hero was: 3 m/s, in its legs a second. */
const THROWN: RagdollStimulus = { kind: 'shove', toward: 'back', speed: 3 / HERO.leg }

/** `asset` with a person's joints and its head a ball of `radius` about its head's centre. */
export function heroHead(asset: RagdollAsset, radius: number): RagdollAsset {
  const parts = asset.parts.map((part) =>
    part.role === 'head' ? { ...part, radius, halfHeight: 0 } : part,
  )
  return withPerson({ ...asset, parts })
}

/** `asset` with a person's joints and its head reaching `BEHIND` past its pelvis's back. */
function headBehind(asset: RagdollAsset): RagdollAsset {
  const pelvis = asset.parts.find((part) => part.role === 'pelvis')
  return heroHead(asset, (pelvis?.radius ?? 0) + BEHIND)
}

/** The slide's row staged on the test humanoid, its head reaching `BEHIND` past its pelvis's back
 *  (`headBehind`), then shown thrown back (`THROWN`): its row, world and body; how far part `k`'s
 *  surface stands off its wall (`wallFace`) — within `touch`, its touch gap, on it —; and the
 *  wall's side. */
export async function thrownBack() {
  const row = ragdollBehaviour('wallSlide')
  const { world, ragdoll } = await staged(row, headBehind)
  const { face, side } = wallFace(world)
  const off = (k: number) => (centreOf(ragdoll, k).z - face) * side - ragdoll.asset.parts[k].radius
  const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  ragdoll.show('wallSlide', { weight: 1 }, THROWN)
  return { row, world, ragdoll, off, touch, side }
}
