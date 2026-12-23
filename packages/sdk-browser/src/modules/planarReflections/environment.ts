import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { readViewProbeSetting } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { mostClosures } from '../../frame/prepare/closures.ts'
import { litView } from '../../frame/prepare/lit.ts'
import { cubeCapturesMade } from '../../frame/render/cubeCaptureState.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
  COMPUTE,
} from '../../gpu/core/computeBindings.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import { indirectWordsView } from '../../lighting/bounce/screen/indirectWordsHeld.ts'
import { maxRayIntensity } from '../../lighting/bounce/screen/viewProbeLayout.ts'
import { cubeCaptureReadOf, noCubeCaptureRead } from '../../lighting/cubeCapture/captureRead.ts'
import {
  cubeCaptureBindEntries,
  cubeCaptureLayoutEntries,
  type CubeCaptureReadSet,
} from '../../lighting/cubeCapture/compositeWgsl.ts'
import { reflectionGroup, reflectionLightView } from '../../lighting/rays/view/group.ts'
import { REFLECTION_GROUP } from '../../lighting/rays/view/viewLayout.ts'
import { FLAGS_VIEW, viewOf } from '../../materials/surface/surfaceOutputs.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import {
  PLANAR_ENVIRONMENT_BINDINGS as E,
  PLANAR_ENVIRONMENT_CAPTURES,
  PLANAR_ENVIRONMENT_SIDE,
} from './environmentWgsl.ts'
import { REFLECTION_VIEW_AT } from '../../lighting/rays/view/viewLayout.ts'
import type { PlanarPipelines } from './pipelines.ts'

const NORMALS_VIEW = viewOf('normalRough')

/** The layouts of the environment pass's own groups: the surface, the words of the indirect light and the reflection target; the cube captures. */
export const planarEnvironmentLayouts = (device: GPUDevice) => ({
  environment: device.createBindGroupLayout({
    label: 'Trillion3D planar reflection environment',
    entries: [
      computeTextureEntry(E.flags, 'uint'),
      computeTextureEntry(E.normals, 'unfilterable-float'),
      computeTextureEntry(E.lobes, 'uint'),
      computeTextureEntry(E.words, 'uint'),
      computeStorageTextureEntry(E.out, HDR_FORMAT, 'write-only', '2d-array'),
    ],
  }),
  environmentCaptures: device.createBindGroupLayout({
    label: 'Trillion3D planar environment captures',
    entries: cubeCaptureLayoutEntries(PLANAR_ENVIRONMENT_CAPTURES, COMPUTE),
  }),
})

/** The two groups the environment pass of a mirrored view binds beside the reflection's: the first, whose words of the indirect light take turns, holds two. */
export const createPlanarEnvironmentGroups = () => ({
  surface: createCachedGroup(2),
  captures: createCachedGroup(),
})
type PlanarEnvironmentGroups = ReturnType<typeof createPlanarEnvironmentGroups>

/** Where the view says the intensity the probes hold a ray to (`ReflectionView.taps.w`), and that word, at its place in the view's. */
const MAX_RAY_WORD = REFLECTION_VIEW_AT.taps + 3
const maxRayWords = new Uint32Array(MAX_RAY_WORD + 1)
const maxRayFloats = new Float32Array(maxRayWords.buffer)

/** Writes the intensity the probes hold a ray to, as the setting stands, beside the view drawn, whose own writer leaves it at zero. */
function writeMaxRay(rt: WebgpuPagesRuntime, device: GPUDevice, view: GPUBuffer) {
  maxRayFloats[MAX_RAY_WORD] = maxRayIntensity(readViewProbeSetting(rt, 'viewProbeMaxRayIntensity'))
  writeChanged(device, view, maxRayWords, MAX_RAY_WORD, MAX_RAY_WORD + 1)
}

/** The group of the surface, the words and the target of the view drawn. */
function surfaceGroup(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  groups: PlanarEnvironmentGroups,
) {
  const surfaces = rt.gpu.surfaces!,
    views = surfaces.views()
  // The words the lighting reads (`litPassResources`), or its stand-in: zero, no light gathered.
  const words =
    rt.gpu.viewProbes?.indirect ??
    indirectWordsView(rt) ??
    rt.gpu.deferred!.placeholders.screenIndirect
  const bound = [
    views[FLAGS_VIEW],
    views[NORMALS_VIEW],
    surfaces.lobesView,
    words,
    rt.gpu.reflection!.targetView,
  ]
  return groups.surface(
    device,
    layout,
    bound,
    () =>
      [E.flags, E.normals, E.lobes, E.words, E.out].map((binding, k) => ({
        binding,
        resource: bound[k]!,
      })),
    'Trillion3D planar reflection environment',
  )
}

const capturesGroup = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  groups: PlanarEnvironmentGroups,
  set: CubeCaptureReadSet,
) =>
  groups.captures(
    device,
    layout,
    [set.cube, set.distance, set.distanceSampler, set.sampler, set.block],
    () => cubeCaptureBindEntries(PLANAR_ENVIRONMENT_CAPTURES, set),
    'Trillion3D planar environment captures',
  )

/**
 * What the surfaces of the mirrored view drawn reflect (`environmentWgsl.ts`), written into its reflection target once its indirect light is made and before its lighting
 * reads it (`ViewOverrides.environment`): one compute pass, no ray. Nothing while its program compiles, whose landing draws the views again, nor in an
 * image that is not lit. The closures past the first take the first one's, as they do in a view whose trace has not written theirs yet.
 */
export function encodePlanarEnvironment(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  { environment, layouts }: Pick<PlanarPipelines, 'environment' | 'layouts'>,
  groups: PlanarEnvironmentGroups,
) {
  const { reflection, surfaces } = rt.gpu,
    depth = rt.vis.gpuHiz?.depth(),
    lightView = reflectionLightView(rt)
  if (!reflection || !surfaces || !depth || !lightView || !litView(rt)) return
  if (!drawsLit(rt.run.diagnostic) || !environment.ready) return
  writeMaxRay(rt, device, reflection.uniform)
  const captures = cubeCapturesMade(rt) ? cubeCaptureReadOf(device) : noCubeCaptureRead(device)
  const [width, height] = rt.gpu.targetSize
  const pass = encoder.beginComputePass({ label: 'Trillion3D planar reflection environment' })
  pass.setPipeline(environment.get()!)
  pass.setBindGroup(0, surfaceGroup(rt, device, layouts.environment, groups))
  pass.setBindGroup(
    REFLECTION_GROUP,
    reflectionGroup(reflection, depth, lightView, skyLightReadOf(rt)),
  )
  pass.setBindGroup(
    PLANAR_ENVIRONMENT_CAPTURES.group,
    capturesGroup(device, layouts.environmentCaptures, groups, captures),
  )
  pass.dispatchWorkgroups(
    ceilDiv(width, PLANAR_ENVIRONMENT_SIDE),
    ceilDiv(height, PLANAR_ENVIRONMENT_SIDE),
  )
  pass.end()
  if (surfaces.closures > 1 && mostClosures(rt) > 1)
    for (const side of reflection.closureSides.sides) side.copyFirst(encoder)
}
