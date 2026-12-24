// The engine side of the reservoirs' proof (`reservoir-light.gpu.ts`): the compiled ground (`reservoirScene.ts`) under a sky light of
// one radiance in every direction (a given cube of one colour), its indirect light gathered by the reservoirs through the scene's
// triangles (`finalGatherAlgorithm: 'reservoirs'`, `viewProbeHardwareRayTracing`), drawn by `createWorld` on Dawn with the engine's
// runtime kept, held, and the words the lighting reads (`writeIndirectWords`) read back over the whole image: the mean of the irradiance
// they hold, out of the image's pre-exposure. Where the reservoirs do not gather the light — the device grants no ray tracing, the scene holds no
// trace — the reading says why, in words.
import { TOP_QUALITY } from '../../kit/device/proofQuality.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { readViewProbeSetting } from '../../../packages/sdk-core/src/bounce/viewProbeOptions.ts'
import { indirectSourceOf } from '../../../packages/sdk-browser/src/lighting/bounce/screen/cast.ts'
import { heldIndirectWords } from '../../../packages/sdk-browser/src/lighting/bounce/screen/indirectWordsHeld.ts'
import { preExposureOf } from '../../../packages/sdk-browser/src/post/exposure/pre.ts'
import { unpackLight } from '../../../packages/sdk-browser/src/gpu/core/smallFloatWgsl.ts'
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { held } from '../frame/referenceWorld.ts'
import { reservoirGroundManifest } from './reservoirScene.ts'

/** The canvas, CSS and image pixels alike. */
const SIZE = { width: 96, height: 64 }
/** The sky light's radiance, one colour in every direction, its channels apart so that none is read for another. */
export const SKY: readonly [number, number, number] = [0.5, 0.25, 0.125]

/** What the page read: the mean over the image of the irradiance the lighting's words hold, out of the pre-exposure, the pre-exposure, the
 *  source of the indirect light and, where the reservoirs gathered no light, why. */
export type ReservoirReading = {
  held: boolean
  irradiance?: number[]
  preExposure?: number
  source?: string
  missing?: string
}

/** A given cube of one colour all over (`faces`, +x, -x, +y, -y, +z, -z, two texels a side). */
function evenCube([r, g, b]: readonly number[]) {
  const texels = new Float32Array(6 * 4 * 3)
  for (let at = 0; at < 6 * 4; at++) texels.set([r!, g!, b!], at * 3)
  return { size: 2, texels }
}

/** The mean of the lights of every texel of `words`, each unpacked (`unpackLight`), by a compute pass. */
async function meanLight(device: GPUDevice, words: GPUTextureView) {
  const module = device.createShaderModule({
    code: `${wgslModule(unpackLight)}
@group(0) @binding(0) var words:texture_2d<u32>;
@group(0) @binding(1) var<storage,read_write> light:array<f32>;
@compute @workgroup_size(1) fn main(){
 let size=textureDimensions(words);
 var l=vec3f(0.0);
 for(var y=0u;y<size.y;y++){
  var row=vec3f(0.0);
  for(var x=0u;x<size.x;x++){row+=unpackLight(textureLoad(words,vec2u(x,y),0).x);}
  l+=row/f32(size.x);
 }
 l/=f32(size.y);
 light[0]=l.x;light[1]=l.y;light[2]=l.z;
}`,
  })
  const pipeline = await device.createComputePipelineAsync(autoKernel(module))
  return (await computeReadback(device, pipeline, 16, 1, { inputs: [words] })).slice(0, 3)
}

/** The ground under the even sky, its indirect light gathered by the reservoirs, held and read. */
export async function run(): Promise<ReservoirReading> {
  const canvas = new FakeCanvas(document, SIZE, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const kept = runtimeKeepingEngine()
  const world = createWorld(canvas, {
    quality: TOP_QUALITY,
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    engine: kept.factory,
  } as never)
  try {
    await world.ready
    world.exposure = 1
    world.toneMapping = 'none'
    world.vignette = 0
    world.exposureSettings = { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 }
    world.bloom = { bloomQuality: 'off' }
    world.indirectLight = { finalGatherAlgorithm: 'reservoirs', viewProbeHardwareRayTracing: true }
    world.scene.background = math.color('#000000')
    world.scene.sky = {
      sun: false,
      atmosphere: false,
      heightFog: false,
      clouds: false,
      skyLight: { realTimeCapture: false, sourceType: 'specifiedCubemap', cubemap: evenCube(SKY) },
    }
    await world.scene.load(reservoirGroundManifest())
    await world.awaitPages()
    // Straight down at the ground's middle, from five metres: every pixel is ground, twenty metres from its edge at least.
    world.camera.fov = 40
    world.camera.position.set(0, 5, 0.01)
    world.camera.lookAt(0, 0, 0)
    world.camera.updateMatrixWorld(true)
    const reading: ReservoirReading = { held: await held(world) }
    const rt = kept.runtime()
    if (!rt) return { ...reading, missing: 'the engine kept no runtime' }
    reading.source = indirectSourceOf(rt)
    if (reading.source !== 'reservoirs') {
      const traced = readViewProbeSetting(rt, 'viewProbeHardwareRayTracing')
      reading.missing = traced
        ? `the reservoirs gather no light: the indirect light's source is '${reading.source}'`
        : `the device grants no hardware ray tracing (viewProbeHardwareRayTracing held off, 'rayTracingAllowed'): the reservoirs cannot gather, the source is '${reading.source}'`
      return reading
    }
    // The world holds: its last frames are held, none drawn, so the words are the last drawn image's (`IndirectWordsHeld.frame`),
    // an earlier frame than the runtime's.
    const words = heldIndirectWords.get(rt.gpu)
    if (!words || words.frame < 0) {
      reading.missing =
        'the reservoirs wrote no words in any image: their kernels or the scene trace are not there'
      return reading
    }
    reading.preExposure = preExposureOf(rt).now
    const light = await meanLight(rt.gpu.device!, words.view)
    reading.irradiance = light.map((c) => c / reading.preExposure!)
    return reading
  } catch (error) {
    return { held: false, missing: error instanceof Error ? error.stack : String(error) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
