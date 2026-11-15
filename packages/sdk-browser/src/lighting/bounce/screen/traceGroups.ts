import { DAG_BINDING, dagReadGroupEntries } from '../../../geometry/dag/shader/bindings.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { sceneTraceGroupBinder } from '../../rays/sceneTrace/sceneTraceGroup.ts'
import { surfaceHitCardsEntries, surfaceHitEntries } from '../../surfaceCache/hitWgsl.ts'
import type { SceneRays } from '../../surfaceCache/lighting/surfaceLighting.ts'
import { COMPOSITE_BINDINGS, CONVERT_BINDINGS } from './gatherWgsl.ts'
import { MOVER_RAYS_BINDINGS } from './moverRaysWgsl.ts'
import { FIXUP_BINDINGS, MIP_BINDINGS } from './gatherMipsWgsl.ts'
import { buffers, groupOf, type GroupParts } from './groupParts.ts'
import { hitLitBinder } from './hitLitStage.ts'
import type { CastKernels, ScreenProbeKernels } from './kernels.ts'
import { INTEGRATE_BINDINGS, TILE_OVERFLOW_BINDINGS } from './integratePassWgsl.ts'
import { OCCLUSION_BINDINGS, OCCLUSION_OVERFLOW_BINDING } from './occlusionWgsl.ts'
import { PROBE_FILTER_BINDINGS } from './probeFilterWgsl.ts'
import { SPATIAL_BINDINGS } from './spatialWgsl.ts'
import { STOCHASTIC_BINDINGS } from './stochasticWgsl.ts'
import { TEMPORAL_BINDINGS } from './temporalWgsl.ts'
import { YOUNG_BINDINGS, YOUNG_COPY_BINDINGS } from './youngWgsl.ts'
import { rayFogBindEntries } from '../../reflections/rayFog.ts'
import {
  TRACE_SCENE_BINDINGS,
  TRACE_SCENE_FOG,
  TRACE_SCENE_HIT,
  TRACE_SCENE_POSES,
  TRACE_SCENE_PROBES,
  traceMeshSceneLayout,
} from './traceSceneWgsl.ts'
import {
  TRACE_TRACED_BINDINGS,
  TRACE_TRACED_FOG,
  TRACE_TRACED_HIT,
  TRACE_TRACED_SCENE,
} from './traceTracedWgsl.ts'
import { TRACE_SCREEN_BINDINGS } from './traceWgsl.ts'
import { moversBinder, type MoversRun } from './movers.ts'

/** The groups of the scene stage that casts its rays through the scene's triangles (`traceTracedWgsl.ts`): its own over a view's resources and
 *  the cut's tables, the scene trace's over the scene trace of the image — each made again only where a resource it names moved —; and the
 *  listing of the movers' clusters it reads, where a pose moved since the last drawn frame (`movers.ts`), dispatched before it. */
export interface TracedSceneGroups {
  readonly pipeline: GPUComputePipeline
  readonly groups: readonly [GPUBindGroup, GPUBindGroup]
  readonly movers?: MoversRun
}

/** The binder of those groups: `(layouts, rays, previous)` the groups over the traced kernel's layouts, the scene trace `rays` of the image and the poses the last image drew (`previous`). */
function tracedSceneBinder(g: GroupParts) {
  const { device, r, inputs, features, common, probe } = g
  const identity = createWebgpuBindIdentity()
  const sceneGroup = sceneTraceGroupBinder(device)
  let group: GPUBindGroup | undefined
  return (layouts: readonly GPUBindGroupLayout[], rays: SceneRays, previous: GPUTextureView) => {
    const { views } = rays
    identity.next[0] = views.nodes
    identity.next[1] = views.frames
    identity.next[2] = views.worlds
    identity.next[3] = views.tree
    identity.next[4] = previous
    if (identity.moved())
      group = device.createBindGroup({
        layout: layouts[0],
        entries: [
          ...namedEntries(TRACE_TRACED_BINDINGS.at, {
            ...common,
            ...probe,
            ray: r.ray,
            radiance: r.radiance,
            hit: r.hit,
            blue: inputs.blue,
            ...buffers({
              bounceGrid: inputs.bounceGrid,
              pixels: r.pixels,
              sceneRays: r.sceneRays,
              movers: r.movers,
            }),
          }),
          ...dagReadGroupEntries(views),
          { binding: DAG_BINDING.previous, resource: previous },
          ...surfaceHitCardsEntries(TRACE_TRACED_HIT, inputs.hit),
          ...(features.heightFog
            ? [{ binding: TRACE_TRACED_FOG.lights, resource: { buffer: inputs.lights } }]
            : []),
          ...rayFogBindEntries(TRACE_TRACED_FOG, features.heightFog, inputs.fog),
        ],
      })
    const scene = sceneGroup(
      layouts[TRACE_TRACED_SCENE.group],
      rays.sceneTrace,
      TRACE_TRACED_SCENE.first,
    )
    return [group!, scene] as const
  }
}

/** What the scene stage and the meshes' trace both read of group 0: all but the rays the scene stage marches and how a hit is found. */
const sharedSceneEntries = ({
  r,
  inputs,
  features,
  common,
  probe,
}: GroupParts): GPUBindGroupEntry[] => [
  ...namedEntries(TRACE_SCENE_BINDINGS.at, {
    ...common,
    ...probe,
    ray: r.ray,
    radiance: r.radiance,
    hit: r.hit,
    blue: inputs.blue,
    cacheFinal: inputs.cacheFinal,
    cacheRaw: inputs.cacheRaw,
    cacheSky: inputs.cacheSky,
    ...buffers({ bounceGrid: inputs.bounceGrid, pixels: r.pixels, lights: inputs.lights }),
  }),
  { binding: TRACE_SCENE_PROBES, resource: inputs.probes },
  ...rayFogBindEntries(TRACE_SCENE_FOG, features.heightFog, inputs.fog),
  { binding: TRACE_SCENE_POSES.worlds, resource: inputs.worlds },
  { binding: TRACE_SCENE_POSES.previous, resource: inputs.previous },
]

/** The trace of the rays: the screen's stage and the scene's, which marches the rays through the global distance field, reads the surface cache at
 *  their hits and the radiance cache for the rays it leaves, or, where the image casts them through the scene's triangles, the binder of that
 *  stage's groups (`tracedScene`; the radiance cache's answer is `traceScene`'s second entry). */
export function traceGroups(g: GroupParts, kernels: CastKernels) {
  const { device, r, inputs, features, last, common, records } = g
  const trace = { ray: r.ray, radiance: r.radiance, hit: r.hit }
  let meshScene: GPUBindGroup | undefined
  return {
    tracedScene: tracedSceneBinder(g),
    movers: moversBinder(),
    hitLit: hitLitBinder(g),
    traceScreen: groupOf(
      device,
      kernels.traceScreen,
      namedEntries(TRACE_SCREEN_BINDINGS.at, {
        ...common,
        ...records,
        ...trace,
        ...buffers({ sceneRays: r.sceneRays }),
        keptDepth: r.keptDepth[last],
        vectors: inputs.vectors,
        flags: inputs.flags,
        blue: inputs.blue,
      }),
    ),
    traceScene: groupOf(device, kernels.traceScene, [
      ...sharedSceneEntries(g),
      { binding: TRACE_SCENE_BINDINGS.at.sceneRays, resource: { buffer: r.sceneRays } },
      ...surfaceHitEntries(TRACE_SCENE_HIT, inputs.field, inputs.hit),
    ]),
    /** The group 0 of the meshes' trace, made where one is traced. */
    traceMeshScene: () =>
      (meshScene ??= device.createBindGroup({
        layout: traceMeshSceneLayout(device, features.heightFog, features.light),
        entries: [...sharedSceneEntries(g), ...surfaceHitCardsEntries(TRACE_SCENE_HIT, inputs.hit)],
      })),
  }
}

/** What the rays found on the movers' clusters, which writes their light and this turn's records of the mover's level; the composite into the
 *  octahedron, into the second gathered texture, free until the spatial passes, and the temporal filter of the probes, which reads it beside
 *  the last turn's radiance history and the probes' share of moving rays, writing the first and this turn's history. */
function compositeGroups(g: GroupParts, kernels: CastKernels) {
  const { device, r, inputs, features, last, turn, common, records } = g
  return {
    moverRays: groupOf(
      device,
      kernels.moverRays,
      namedEntries(MOVER_RAYS_BINDINGS.at, {
        ...common,
        ...records,
        ray: r.ray,
        radiance: r.radiance,
        hit: r.hit,
        blue: inputs.blue,
        ...buffers({ movers: r.movers, light: r.moverLight, levels: r.levels[turn] }),
      }),
    ),
    composite: groupOf(
      device,
      kernels.composite,
      namedEntries(COMPOSITE_BINDINGS.at, {
        ...common,
        ...records,
        ray: r.ray,
        radiance: r.radiance,
        hit: r.hit,
        gather: r.gather[1],
        blue: inputs.blue,
        ...(features.extraAo && { ao: r.extraAo[0] }),
        ...buffers({ moving: r.moving }),
      }),
    ),
    probeFilter: groupOf(
      device,
      kernels.probeFilter,
      namedEntries(PROBE_FILTER_BINDINGS.at, {
        ...common,
        ...records,
        historyInfo: r.info[last],
        history: r.probeHistory[last],
        composite: r.gather[1],
        filtered: r.gather[0],
        historyOut: r.probeHistory[turn],
        vectors: inputs.vectors,
        ...buffers({
          moving: r.moving,
          levels: r.levels[turn],
          movers: r.movers,
          light: r.moverLight,
        }),
      }),
    ),
  }
}

/** The spatial passes, one group each. */
function spatialGroups(g: GroupParts, kernels: CastKernels) {
  const { device, r, inputs, features, ranks, common, records } = g
  const { extraAo } = features
  return ranks.map((rank, pass) =>
    groupOf(
      device,
      kernels.spatial,
      namedEntries(SPATIAL_BINDINGS.at, {
        ...common,
        ...records,
        ...buffers({ disocclusion: r.disocclusion, moving: r.moving, pass: rank }),
        gatherIn: r.gather[pass % 2],
        gatherOut: r.gather[1 - (pass % 2)],
        blue: inputs.blue,
        ...(extraAo && { aoIn: r.extraAo[pass % 2], aoOut: r.extraAo[1 - (pass % 2)] }),
      }),
    ),
  )
}

/** The conversion to what the pixels read, the border and the coarser levels of the filtered radiance. */
function convertGroups(g: GroupParts, kernels: CastKernels) {
  const { device, r, features, final, common, probe } = g
  const { mips } = r
  return {
    convert: groupOf(
      device,
      kernels.convert,
      namedEntries(CONVERT_BINDINGS.at, {
        ...common,
        ...probe,
        ...buffers({ counts: r.counts }),
        gather: r.gather[final],
        irradiance: r.irradiance,
        ...(features.extraAo && { ao: r.extraAo[final] }),
      }),
    ),
    fixup: groupOf(
      device,
      kernels.fixup,
      namedEntries(FIXUP_BINDINGS.at, {
        ...common,
        ...probe,
        ...buffers({ counts: r.counts }),
        gather: r.gather[final],
        level: mips.levels[0],
      }),
    ),
    mips: kernels.mips.map((kernel, at) =>
      groupOf(
        device,
        kernel,
        namedEntries(MIP_BINDINGS.at, {
          ...common,
          parent: mips.levels[at],
          child: mips.levels[at + 1],
        }),
      ),
    ),
  }
}

/** The filter: the composite, the spatial passes, the conversion to what the pixels read, the border and the coarser level of the filtered radiance. */
export function filterGroups(g: GroupParts, kernels: CastKernels) {
  return {
    ...compositeGroups(g, kernels),
    spatial: spatialGroups(g, kernels),
    ...convertGroups(g, kernels),
  }
}

/** The short-range occlusion pass's group. */
function occlusionGroup(g: GroupParts, kernels: ScreenProbeKernels) {
  const { device, r, inputs, features, last, common, surface } = g
  // A closure past the first has its occlusion searched over its overflow tiles alone: none where its region of the closure tiles is not there yet.
  const flowing = g.closure !== undefined
  const kernel = flowing ? kernels.cast.occlusionOverflow : kernels.occlusion
  if (!kernel || (flowing && !g.overflow)) return undefined
  return groupOf(device, kernel, [
    ...namedEntries(OCCLUSION_BINDINGS.at, {
      ...common,
      ...surface,
      occlusion: r.occlusion,
      blue: inputs.blue,
      ...(features.shortRangeGi && {
        vectors: inputs.vectors,
        keptDepth: r.keptDepth[last],
        shortRangeGi: r.shortRangeGi,
      }),
    }),
    ...(g.overflow ? [{ binding: OCCLUSION_OVERFLOW_BINDING, resource: g.overflow }] : []),
  ])
}

/** The integration of the probes: the classification of the tiles it is dispatched over, the texel each pixel reads where it is downsampled, the integration. */
function integrationGroups(g: GroupParts, kernels: ScreenProbeKernels) {
  const { device, r, inputs, common, surface } = g
  const { cast } = kernels
  // The closures past the first integrate the tiles their pixels are in (the overflow tiles, `closureTilesOf`), not every tile of the view; where their region is not there yet, they integrate none.
  const flowing = g.closure !== undefined
  const tiles = flowing ? cast.tileOverflow : cast.tile
  const integration = (flowing ? cast.integrateOverflow : cast.integrate) ?? cast.integrateEvery
  const integrated = { integrated: r.integrated }
  return {
    tile:
      tiles &&
      (!flowing || g.overflow) &&
      groupOf(
        device,
        tiles,
        namedEntries(TILE_OVERFLOW_BINDINGS.at, {
          ...common,
          ...surface,
          ...integrated,
          ...buffers({ tiles: r.tileList, args: r.tileArgs }),
          ...(flowing && { overflow: g.overflow }),
        }),
      ),
    stochastic:
      cast.stochastic &&
      groupOf(
        device,
        cast.stochastic,
        namedEntries(STOCHASTIC_BINDINGS.at, {
          ...common,
          ...surface,
          offsets: r.offsets,
          blue: inputs.blue,
        }),
      ),
    integrate: integration && integrateGroup(g, integration, tiles),
  }
}

/** The integration's group on its kernel (`integration`), reading the lists of the classified
 *  tiles where they are classified (`tiles`). */
function integrateGroup(
  g: GroupParts,
  integration: { layout: GPUBindGroupLayout },
  tiles: CastKernels['tile'],
) {
  const { device, r, inputs, common, probe, surface } = g
  const integrated = { integrated: r.integrated }
  return groupOf(
    device,
    integration,
    namedEntries(INTEGRATE_BINDINGS.at, {
      ...common,
      ...surface,
      ...probe,
      ...integrated,
      occlusion: r.occlusion,
      irradiance: r.irradiance,
      gather: r.mips.all,
      blue: inputs.blue,
      lobes: inputs.lobes,
      base: inputs.base,
      emissiveAo: inputs.emissiveAo,
      ...buffers({
        pixels: r.pixels,
        header: r.header,
        indices: r.indices,
        moving: r.moving,
        counts: r.counts,
      }),
      ...(tiles && buffers({ tiles: r.tileList, args: r.tileArgs })),
    }),
  )
}

/** The temporal pass's group, which blends what the integration left and carries its history by the mover's level, this turn's records
 *  less the last's. */
function temporalGroup(g: GroupParts, kernels: ScreenProbeKernels) {
  const { device, r, inputs, features, last, turn, common, surface } = g
  const integrated = { integrated: r.integrated }
  return groupOf(
    device,
    kernels.temporal,
    namedEntries(TEMPORAL_BINDINGS.at, {
      ...common,
      ...surface,
      ...integrated,
      ...(features.integrate > 1 && { offsets: r.offsets }),
      occlusion: r.occlusion,
      history: r.history[last],
      historyOut: r.history[turn],
      shading: r.shading[last],
      shadingOut: r.shading[turn],
      keptDepth: r.keptDepth[last],
      keptDepthOut: r.keptDepth[turn],
      short: r.short[last],
      shortOut: r.short[turn],
      vectors: inputs.vectors,
      blue: inputs.blue,
      ...buffers({
        youngTiles: r.young,
        youngMarks: r.youngMarks,
        levels: r.levels[turn],
        levelsLast: r.levels[last],
      }),
      ...(features.shortRangeGi && {
        giNew: r.shortRangeGi,
        giHistory: r.shortRangeGiHistory[last],
        giOut: r.shortRangeGiHistory[turn],
      }),
    }),
  )
}

/** The young history's filter's group: what the temporal pass wrote this turn, the filtered words, the history's other turn the words are set
 *  aside in, the young tiles and the material's occlusion. */
function youngGroup(g: GroupParts, kernels: ScreenProbeKernels) {
  const { device, r, inputs, turn, last, common, surface } = g
  return groupOf(
    device,
    kernels.young,
    namedEntries(YOUNG_BINDINGS.at, {
      ...common,
      words: r.history[turn],
      shading: r.shading[turn],
      keptDepth: r.keptDepth[turn],
      filtered: r.youngWords,
      aside: r.history[last],
      ...buffers({ tiles: r.young, marks: r.youngMarks }),
      base: inputs.base,
      flags: surface.flags,
      emissiveAo: inputs.emissiveAo,
      blue: inputs.blue,
    }),
  )
}

/** The groups of the copy of the words set aside over the young tiles: `scatter`, this turn's filtered words over this turn's history, which
 *  the lighting reads; `restore`, at the image after, the words set aside (in its turn's texture) back over the last turn's history, which its
 *  temporal pass reads — the shading of the turn that set them aside saying where, its list not yet emptied. */
function youngCopyGroups(g: GroupParts, kernels: ScreenProbeKernels) {
  const { device, r, turn, last, common } = g
  const copy = (shading: GPUTextureView, source: GPUTextureView, target: GPUTextureView) =>
    groupOf(
      device,
      kernels.youngCopy,
      namedEntries(YOUNG_COPY_BINDINGS.at, {
        ...common,
        shading,
        source,
        target,
        ...buffers({ tiles: r.young }),
      }),
    )
  return {
    scatter: copy(r.shading[turn], r.youngWords, r.history[turn]),
    restore: copy(r.shading[last], r.history[turn], r.history[last]),
  }
}

/** The pixels: the short-range occlusion, the integration of the probes, the temporal pass, the young history's filter and its copies. */
export function pixelGroups(g: GroupParts, kernels: ScreenProbeKernels) {
  return {
    occlusion: occlusionGroup(g, kernels),
    ...integrationGroups(g, kernels),
    temporal: temporalGroup(g, kernels),
    young: youngGroup(g, kernels),
    ...youngCopyGroups(g, kernels),
  }
}
