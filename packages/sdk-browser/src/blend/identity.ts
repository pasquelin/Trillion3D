import {
  blendBindEntries,
  type BlendBindResources,
  type BlendLighting,
} from '../gpu/bind/blendBindEntries.ts'
import { createWebgpuBindIdentity, type WebgpuBindIdentity } from '../gpu/bind/bindIdentity.ts'
import { viewKey } from '../frame/backend/state/viewKey.ts'
import { liveResources } from '../gpu/bind/liveEntries.ts'
import { liveGraphFrame } from '../frame/render/graphFrame.ts'
import { BLEND_VIEW_SIZE } from './viewLayout.ts'
import type { ObjectShadowAtlasRead } from '../gpu/core/objectShadowRead.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { holdsShadowEdges } from './groupLayouts.ts'

/** The groups of the transparents in one view: what they currently name, the group every item shares and the one of the display-filtered
 *  pipelines (their layout is another where `blendGroupLayouts` says so), each by identity slot. */
export type BlendViewGroups = {
  identity: WebgpuBindIdentity
  sharedGroups: (GPUBindGroup | undefined)[]
  filteredGroups: (GPUBindGroup | undefined)[]
  /** The same group on the layouts of the water's shading and composite, which hold the part of it each reads (`waterBlendGroup`). */
  waterGroups: { shade: (GPUBindGroup | undefined)[]; composite: (GPUBindGroup | undefined)[] }
  /** How the programs the entries were listed for read their object's shadow: the list is made again when the programs in place read it otherwise (`followBlendWorld`). */
  read?: ObjectShadowAtlasRead
  /** Whether the layout the entries were listed for holds the shadow pool's edge bounds (`holdsShadowEdges`): likewise. */
  edges?: boolean
}

/** @internal The identities each view holds. */
export const BLEND_IDENTITY_DEPTH = 4

/** The groups of the view being drawn (`viewKey`). Four identities are held (`BLEND_IDENTITY_DEPTH`), each with its groups: the shadow maps' tables a lit pass binds are
 *  double-buffered, their frames take turns, and the sky surfaces' groups (stand-ins for what the image makes later, `bindSkySurfaces`)
 *  are one more of each. */
export function blendGroupsOf(rt: WebgpuPagesRuntime) {
  const key = viewKey(rt.gpu),
    { viewGroups } = rt.blendState
  let groups = viewGroups.get(key)
  if (!groups)
    viewGroups.set(
      key,
      (groups = {
        identity: createWebgpuBindIdentity(BLEND_IDENTITY_DEPTH),
        sharedGroups: [],
        filteredGroups: [],
        waterGroups: { shade: [], composite: [] },
        edges: false,
      }),
    )
  return groups
}

/** One resource contract for construction and invalidation, with owners read lazily: the page
 *  cache and the float pool every item reads. */
export function blendEntries(rt: WebgpuPagesRuntime) {
  return blendBindEntries(
    liveResources<BlendBindResources>({
      indices: () => rt.gpu.cache?.buffer,
      positions: () => rt.vis.concatPos,
      uvs: () => rt.vis.concatUv,
      uniform: () => rt.blendState.viewBuffer,
      uniformSize: () => BLEND_VIEW_SIZE,
      items: () => rt.blendState.itemBuffer,
      textures: () => rt.vis.textures,
      sampler: () => rt.vis.mapsSampler,
      normals: () => rt.vis.concatNrm,
      planInstances: () => rt.blendState.expandedBuffer ?? rt.gpu.zeroUv,
      clusterSpans: () => rt.blendState.compaction?.spanBuffer ?? rt.gpu.zeroUv,
      directLights: () => rt.blendState.lighting?.directLights,
      shadowData: () => rt.blendState.lighting?.shadowData,
      shadowAtlas: () => rt.blendState.lighting?.shadowAtlas,
      shadowSampler: () => rt.blendState.lighting?.shadowSampler,
      shadowPool: () => rt.blendState.lighting?.shadowPool,
      shadowView: () => rt.blendState.lighting?.shadowView,
      shadowNoise: () => rt.blendState.lighting?.shadowNoise,
      shadowEdges: () => rt.blendState.lighting?.shadowEdges,
      tileLights: () => rt.blendState.lighting?.tileLights,
      frontTraced: () => rt.blendState.lighting?.frontTraced,
      surfaceFlags: () => rt.blendState.lighting?.surfaceFlags,
      fogCubemap: () => rt.blendState.lighting?.fogCubemap,
      fogVolume: () => rt.blendState.lighting?.fogVolume,
      fogSampler: () => rt.blendState.lighting?.fogSampler,
      fogTiles: () => rt.blendState.lighting?.fogTiles,
      lightPatternAtlas: () => rt.blendState.lighting?.lightPatternAtlas,
      translucentLightVolume: () => rt.blendState.lighting?.translucentLightVolume,
      translucentBounce: () => rt.blendState.lighting?.translucentBounce,
      translucentBounceSampler: () => rt.blendState.lighting?.translucentBounceSampler,
      lightProfileAtlas: () => rt.blendState.lighting?.lightProfileAtlas,
      lightProfileSampler: () => rt.blendState.lighting?.lightProfileSampler,
      rectAtlas: () => rt.blendState.lighting?.rectAtlas,
      rectSampler: () => rt.blendState.lighting?.rectSampler,
      volumeCamera: () => rt.blendState.lighting?.volumeCamera,
      objectShadow: () => rt.blendState.lighting?.objectShadow,
      cloudShade: () => rt.blendState.lighting?.cloudShade,
      cloudFog: () => rt.blendState.lighting?.cloudFog,
      material: () => rt.vis.materialTable.view,
      frame: liveGraphFrame(rt),
    }),
    true,
    // The object shadow read's bindings, in the layouts of the programs in place when they read it on a device that grants it.
    rt.vis.blendPipelines?.objectShadowRead,
    // The shadow pool's edge bounds, in a layout made with them (`grantsShadowEdges`).
    holdsShadowEdges(rt.vis.blendBindGroupLayout),
  )
}

/** The image's blend group (group 0) on `layout`, which holds part of it: the entries the identity names (`blendEntries`) that `keep`
 *  holds, under `label`. The display-filtered pipelines' group without the rectangle lights' pictures where their layout holds none, and
 *  the water's shading's and composite's, each on the part its pass reads (`waterBlendGroup`). */
export function keptBlendGroup(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  keep: (entry: GPUBindGroupEntry) => boolean,
  label?: string,
) {
  const entries = (blendGroupsOf(rt).identity.entries[0] ??= blendEntries(rt))
  return device.createBindGroup({ label, layout, entries: entries.filter(keep) })
}

/** The one group covers the resources shared by every item. Also publishes the
 *  image's `lighting` on `blendState`, which the live entries read. */
export function voidStaleBlendGroups(rt: WebgpuPagesRuntime, lighting: BlendLighting) {
  const { vis, blendState } = rt,
    groups = blendGroupsOf(rt),
    { identity, sharedGroups, filteredGroups, waterGroups } = groups
  blendState.lighting = lighting
  const edges = holdsShadowEdges(vis.blendBindGroupLayout)
  if (groups.read !== vis.blendPipelines?.objectShadowRead || groups.edges !== edges) {
    groups.read = vis.blendPipelines?.objectShadowRead
    groups.edges = edges
    identity.entries.length = 0
  }
  identity.entries[0] ??= blendEntries(rt)
  if (!identity.entriesMoved(vis.blendBindGroupLayout)) return
  const { slot } = identity
  sharedGroups[slot] = undefined
  filteredGroups[slot] = undefined
  waterGroups.shade[slot] = waterGroups.composite[slot] = undefined
}
