import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { airLayoutEntries } from '../../../lighting/atmosphere/programs.ts'
import { cloudTraceKeyText, type CloudTraceKey } from '../clouds/traceExtraLayout.ts'
import type { AirShape } from '../../../lighting/atmosphere/shape.ts'
import { createCloudTracePass } from '../clouds/trace.ts'
import {
  BACKDROP_FACE_CODE,
  COMPOSE_FACE_CODE,
  FACE_ENTRIES,
  FACE_LAYOUT,
  FOG_FACE_AIR,
  SKY_FACE_AIR,
  SKY_FACE_AIR_SHADOWED,
  fogFaceProgram,
  skyFaceProgram,
  skyViewCapture,
} from './faceWgsl.ts'
import {
  CAPPED_IRRADIANCE_CODE,
  CAPPED_IRRADIANCE_ENTRY,
  cappedIrradianceLayout,
} from './cappedIrradiance.ts'
import { cubeFilterLayouts, cubeFilterStages } from './cubeFilterPipelines.ts'
import { askedPipelines, lazily } from '../../../lighting/deferred/askedPipelines.ts'
import { SKY_LIGHT_CUBE_FORMAT } from './layout.ts'
import { KEEP_ALPHA, LIGHT_THROUGH } from '../../../materials/surface/materialBlending.ts'

/** `GPUShaderStage`'s flags and `GPUColorWrite`'s, written in the clear. */
const FRAGMENT = 2,
  COMPUTE = 4
const RED = 1,
  GREEN = 2,
  BLUE = 4

/** Where a face's colour is written: the sky replaces what was there, the fog and the composition
 *  add their light and multiply what is under it by what they let through (the source's alpha), the
 *  colour channels written and the alpha left. */
const REPLACE: GPUColorTargetState = {
  format: SKY_LIGHT_CUBE_FORMAT,
  writeMask: RED | GREEN | BLUE,
}
const OVER: GPUColorTargetState = {
  format: SKY_LIGHT_CUBE_FORMAT,
  writeMask: RED | GREEN | BLUE,
  blend: {
    color: LIGHT_THROUGH,
    alpha: KEEP_ALPHA,
  },
}

type Asked = ReturnType<typeof askedPipelines>

/** The bind group layouts of the capture's passes. */
function skyLightLayouts(device: GPUDevice, shape: AirShape) {
  const layout = (entries: GPUBindGroupLayoutEntry[]) => device.createBindGroupLayout({ entries })
  return {
    skyView: layout(airLayoutEntries(skyViewCapture(shape).bindings, COMPUTE, shape)),
    skyAir: layout(airLayoutEntries(SKY_FACE_AIR, FRAGMENT, shape)),
    skyAirShadowed: layout(airLayoutEntries(SKY_FACE_AIR_SHADOWED, FRAGMENT, shape)),
    fogAir: layout(airLayoutEntries(FOG_FACE_AIR, FRAGMENT, shape)),
    // The face block, and beside it the depth of the sky meshes the fog is laid at (`fogFaceProgram`).
    faceDepth: layout([
      computeUniformEntry(
        0,
        { hasDynamicOffset: true, minBindingSize: FACE_LAYOUT.words * 4 },
        FRAGMENT,
      ),
      computeTextureEntry(1, 'unfilterable-float', '2d', FRAGMENT),
    ]),
    face: layout([
      computeUniformEntry(
        0,
        { hasDynamicOffset: true, minBindingSize: FACE_LAYOUT.words * 4 },
        FRAGMENT,
      ),
    ]),
    /** A picture and its filtering sampler: a face's traced clouds, the sky module's backdrop's
     *  picture (`backdropSampler`). */
    picture: layout([
      computeTextureEntry(0, 'float', '2d', FRAGMENT),
      computeSamplerEntry(1, 'filtering', FRAGMENT),
    ]),
    ...cubeFilterLayouts(device),
  }
}

type SkyLightLayouts = ReturnType<typeof skyLightLayouts>

/** The three face draws: the sky, the fog over it and the clouds' composition. */
function faceDraws(
  device: GPUDevice,
  draw: Asked['draw'],
  layouts: SkyLightLayouts,
  shape: AirShape,
) {
  const module = (label: string, code: string) => device.createShaderModule({ label, code })
  return {
    sky: draw(
      module('Trillion3D sky light sky', skyFaceProgram(shape).code),
      [layouts.skyAir, layouts.face],
      FACE_ENTRIES.sky,
      REPLACE,
      'Trillion3D sky light sky',
    ),
    fog: draw(
      module('Trillion3D sky light fog', fogFaceProgram(shape).code),
      [layouts.fogAir, layouts.face],
      FACE_ENTRIES.fog,
      OVER,
      'Trillion3D sky light fog',
    ),
    compose: draw(
      module('Trillion3D sky light compose', COMPOSE_FACE_CODE),
      [layouts.picture, layouts.face],
      FACE_ENTRIES.compose,
      OVER,
      'Trillion3D sky light compose',
    ),
  }
}

/** The sky table the faces are drawn from, the mips' downsample, the roughness filter and the
 *  harmonics' two sums, the filtered cube's and the captured cube's. */
function filterStages(
  device: GPUDevice,
  compute: Asked['compute'],
  layouts: SkyLightLayouts,
  shape: AirShape,
) {
  return {
    skyView: compute(
      device.createShaderModule({
        label: 'Trillion3D sky light sky table',
        code: skyViewCapture(shape).code,
      }),
      layouts.skyView,
      'skyViewMain',
      'Trillion3D sky light sky table',
    ),
    ...cubeFilterStages(device, compute, layouts),
  }
}

/**
 * THE CAPTURE'S LAYOUTS AND PIPELINES, compiled at once, off the frame — asked before the session's
 * first image, started after it (`askedPipelines`' `swaps`) —: the
 * sky table the sky of the faces reads, the three face draws, the mips' downsample and the filter,
 * and the harmonics' two sums, the air's
 * programs written for `shape`; the clouds' tracing (the clouds part's own, `createCloudTracePass`) is
 * made when first wanted, as the others, one for each key the capture traces with (`cloudTrace`). The
 * cube is read by a sampler that takes the nearest texel and the nearest level, which the face
 * composition's cloud read does not use; the captured cube's harmonics read it bilinearly.
 * `compiling`: whether one of them started after the first image, those made when first wanted
 * included, still compiles; `landed`: whether one landed since it was last asked, told once.
 */
export function createSkyLightPipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  shape: AirShape,
) {
  const layouts = skyLightLayouts(device, shape)
  const { draw, compute, compiled, compiling, landed } = askedPipelines(device, failed, true)
  const module = (label: string, code: string) => device.createShaderModule({ label, code })
  return {
    layouts,
    shape,
    compiling,
    landed,
    /** The sky shaded by the opaque scene (`skyLightShadowFromOpaque`): compiled when first asked, the
     *  unshaded one drawing until it is. */
    skyShadowed: lazily(() =>
      draw(
        module('Trillion3D sky light sky shadowed', skyFaceProgram(shape, true).code),
        [layouts.skyAirShadowed, layouts.face],
        FACE_ENTRIES.sky,
        REPLACE,
        'Trillion3D sky light sky shadowed',
      ),
    ),
    /** The sky module's backdrop as the sky of the faces (`backdropFaceMain`): compiled when first
     *  asked — a backdrop shown, its picture still going up (`prepareBackdrop`) —, the capture
     *  waiting for it where it is handed one (`skyCompiled`). */
    backdropSky: lazily(() =>
      draw(
        module('Trillion3D sky light backdrop', BACKDROP_FACE_CODE),
        [layouts.picture, layouts.face],
        FACE_ENTRIES.backdrop,
        REPLACE,
        'Trillion3D sky light backdrop',
      ),
    ),
    /** The fog laid at the depth of the sky meshes (`skyLightDepthBuffer`): compiled when first asked, the capture waiting for it (`skyCompiled`). */
    fogDepth: lazily(() =>
      draw(
        module('Trillion3D sky light fog depth', fogFaceProgram(shape, true).code),
        [layouts.fogAir, layouts.faceDepth],
        FACE_ENTRIES.fog,
        OVER,
        'Trillion3D sky light fog depth',
      ),
    ),
    pipelines: {
      ...faceDraws(device, draw, layouts, shape),
      ...filterStages(device, compute, layouts, shape),
    },
    /** The light held as a probe's ray (`cappedIrradiance.ts`): compiled when a mirror first reads it. */
    capped: lazily(() => {
      const layout = cappedIrradianceLayout(device)
      const label = 'Trillion3D sky light capped harmonics'
      return {
        layout,
        stage: compute(
          module(label, CAPPED_IRRADIANCE_CODE),
          layout,
          CAPPED_IRRADIANCE_ENTRY,
          label,
        ),
      }
    }),
    cloudTrace: cloudTraces(device, shape, compiled),
  }
}

/** The clouds' tracing of a key, made when first wanted as the capture's other programs
 *  (`compiled`): the faces draw no cloud until it is compiled, the capture keeping its cube. */
function cloudTraces(device: GPUDevice, shape: AirShape, compiled: Asked['compiled']) {
  const traces = new Map<string, ReturnType<typeof createCloudTracePass>>()
  /** The tracing of each key object asked: a frame's readers hold one key, and join its text once. */
  const byKey = new WeakMap<CloudTraceKey, ReturnType<typeof createCloudTracePass>>()
  return (key: CloudTraceKey) => {
    let pass = byKey.get(key)
    if (pass) return pass
    const text = cloudTraceKeyText(key)
    pass = traces.get(text)
    if (!pass) traces.set(text, (pass = createCloudTracePass(device, compiled, key, shape)))
    byKey.set(key, pass)
    return pass
  }
}

/** What `createSkyLightPipelines` made. */
export type SkyLightPipelines = ReturnType<typeof createSkyLightPipelines>
