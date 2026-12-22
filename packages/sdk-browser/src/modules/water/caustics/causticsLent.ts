// The caustics as the shadow maps' projection takes them (`modules/shadows/pagedShadow/frame/pagedShadowProject.ts`), one of the
// shadows it lays into the suns' mask: lent by the `water` family's code as it loads (`../passes/waterCode.ts`), none before.
// Always loaded: a world without water fetches none of the code.
import { waterWanted } from '../waterTargets.ts'
import type { causticContributor } from './causticsPass.ts'

type Caustics = typeof causticContributor

/** What the code lent, none before it arrived. */
let lent: Caustics | undefined

/** Lends the code's contributor: told once, by the code as its family loads it. */
export const lendWaterCaustics = (caustics: Caustics) => void (lent = caustics)

/** The caustics of the image (`causticContributor`); none while the code is absent, the view draws no water. */
export const waterCaustics: Caustics = (rt, device, cam, projection, lights) =>
  waterWanted(rt) ? lent?.(rt, device, cam, projection, lights) : undefined
