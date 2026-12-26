import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  NO_SCENE_MASKS,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { buildComputeStages } from '../../../gpu/core/computeStages.ts'
import { validatedOrWhy } from '../../../gpu/core/errorScope.ts'
import { checkShaderModule } from '../../../gpu/core/shaderModule.ts'
import { groupWidth, groupWidthConstants } from '../../../gpu/dispatch/grid.ts'
import { reflectionSceneLayout, reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { startedTracedKernel } from '../cache/cacheKernels.ts'
import { compositeEntries, compositeShader } from './compositeWgsl.ts'
import { convertEntries, convertShader } from './gatherWgsl.ts'
import { FIXUP_BINDINGS, fixupShader, MIP_BINDINGS, mipShader } from './gatherMipsWgsl.ts'
import { raysEntries, raysShader } from './importanceWgsl.ts'
import {
  CLASSIFIED_POINTS,
  EVERY_POINT,
  integrateEntries,
  integrateShader,
  TILE_BINDINGS,
  TILE_OVERFLOW_BINDINGS,
  tileShader,
} from './integratePassWgsl.ts'
import {
  occlusionEntries,
  occlusionShader,
  type OcclusionShape,
  type OcclusionWalk,
} from './occlusionWgsl.ts'
import { ADAPTIVE_BINDINGS, adaptiveShader, placeShader, PLACE_BINDINGS } from './placeWgsl.ts'
import { screenDataShader, SCREEN_DATA_BINDINGS } from './screenDataWgsl.ts'
import { adaptiveSamples } from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { STOCHASTIC_BINDINGS, stochasticShader } from './stochasticWgsl.ts'
import { spatialEntries, spatialFilterShader } from './spatialWgsl.ts'
import { temporalEntries, temporalShader } from './temporalWgsl.ts'
import { YOUNG_BINDINGS, YOUNG_COPY_BINDINGS, youngCopyShader, youngShader } from './youngWgsl.ts'
import { traceSceneEntries, traceSceneShader } from './traceSceneWgsl.ts'
import {
  traceTracedEntries,
  traceTracedSceneEntries,
  traceTracedShader,
} from './traceTracedWgsl.ts'
import type { MarchLanes } from '../../../visibility/hiz/gpu/screenMarchLanes.ts'
import { type SceneCompaction } from '../../../lighting/rays/compactWgsl.ts'
import { traceScreenEntries, traceScreenShader } from './traceWgsl.ts'

/** What the kernels' code depends on: the rays a side of a probe's octahedron and the texels a side they are gathered into, the
 *  samples of a tile an adaptive probe may stand on, the near occlusion's shape. A view's settings that agree on these share
 *  their kernels. */
export interface KernelShape {
  side: number
  gather: number
  samples: readonly [number, number]
  occlusion: OcclusionShape
  /** Whether the probes keep an extra ambient occlusion (`viewProbeExtraAmbientOcclusion`). */
  extraAo: boolean
  /** The levels of detail of the filtered radiance (`viewProbeGatherNumMips`). */
  gatherMips: number
  /** The reduction the integration runs at (`viewProbeIntegrateDownsampleFactor`). */
  integrate: number
  /** The method the diffuse light of a pixel is integrated by (`viewProbeDiffuseIntegralMethod`). */
  integral: number
  /** Whether the integration is dispatched over the lists of tiles of its modes (`viewProbeIntegrationTileClassification`): else over every pixel. */
  classified: boolean
  /** Whether the view holds several closures a pixel (`SurfaceBuffer.closures` above one), whose past the first the classified integration reads the overflow tiles of (`tileOverflow`, `integrateOverflow`). */
  overflow: boolean
  /** Whether the height fog is laid over the light of the probes' rays (`viewProbeHeightFogOnGI`): the scene stages that write it lay it. */
  heightFog: boolean
  /** Whether the conversion sums its projection by the subgroups where the device has them (`viewProbeFilteringWaveOps`). */
  waveOps: boolean
  /** Whether the screen trace gives a ray up when few lanes of its subgroup are still marching (`viewProbeScreenTracesMinimumOccupancy` above zero). */
  occupancy: boolean
  /** Whether the screen trace walks the depth pyramid hierarchically (`viewProbeScreenTracesHZBTraversal`), else casts a ray of a fixed number of steps. */
  hierarchical: boolean
  /** Whether the near occlusion also gathers the light of the near surfaces (`viewProbeNearBounce`). */
  nearBounce: boolean
  /** The format the probe cache's final maps are read in: the kernels that read the cache are written for it. */
  light: LightAtlasFormat
  /** Whether the probes are traced a share an image (`viewProbeAmortizedTracing`): the kernels that keep or read who reuses the last image. */
  amortized: boolean
}

/** The shape of the kernels `settings` need. */
export const kernelShapeOf = (
  settings: ViewProbeSettings,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
): KernelShape => ({
  side: settings.tracingResolution,
  gather: settings.gatherResolution,
  samples: adaptiveSamples(settings.adaptiveProbes),
  occlusion: {
    downsample: settings.occlusionDownsample,
    pyramid: settings.occlusionPyramid,
    power: settings.occlusionForegroundPower,
    bentNormal: settings.bentNormal,
    bitmask: settings.values.viewProbeOcclusionVisibilityBitmask,
    rays: settings.occlusionRays,
    gi: settings.nearBounce,
    slope: settings.values.viewProbeOcclusionSlopeCompareToleranceScale,
  },
  extraAo: settings.extraAo,
  gatherMips: settings.gatherMips,
  integrate: settings.integrateDownsample,
  integral: settings.integralMethod,
  classified: settings.tileClassification,
  overflow: false,
  heightFog: settings.values.viewProbeHeightFogOnGI,
  waveOps: settings.values.viewProbeFilteringWaveOps,
  occupancy: settings.values.viewProbeScreenTracesMinimumOccupancy > 0,
  hierarchical: settings.values.viewProbeScreenTracesHZBTraversal,
  nearBounce: settings.nearBounce,
  light,
  amortized: settings.tracePeriod > 1,
})

/** The key of the rays a side of a probe, the samples of a tile and whether the fog is laid over the light, which the scene stage cast through the scene's triangles depends on alone. */
export const raysKey = (shape: Pick<KernelShape, 'side' | 'samples' | 'heightFog'>) =>
  `${shape.side}x${shape.samples.join('x')}|${shape.heightFog}`

/** The key of the probes' grids, the rays a side, the texels a side they are gathered into and the samples of a tile, which the kernels over the probes depend on. */
const probesKey = (shape: Pick<KernelShape, 'side' | 'gather' | 'samples'>) =>
  `${shape.side}x${shape.gather}x${shape.samples.join('x')}`

/** What a kernel's key adds for the text `name` it holds only where `on`: nothing off, so the key is that of the kernel without it. */
export const variantKey = (name: string, on: boolean) => (on ? `|${name}` : '')

/** The key of the whole shape: two shapes that agree on it share a set of kernels. */
export const shapeKey = (shape: KernelShape) =>
  [
    probesKey(shape),
    shape.occlusion.downsample,
    shape.occlusion.pyramid,
    shape.occlusion.power,
    shape.occlusion.bentNormal,
    shape.occlusion.bitmask,
    shape.occlusion.rays,
    shape.occlusion.gi,
    shape.occlusion.slope,
    shape.extraAo,
    shape.gatherMips,
    shape.integrate,
    shape.integral,
    shape.classified,
    shape.overflow,
    shape.heightFog,
    shape.waveOps,
    shape.occupancy,
    shape.hierarchical,
    shape.nearBounce,
    shape.light,
    shape.amortized,
  ].join('|')

/** A kernel's source: its WGSL, the entries of its group 0, its entry points, the pipeline constants it needs, and the key
 *  of what its code depends on (`KernelShape`): two shapes that agree on it share the compiled kernel. */
export interface KernelSource<E extends string> {
  key: string
  code: string
  entries: readonly GPUBindGroupLayoutEntry[]
  points: readonly E[]
  constants?: Record<string, number>
  /** The kernel is a scene stage: its group 1 is the reflection group the scene stages read (`reflectionSceneLayout`), not the whole (`reflectionLayout`). */
  scene?: true
}

/** A kernel's source over its WGSL `code`, the `entries` of its group 0 and its entry `points`. */
const sourceOf = <const E extends string>(
  key: string,
  code: string,
  entries: readonly GPUBindGroupLayoutEntry[],
  ...points: E[]
): KernelSource<E> => ({ key, code, entries, points })

/** The dispatch width a source with a list is built at: the device's, where it is not WebGPU's guaranteed one. */
const withList = <E extends string>(source: KernelSource<E>, width: number): KernelSource<E> => {
  const constants = groupWidthConstants(width)
  return constants ? { ...source, constants } : source
}

/** Bytes of workgroup memory the conversion holds for a gather of `gather` texels a side: the basis (nine floats a texel), the light and the occlusion (a vec3f takes 16 bytes in an array), the nine
 *  coefficients and, with the sums by subgroups of `waves` lanes, their partial sums. */
export function convertWorkgroupBytes(gather: number, extraAo: boolean, waves: number) {
  const texels = gather * gather
  const shared = texels * (36 + 16 + (extraAo ? 8 : 0)) + 9 * 16 + (extraAo ? 9 * 8 : 0)
  return shared + (waves > 0 ? ceilDiv(texels, waves) * 9 * (16 + (extraAo ? 8 : 0)) : 0)
}

/** The sources of the trace's two stages — the screen's, the scene's: the march through the world field and the probe cache
 *  for the rays it leaves, which lays the height fog over the light of its rays where the shape asks it — over `side × side` rays a probe and `samples` of a tile;
 *  both read or fill the list of the rays the screen left, so both are built at the device's dispatch `width`. */
const traceSources = (
  shape: KernelShape,
  width: number,
  march: MarchLanes,
  compaction: SceneCompaction,
  filterableMip: boolean,
) => {
  const { side, samples, heightFog } = shape
  const probes = probesKey(shape)
  return {
    traceScreen: withList(
      sourceOf(
        `${probes}|${march}|${shape.hierarchical}|${compaction}${variantKey('amortized', shape.amortized)}${variantKey('extraAo', shape.amortized && shape.extraAo)}`,
        traceScreenShader(
          side,
          samples,
          march,
          shape.hierarchical,
          compaction,
          shape.amortized,
          shape.extraAo,
        ),
        traceScreenEntries(shape.amortized, shape.extraAo),
        'traceScreen',
      ),
      width,
    ),
    traceScene: withList(
      {
        ...sourceOf(
          `${probes}|${heightFog}|${shape.light}|${filterableMip}${variantKey('amortized', shape.amortized)}`,
          traceSceneShader(
            side,
            samples,
            heightFog,
            [],
            shape.light,
            filterableMip,
            shape.amortized,
          ),
          traceSceneEntries(heightFog, shape.light, filterableMip),
          'traceScene',
          'traceFar',
        ),
        scene: true,
      },
      width,
    ),
  }
}

/** The name of the kernel of the level `level` of the filtered radiance, from the first coarser level on. */
const mipName = (level: number) => `mip${level}`

/** The level a kernel of the name `name` makes (`mipName`), none for another kernel. */
export const mipLevelOf = (name: string) => /^mip(\d+)$/.exec(name)?.[1]

/** The sources of the placement — the uniform probes, which list the tiles with content, and the adaptive ones over those tiles, both at
 *  the device's dispatch `width` —, the screen data and the rays. */
const castHeadSources = (shape: KernelShape, width: number) => {
  const { side, gather, samples, gatherMips } = shape
  return {
    place: withList(
      sourceOf(
        `${samples}|${gatherMips}|${shape.occlusion.downsample}`,
        placeShader(samples, gatherMips, shape.occlusion.downsample),
        PLACE_BINDINGS.entries,
        'placeUniform',
        'probeArgs',
        'adaptiveNumber',
      ),
      width,
    ),
    adaptive: withList(
      sourceOf(
        `${samples}`,
        adaptiveShader(samples),
        ADAPTIVE_BINDINGS.entries,
        'adaptiveMark',
        'adaptiveSpawn',
        'adaptiveWrite',
      ),
      width,
    ),
    screenData: sourceOf(
      `${samples}${variantKey('amortized', shape.amortized)}`,
      screenDataShader(samples, shape.amortized),
      SCREEN_DATA_BINDINGS.entries,
      'screenData',
    ),
    rays: sourceOf(
      `${probesKey(shape)}|${shape.light}`,
      raysShader(side, gather, samples, shape.light),
      raysEntries(shape.light),
      'genRays',
      'scatterLobes',
    ),
  }
}

/** The sources of the filter of the radiance the trace left: the composite, the spatial filter, the conversion, the border and the coarser levels. */
const castFilterSources = (shape: KernelShape, waves: number) => {
  const { side, gather, samples, extraAo, gatherMips } = shape
  const probes = probesKey(shape)
  const leveled = `${gather}|${samples}|${gatherMips}`
  const levels = Array.from({ length: gatherMips - 1 }, (_, at) => at + 1)
  return {
    composite: sourceOf(
      `${probes}|${extraAo}${variantKey('amortized', shape.amortized)}`,
      compositeShader(side, gather, samples, extraAo, shape.amortized),
      compositeEntries(extraAo),
      'composite',
    ),
    spatial: sourceOf(
      `${probes}|${extraAo}${variantKey('amortized', shape.amortized)}`,
      spatialFilterShader(gather, samples, extraAo, shape.amortized),
      spatialEntries(extraAo),
      'spatialFilter',
    ),
    convert: sourceOf(
      `${probes}|${extraAo}|${gather <= side ? waves : 0}`,
      convertShader(side, gather, samples, extraAo, gather <= side ? waves : 0),
      convertEntries(extraAo),
      'convert',
    ),
    fixup: sourceOf(
      leveled,
      fixupShader(gather, gatherMips, samples),
      FIXUP_BINDINGS.entries,
      'fixup',
    ),
    ...Object.fromEntries(
      levels.map((level) => [
        mipName(level),
        sourceOf(
          leveled,
          mipShader(gather, gatherMips, level, samples),
          MIP_BINDINGS.entries,
          'mip',
        ),
      ]),
    ),
  }
}

/** The source of the texel each pixel reads, over the list of the tiles of pixels the placement fills: at the device's dispatch `width`. */
const stochasticSource = (samples: KernelShape['samples'], width: number) =>
  withList(
    sourceOf(
      `${samples}`,
      stochasticShader(samples),
      STOCHASTIC_BINDINGS.entries,
      'stochasticOffsets',
    ),
    width,
  )

/** The sources of the pixels' side: the texel each pixel reads, the classification of the tiles and the integration of the probes they read. */
const castPixelSources = (shape: KernelShape, width: number) => {
  const { samples, occlusion, extraAo, gatherMips, integrate, integral, classified } = shape
  const integratedOf = (overflow: boolean) => ({
    key: `${samples}|${occlusion.downsample}|${integrate}|${integral}|${classified}|${occlusion.bentNormal}|${extraAo}|${gatherMips}${overflow ? '|overflow' : ''}`,
    code: integrateShader(
      occlusion.downsample,
      integrate,
      integral,
      samples,
      occlusion.bentNormal,
      extraAo,
      gatherMips,
      classified,
      overflow,
    ),
    entries: integrateEntries(occlusion.bentNormal, classified),
  })
  const integrated = integratedOf(false)
  const overflowed = classified && shape.overflow ? integratedOf(true) : undefined
  return {
    ...(integrate > 1 && { stochastic: stochasticSource(samples, width) }),
    ...(classified && {
      tile: sourceOf(
        `${samples}|${integrate}|${integral}`,
        tileShader(integrate, integral, samples),
        TILE_BINDINGS.entries,
        'tileInit',
        'tileClassify',
        'tileFinish',
      ),
      integrate: sourceOf(
        integrated.key,
        integrated.code,
        integrated.entries,
        ...CLASSIFIED_POINTS,
      ),
    }),
    ...(overflowed && {
      tileOverflow: sourceOf(
        `${samples}|${integrate}|${integral}|overflow`,
        tileShader(integrate, integral, samples, true),
        TILE_OVERFLOW_BINDINGS.entries,
        'tileInit',
        'tileClassify',
        'tileFinish',
      ),
      integrateOverflow: sourceOf(
        overflowed.key,
        overflowed.code,
        integrated.entries,
        ...CLASSIFIED_POINTS,
      ),
    }),
    ...(!classified && {
      integrateEvery: sourceOf(integrated.key, integrated.code, integrated.entries, EVERY_POINT),
    }),
  }
}

/** The sources of the kernels over the probes: the placement, the screen data, the rays, the trace's two stages, the composite, the spatial
 *  filter and the conversion, the border of the filtered radiance and its coarser levels, then the classification of the pixels'
 *  tiles, the texel each pixel reads of the integration and the integration of the probes they read, in the order `encode.ts` dispatches them. The extra ambient occlusion, the
 *  coarser levels, the classification of the tiles and the texel each pixel reads exist where the shape asks them. */
const castSources = (
  shape: KernelShape,
  width: number,
  waves: number,
  march: MarchLanes,
  compaction: SceneCompaction,
  filterableMip: boolean,
) => ({
  ...castHeadSources(shape, width),
  ...traceSources(shape, width, march, compaction, filterableMip),
  ...castFilterSources(shape, waves),
  ...castPixelSources(shape, width),
})

/**
 * THE VIEW PROBES' KERNELS' SOURCES for a shape, in the order `encode.ts` dispatches them: where probes are cast, the placement, the screen
 * data, the rays, the screen trace, the scene's, the composite, the spatial filter and the conversion; then,
 * at every level that draws, the near occlusion, and, where probes are cast, the classification of the pixels' tiles and the integration of
 * the probes, and the temporal pass (which blends what the integration left, and alone keeps the occlusion's history where there are none), then the young history's filter over the tiles the
 * temporal pass lists and the copy of the words it sets aside (`youngWgsl.ts`). `width` is the device's dispatch width, `waves` the lanes of the
 * subgroups it sums the conversion's projection by (none: the serial sum), `march` how the screen trace counts the lanes still marching (`screenMarchLanes.ts`; `none` where the shape asks no minimum occupancy), `compaction` how it ranks the rays it lists for the scene stage, `filterableMip` whether the scene stage reads the field's coarse mip through the hardware's filter (`hasFloat32Filterable` of the device).
 */
export const viewProbeSources = (
  shape: KernelShape,
  width = groupWidth(),
  waves = 0,
  march: MarchLanes = 'none',
  compaction: SceneCompaction = 'polyfill',
  filterableMip: boolean,
) => {
  const { samples, occlusion } = shape
  return {
    ...castSources(shape, width, waves, march, compaction, filterableMip),
    // The view probes' occlusion over the tiles of it the placement listed (`spListOcclusionTiles`); the diffuse grid's alone over every texel (`kernelStore.ts`).
    occlusion: withList(occlusionSource(shape, 'listed'), width),
    // The same pass over the overflow tiles of the closures past the first, where the view holds several.
    ...(shape.overflow && { occlusionOverflow: occlusionSource(shape, true) }),
    // The temporal pass appends to the list of the young tiles, which the young history's filter is dispatched over: both at the device's width.
    temporal: withList(
      sourceOf(
        `${samples}|${occlusion.downsample}|${occlusion.bentNormal}|${shape.integrate}|${occlusion.gi}`,
        temporalShader(
          occlusion.downsample,
          samples,
          occlusion.bentNormal,
          shape.integrate,
          occlusion.gi,
        ),
        temporalEntries(occlusion.bentNormal, shape.integrate, occlusion.gi),
        'temporal',
      ),
      width,
    ),
    young: withList(
      sourceOf(
        `${occlusion.bentNormal}`,
        youngShader(occlusion.bentNormal),
        YOUNG_BINDINGS.entries,
        'youngFilter',
      ),
      width,
    ),
    youngCopy: withList(
      sourceOf('', youngCopyShader(), YOUNG_COPY_BINDINGS.entries, 'youngCopy'),
      width,
    ),
  }
}

/** The source of the near occlusion's kernel for a shape: the one pass the diffuse grid also runs alone. */
export const occlusionSource = (
  { samples, occlusion }: Pick<KernelShape, 'samples' | 'occlusion'>,
  overflow: OcclusionWalk = false,
) =>
  sourceOf(
    `${samples}|${occlusion.downsample}|${occlusion.pyramid}|${occlusion.power}|${occlusion.bentNormal}|${occlusion.bitmask}|${occlusion.rays}|${occlusion.slope}|${occlusion.gi}${overflow ? `|${overflow === true ? 'overflow' : overflow}` : ''}`,
    occlusionShader(occlusion, samples, overflow),
    occlusionEntries(occlusion.bentNormal, occlusion.gi, overflow),
    'occlusion',
  )

/** A kernel: its group's layout, and its pipelines by entry point. */
export interface Kernel<E extends string> {
  layout: GPUBindGroupLayout
  pipelines: Record<E, GPUComputePipeline>
}

/** The kernels over the probes, compiled. */
export interface CastKernels {
  place: Kernel<'placeUniform' | 'probeArgs' | 'adaptiveNumber'>
  /** The adaptive placement over the tiles with content the uniform placement lists (`spTileHasContent`). */
  adaptive: Kernel<'adaptiveMark' | 'adaptiveSpawn' | 'adaptiveWrite'>
  screenData: Kernel<'screenData'>
  rays: Kernel<'genRays' | 'scatterLobes'>
  traceScreen: Kernel<'traceScreen'>
  traceScene: Kernel<'traceScene' | 'traceFar'>
  composite: Kernel<'composite'>
  spatial: Kernel<'spatialFilter'>
  convert: Kernel<'convert'>
  /** The border of the filtered radiance's finest level. */
  fixup: Kernel<'fixup'>
  /** The coarser levels of the filtered radiance, the first level first: none where the gather holds one level. */
  mips: Kernel<'mip'>[]
  /** The classification of the integration's tiles and the integration over the lists of each mode (`viewProbeIntegrationTileClassification`): none where the tiles are not classified. */
  tile?: Kernel<'tileInit' | 'tileClassify' | 'tileFinish'>
  integrate?: Kernel<(typeof CLASSIFIED_POINTS)[number]>
  /** The near occlusion over the overflow tiles of the closures past the first (`closureTilesOf`), where the view holds several (`KernelShape.overflow`). */
  occlusionOverflow?: Kernel<'occlusion'>
  /** The same two over the overflow tiles of the closures past the first, where the view holds several and its tiles are classified (`KernelShape.overflow`). */
  tileOverflow?: Kernel<'tileInit' | 'tileClassify' | 'tileFinish'>
  integrateOverflow?: Kernel<(typeof CLASSIFIED_POINTS)[number]>
  /** The integration over every pixel at once, where the tiles are not classified. */
  integrateEvery?: Kernel<typeof EVERY_POINT>
  /** The pass that picks the texel each pixel reads of the integration where it is downsampled (`viewProbeIntegrateDownsampleFactor` above one): none else. */
  stochastic?: Kernel<'stochasticOffsets'>
}

/** What the shape of the kernels says of the options the groups bind by: whether the probes keep an extra ambient occlusion, how many levels the
 *  gathered radiance holds, the reduction the integration runs at, and whether the fog's reads are bound to the scene stages. */
export type KernelFeatures = Pick<
  KernelShape,
  'extraAo' | 'gatherMips' | 'integrate' | 'heightFog' | 'nearBounce' | 'light' | 'amortized'
>

/** The view probes' kernels, compiled: the pixels' (the occlusion, the temporal pass, the young history's filter and the copy of the words
 *  it sets aside), and those over the probes where the level casts them. */
export interface ViewProbeKernels {
  features: KernelFeatures
  cast: CastKernels
  occlusion: Kernel<'occlusion'>
  temporal: Kernel<'temporal'>
  young: Kernel<'youngFilter'>
  youngCopy: Kernel<'youngCopy'>
}

/** The kernel of `source` as `label` names it: its module, its layout, its pipelines on that layout and the reflection group
 *  (the depth pyramid, the last image, the view) as group 1, or, for a scene stage, the part of it the scene stages read (`reflectionSceneLayout`). */
async function buildKernel(
  device: GPUDevice,
  label: string,
  source: KernelSource<string>,
): Promise<Kernel<string>> {
  // The module and the layouts are made before the first `await`, in the scope of `compileViewProbeKernels`.
  const moduleLabel = `VIEW_PROBE_${label}`
  const made = device.createShaderModule({ label: moduleLabel, code: source.code })
  const layout = device.createBindGroupLayout({
    label: `Trillion3D view probes ${label}`,
    entries: [...source.entries],
  })
  const layouts = [layout, source.scene ? reflectionSceneLayout(device) : reflectionLayout(device)]
  const module = await checkShaderModule(made, moduleLabel)
  const pipelines = await buildComputeStages(
    device,
    layouts,
    module,
    source.points,
    source.constants,
  )
  return { layout, pipelines }
}

/**
 * THE KERNELS asked, compiled together off the thread in one scope (`validatedOrWhy`): `wanted` by name, each the kernel of its
 * source. The result is the kernels by name, or why the device refused them.
 */
export function compileViewProbeKernels(
  device: GPUDevice,
  wanted: readonly (readonly [string, KernelSource<string>])[],
) {
  return validatedOrWhy(device, async () => {
    const built = await Promise.all(
      wanted.map(([name, source]) => buildKernel(device, name.toUpperCase(), source)),
    )
    return Object.fromEntries(wanted.map(([name], at) => [name, built[at]]))
  })
}

/** The scene stage that casts its rays through the scene's triangles (`traceTracedWgsl.ts`) for one shape: its layouts — its own group with the
 *  cut's tables, the reflection group the scene stages read, the scene trace's — and its pipeline, read once `ready`. */
export type TracedSceneKernel = ReturnType<typeof tracedSceneKernel>

/**
 * THE TRACED SCENE STAGE'S KERNEL for the rays a side of a probe, the samples of a tile and the fog on the rays of `shape`, made when a scene has acceleration
 * structures (the store keeps it for its shape and device, `ViewProbeKernelStore.tracedMakerFor`): compiled off the frame and not waited for by the
 * kernels over the probes — until it is `ready` the rays are marched through the world field (`traceScene`), as they are where
 * the scene has none. With `hitShaded` its hits on triangles are marked for the hit shading's passes (`hitShadedWgsl.ts`).
 */
export function tracedSceneKernel(
  device: GPUDevice,
  shape: Pick<KernelShape, 'side' | 'samples' | 'heightFog' | 'light'>,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  hitShaded = false,
) {
  const label = `Trillion3D VIEW_PROBE_TRACED ${raysKey(shape)} ${shape.light}${hitShaded ? ' lit' : ''}`
  return startedTracedKernel(
    device,
    label,
    [
      device.createBindGroupLayout({
        label,
        entries: traceTracedEntries(shape.heightFog, shape.light),
      }),
      reflectionSceneLayout(device),
      device.createBindGroupLayout({ label, entries: traceTracedSceneEntries() }),
    ],
    traceTracedShader(shape.side, shape.samples, shape.heightFog, shape.light, programs, hitShaded),
    'traceTriangles',
  )
}
