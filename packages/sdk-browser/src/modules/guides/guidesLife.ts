import type { GuidesLife } from '../../session/world/worldModules.ts'
import { guidesGate, type GuideSet } from './guideSet.ts'

/**
 * The life of a world's guides (`GuidesLife`), which the guides module's hooks switch: the gate of
 * its set written as the module's parts leave it (`GuidesGate.switch`) — its guides drawn while the
 * module runs, the transform controls' bodies made while its part `transform` does —, and `release`
 * told once the guides are drawn no more, which gives back what the open session holds of them —
 * and told again as a session opens while they are drawn no more: the turn off found none.
 * The guides and the controls stay as the page made them: drawn again, as they stand then, when the
 * module starts.
 */
export function createGuidesLife(guides: GuideSet, release: () => void): GuidesLife {
  const gate = guidesGate(guides)!
  return {
    switch(parts) {
      const was = gate.drawn
      gate.switch(parts !== undefined, parts !== undefined && parts.transform !== false)
      if (was && !gate.drawn) release()
    },
    opened() {
      if (!gate.drawn) release()
    },
  }
}
