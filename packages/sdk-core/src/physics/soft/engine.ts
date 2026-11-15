/** The soft part's light door to the rest of the engine: a soft body's kind and options, which the
 *  geometry's contracts and the saved scene read, and whether a soft body is drawn from both of its
 *  sides, which the scene's batches read (`check:module-borders`). */
export { drawnTwoSided, type SoftBodyOptions, type SoftBodyType } from './soft.ts'
