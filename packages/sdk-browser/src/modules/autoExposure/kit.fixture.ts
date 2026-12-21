// The automatic exposure's kit: what the tests and fixtures outside its folder read of it beyond its
// doors (`./engine.ts`, `./meter/engine.ts`) — the measure's texts and programs, the meter's shared
// test helpers —, and its code loaded as its family loads it. No fixture of a device.
export { BASIC_SETUP_WGSL } from './basicWgsl.ts'
export { ADAPT_WGSL, MEASURE_WGSL } from './meterWgsl.ts'
export { askExposurePrograms, meterPrograms } from './meterPrograms.ts'
export {
  AT,
  NO_CURVE,
  settingsOf,
  startingExposure,
  uniformOf,
  update,
  within,
} from './meter.fixture.ts'

/** The automatic exposure's code, loaded as its family loads it (`session/host/families.ts`): its
 *  measure lent to the view's meter, for a test that drives the renderer's exposure itself. */
export const loadAutoExposureCode = () => import('./autoExposureCode.ts')
