// The types `prepare`'s options, its events and its result name — every setting a job takes, the
// wire forms an expert HLOD layer is written in, the progress it reports and what it returns —,
// in one list both compiling entries export: the Node one (`prepare`, `listNodes`) and the
// browser's (`prepareInBrowser`, `listNodesInBrowser`), whose options are `prepare`'s.
export type {
  CompilationResult,
  CompilerEvent,
  CompilerWarning,
  PrepareOptions,
  ProgressPointer,
  ReusedFolder,
  TablesWarning,
} from './compilerJob.ts'
export type { HlodExpert, HlodOptions, HlodSimple } from './hlodOptions.ts'
export type { HlodExpertOf, HlodLayer, HlodSimpleOf } from './hlodLayerAbi.ts'
export type { HlodMatchOf } from './hlodAbi.ts'
export type { HlodApproximation, HlodSimplifySettings } from './hlodApproximationAbi.ts'
export type {
  HlodBuiltMeshWire,
  HlodMeshBuildWire,
  MeshAssemblySettingsWire,
  MeshBuildSettingsWire,
  MeshCardsSettingsWire,
  MeshInputSettingsWire,
  MeshVoxelSettingsWire,
} from './meshBuildAbi.ts'
export type {
  DisplacementMapWire,
  MeshDisplacementBakeSettingsWire,
} from './displacementBakeAbi.ts'
export type { MeshDistanceFieldSettingsWire } from './distanceFieldAbi.ts'
export type {
  LightmapBakeOption,
  LightmapBakeSky,
  LightmapBakeVolume,
  LightmapBakeWire,
} from './lightmapBakeAbi.ts'
export type { GraphMaterial, GraphTextureFile, GraphWrap } from './graphBakeAbi.ts'
export type {
  MaterialSettings,
  MaterialsOption,
  ResponsiveOption,
  ResponsiveSetting,
} from './materialOptions.ts'
export type { MeshBuildOption, MeshBuildRule, MeshBuildSettings } from './meshBuildOptions.ts'
export type { NameMatch, NamePattern } from './nameMatch.ts'
export type {
  ObjectRule,
  ObjectSettings,
  ObjectSettingsOption,
  SkinnedInstanceOption,
  SkinnedInstanceSettings,
} from './objectOptions.ts'
export type {
  PartitionGridEntry,
  PartitionGridOption,
  PartitionGridSettings,
  PartitionGridsOption,
  PartitionHlodGrid,
  PartitionHlodLayerGrid,
} from './partitionGridOptions.ts'
export type { PartitionSchemeOption } from './partitionOptions.ts'
export type { RagdollOption, RagdollWire } from './ragdollAbi.ts'
export type { VoxelizeOption } from './voxelizeOptions.ts'
