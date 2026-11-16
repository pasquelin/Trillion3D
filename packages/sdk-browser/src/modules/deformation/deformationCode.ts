// WebGPU deformation's code, a family on demand (`../../session/host/families.ts`): the compute
// stage that skins, morphs and moves `mesh.waves` and the bank pass that poses the animation banks'
// tracks before it (`compute.ts`, their WGSL), its per-image records and tracks (`webgpuFrame.ts`)
// and encoding — the bank pass and the float-pool blocks before the cut, the visible clusters and
// the shadow casters after their decode, the transparent clusters before their draw —, and the
// float-pool blocks' rows, and the stop of its module under an open session (`rest.ts`) — one
// module, so that the CDN bundle makes one chunk of it. A session that deforms awaits it at prepare
// (`prepare.ts`), and asks the stage's pipelines as soon as its need is known (`stages.ts`). The
// records and tracks a session keeps (`session.ts`, `bankTracks.ts`) stay in the core.
export { createDeformationCompute } from './compute.ts'
export { deformationStagesAhead, forgetDeformationStages } from './stages.ts'
export { updateWebgpuDeformation } from './webgpuFrame.ts'
export {
  encodeDeformation,
  encodeDeformedCasters,
  encodeDeformedClusters,
  encodeDeformedEntries,
} from './encode.ts'
export { pooledDeformationRows } from './pooledRows.ts'
export { restDeformation } from './rest.ts'
