/**
 * The charts (`chart.ts`), in the order the site's Debug section shows them: the site reads this
 * array, never the folder. A chart added is listed here. Beside them, what a chart's page hands its
 * chart with the engine's families and only a page can do (`serveFiles`, `ChartEngine`).
 */
import type { Chart } from './chart.ts'
import { bounceRooms } from './bounce-rooms.ts'
import { cadence } from './cadence.ts'
import { car } from './car.ts'
import { colourBounceCar } from './colour-bounce-car.ts'
import { colourBounceLamps } from './colour-bounce-lamps.ts'
import { colourBounceRoom } from './colour-bounce-room.ts'
import { colourBounceSunlitPanel } from './colour-bounce-sunlit-panel.ts'
import { contactShadow } from './contact-shadow.ts'
import { cube } from './cube.ts'
import { denseGeometry } from './dense-geometry.ts'
import { farDistrict } from './far-district.ts'
import { fineDetail } from './fine-detail.ts'
import { fogShafts } from './fog-shafts.ts'
import { glassStack } from './glass-stack.ts'
import { indirectLight } from './indirect-light.ts'
import { manyLights } from './many-lights.ts'
import { materialWall } from './material-wall.ts'
import { mirrorReflection } from './mirror-reflection.ts'
import { reflectionHall } from './reflection-hall.ts'
import { roughReflection } from './rough-reflection.ts'
import { shadowCache } from './shadow-cache.ts'
import { shadowYard } from './shadow-yard.ts'
import { temporalResolve } from './temporal-resolve.ts'

export { serveFiles } from '../servedFiles.ts'

export const CHARTS: readonly Chart[] = [
  car,
  colourBounceRoom,
  colourBounceSunlitPanel,
  colourBounceLamps,
  colourBounceCar,
  temporalResolve,
  cadence,
  cube,
  indirectLight,
  contactShadow,
  shadowCache,
  mirrorReflection,
  roughReflection,
  reflectionHall,
  shadowYard,
  manyLights,
  denseGeometry,
  farDistrict,
  bounceRooms,
  fineDetail,
  materialWall,
  glassStack,
  fogShafts,
]
