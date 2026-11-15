/** The ragdoll part's light door to the rest of the engine, in the core: a ragdoll asset, its parts
 *  and joints, which the scene's tables, the models and the compiler read, the asset's check, which
 *  the scene's tables run as they read one, and the problem it names (`check:module-borders`). */
export type { RagdollAsset, RagdollJoint, RagdollPart } from './ragdollAsset.ts'
export { assertRagdollAsset, type RagdollProblem } from './ragdollCheck.ts'
