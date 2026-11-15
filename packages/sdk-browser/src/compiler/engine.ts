/**
 * The browser compiler's light door to the rest of the engine: the compiler module's gate on a
 * ragdoll's fit — its refusal before the ragdolls' family is asked (`refuseFitOff`, read by the
 * page's `ragdoll`), and the compiler's code for the fit, refused again as it arrives
 * (`compilerForFit`, read by the fit) —, and the types of the sources and the run's options a fit
 * takes. The compiler's run loads behind the code families (`browserCompiler`, `pageCompile.ts`)
 * and its workers' entries (`check:module-borders`).
 */
export type { BrowserListOptions, BrowserSource } from './browserCompile.ts'
export { compilerForFit, refuseFitOff } from './fitGate.ts'
