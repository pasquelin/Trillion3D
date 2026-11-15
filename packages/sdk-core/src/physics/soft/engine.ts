/** The soft part's light door to the rest of the engine: a soft body's kind and options, which the
 *  geometry's contracts and the saved scene read, whether a soft body is drawn from both of its
 *  sides, which the scene's batches read, and the soft bodies' step constants and buffer words,
 *  which the build's generators print into the module's header and the cook's rules
 *  (`check:module-borders`). */
export {
  drawnTwoSided,
  SOFT_MAX_SWELL,
  SOFT_SUBSTEPS,
  type SoftBodyOptions,
  type SoftBodyType,
} from './soft.ts'
export { SOFT_STATE_WORDS, SOFT_VERTEX_WORDS, SOFT_WORDS } from './softLayout.ts'
