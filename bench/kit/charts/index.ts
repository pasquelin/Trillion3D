/**
 * The charts (`chart.ts`), in the order the site's Debug section shows them: the site reads this
 * array, never the folder. A chart added is listed here.
 */
import type { Chart } from './chart.ts'
import { cadence } from './cadence.ts'
import { car } from './car.ts'
import { colourBounce } from './colour-bounce.ts'
import { contactShadow } from './contact-shadow.ts'
import { cube } from './cube.ts'
import { indirectLight } from './indirect-light.ts'
import { mirrorReflection } from './mirror-reflection.ts'
import { roughReflection } from './rough-reflection.ts'
import { shadowCache } from './shadow-cache.ts'
import { temporalResolve } from './temporal-resolve.ts'

export const CHARTS: readonly Chart[] = [
  car,
  colourBounce,
  temporalResolve,
  cadence,
  cube,
  indirectLight,
  contactShadow,
  shadowCache,
  mirrorReflection,
  roughReflection,
]
