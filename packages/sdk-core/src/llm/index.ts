// The LLM kit, the public subpath `trillion3d/llm`: tool definitions and prompts for agents.
export * from './types.ts'
export type { SettingUnit } from './fieldUnits.ts'
export { EXPLORER_OPTIONS_SCHEMA, WORLD_OPTIONS_SCHEMA } from './explorerOptionsSchema.ts'
export { COMPILER_OPTIONS_SCHEMA } from './compilerOptionsSchema.ts'
export { SKY_SCHEMA } from './skySchema.ts'
export { BLOOM_SCHEMA } from './bloomSchema.ts'
export { RAGDOLL_SCHEMA } from './ragdollSchema.ts'
export { RAGDOLL_TUNING_DOCS } from './ragdollTuningDocs.ts'
export { ARM_CAMERA_SCHEMA } from './armCameraSchema.ts'
export { checkRagdollAsset, type RagdollProblem } from '../physics/llm.ts'
// The ragdoll catalogue's tables, out of the main entry (`../physics/index.ts`): what a page
// downloads before its first image holds none. A page that runs a ragdoll reads them through
// `ragdoll.catalogue()`, the very same objects.
export {
  defaultTuning,
  patchTuning,
  RAGDOLL_ACTS,
  RAGDOLL_BEHAVIOURS,
  RAGDOLL_PROPORTIONS,
  RAGDOLL_REFERENCE_BODY,
  RAGDOLL_STAGING,
  RAGDOLL_TUNING,
  RAGDOLL_TUNING_NAMES,
  ragdollBehaviour,
  scaledTuning,
  stagingValues,
  tuningScale,
  tuningSpec,
} from '../physics/llm.ts'
export { FILM_CAMERA_SCHEMA, SEQUENCE_SCHEMA } from './sequenceSchema.ts'
export { PARTICLE_EMITTER_SCHEMA } from './particleEmitterSchema.ts'
export { WORLD_SETTINGS_SCHEMA, type WorldSettingSchema } from './worldSettingsSchema.ts'
export {
  CAMERA_POST_PROCESS_SCHEMA,
  type CameraPostProcessFieldSchema,
} from './cameraPostProcessSchema.ts'
export {
  MATERIAL_GRAPH_SCHEMA,
  type MaterialGraphSchema,
  type MaterialNodeSchema,
  type MaterialOutputSchema,
} from './materialGraphSchema.ts'
export { STRUCTURED_FIELDS_SCHEMA } from './structuredFieldsSchema.ts'
export { OBJECT_DEFAULTS_SCHEMA } from './objectDefaultsSchema.ts'
export { MATERIAL_READS } from './materialReads.ts'
export { materialBlend, type MaterialBlend, type MaterialBlendState } from './materialBlend.ts'
export { WORLD_OPTION_PLACES, type WorldOptionPlace } from './worldOptionPlaces.ts'
export { TRILLION3D_RUNTIME_TOOLS } from './runtimeToolsSchema.ts'
export {
  getTrillion3dTools,
  toAnthropicTool,
  toGeminiTool,
  toMcpTool,
  toOpenAiTool,
} from './toolDefinitions.ts'
export { TRILLION3D_SYSTEM_PROMPT, getTrillion3dLlmPrompt } from './systemPrompt.ts'
