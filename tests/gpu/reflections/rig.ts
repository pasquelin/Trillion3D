// The engine side of the reflection proofs: a synthetic still frame (flags, normals, base colour,
// depth, lit image, physical lobes, the scene's faces) laid in the engine's own inputs, then the
// engine's kernels run on it as an image runs them: the image staged as the engine stages it — its
// view and turn (`stageReflectionImage`) —, the depth pyramid (`gpu/hiz`), the opaque
// trace, then the lit image kept (`holdLitImage`), adopted as the next image's (`adoptLitImage`). Consecutive
// still images, whose reflection targets are read back to the bit.
import { rigField } from './rigField.ts'
import { rigCache } from './rigCache.ts'
import { clearValueOf } from '../../../packages/sdk-core/src/world/math/packedColour.ts'
import {
  createScreenReflection,
  reflectionsPending,
} from '../../../packages/sdk-browser/src/lighting/reflections/gpu.ts'
import { reflectionGroup } from '../../../packages/sdk-browser/src/lighting/rays/view/group.ts'
import { createHitImprints } from '../../../packages/sdk-browser/src/lighting/reflections/hitImprints.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import {
  createReflectionPipelines,
  encodeReflectionTrace,
} from '../../../packages/sdk-browser/src/modules/reflections/kit.fixture.ts'
import {
  adoptLitImage,
  holdLitImage,
} from '../../../packages/sdk-browser/src/lighting/reflections/litImage.ts'
import { stageReflectionImage } from '../../../packages/sdk-browser/src/lighting/reflections/image.ts'
import type { ReflectionFrame } from '../../../packages/sdk-browser/src/lighting/reflections/viewWrite.ts'
import {
  HDR_FORMAT,
  hdrTargetDescriptor,
} from '../../../packages/sdk-browser/src/scene/targetFormats.ts'
import { usedAxis } from '../../../packages/sdk-browser/src/lighting/reflections/grids.ts'
import { lightProfileStandIn } from '../../../packages/sdk-browser/src/lighting/lightProfile/profileStandIn.ts'
import { noLayerMotion } from '../../../packages/sdk-browser/src/blend/layerMotionHeld.ts'
import { standaloneHiz } from '../../kit/device/standaloneHiz.ts'
import { createDeferredView } from '../../../packages/sdk-browser/src/lighting/deferred/view.ts'
import { createDeferredPlaceholders } from '../../../packages/sdk-browser/src/lighting/deferred/setup.ts'
import {
  createSceneLightContractBuffer,
  uploadSceneLights,
} from '../../../packages/sdk-browser/src/frame/backend/state/lightBuffer.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { TONE_MAPPING_RANK } from '../../../packages/sdk-core/src/scene/core/environment.ts'
import { invertMatrix4 } from '../../../packages/math/src/matrix/matrix4Inverse.ts'
import type { WebgpuLightState } from '../../../packages/sdk-browser/src/frame/backend/state/lights.ts'
import { readTexture } from '../../kit/device/computeReadback.ts'
import { halves, type RigFrame } from './rigFrame.ts'
import { SURFACE_FORMATS } from '../../../packages/sdk-browser/src/materials/surface/surfaceBuffer.ts'
import { PHYSICAL_LOBES_FORMAT } from '../../../packages/sdk-browser/src/materials/surface/physicalLobes.ts'
import { defaultReflections } from '../../../packages/sdk-core/src/contracts/reflectionResolve.ts'
import { skyLightStandIn } from '../../../packages/sdk-browser/src/modules/sky/read/engine.ts'
import {
  blueNoiseTextures,
  noiseViewOn,
} from '../../../packages/sdk-browser/src/gpu/noise/blueNoiseTextures.ts'
import { texelBytesOf } from '../../../packages/sdk-browser/src/gpu/core/textureBytes.ts'
import { WORD_LIGHT_FORMAT } from '../../../packages/sdk-browser/src/gpu/core/lightAtlasFormat.ts'
import { MOVER_LIST_WORDS } from '../../../packages/sdk-browser/src/lighting/movers/moverListWgsl.ts'

/**
 * The frame laid in the device, the engine's kernels built on it. `image` encodes one image; its
 * reflection target (`target`) is read back by `read`, its raw half-float words. `fill` writes
 * every word of the target first — the proofs that ask whether every pixel is written put a NaN
 * there. `planes` is the trace the pyramid is built for (`hizTrace`): the planes the proofs pin, or,
 * false, a walk of the closest depth of each texel's centre.
 */
export async function openRig(device: GPUDevice, frame: RigFrame, planes = true) {
  const [width, height] = frame.size
  const pipelines = await createReflectionPipelines(device)
  if (!pipelines) throw new Error('the reflection kernels do not build')
  const texture = (format: GPUTextureFormat, usage: number, size = [width, height]) =>
    device.createTexture({ size, format, usage })
  const sampled = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  const base = texture(SURFACE_FORMATS[0], sampled)
  const flags = texture(SURFACE_FORMATS[3], sampled)
  const normals = texture(SURFACE_FORMATS[1], sampled)
  // The HDR target of the image's turn, lit each image.
  const hdr = device.createTexture(hdrTargetDescriptor(width, height))
  // No pixel carries the physical lobes: their target is a texel the trace never reads.
  const lobes = texture(PHYSICAL_LOBES_FORMAT, sampled, frame.lobes ? [width, height] : [1, 1])
  // The engine's depth pyramid, its level 0 as the visibility leaves it: the image's depth.
  const { hiz } = await standaloneHiz(device, width, height)
  const depth = hiz.depth()!
  const write = (target: GPUTexture, data: ArrayBufferView<ArrayBuffer>, size = [width, height]) =>
    device.queue.writeTexture(
      { texture: target },
      data,
      { bytesPerRow: size[0] * texelBytesOf(target.format) },
      size,
    )
  write(base, halves(frame.base))
  write(flags, frame.flags)
  write(normals, halves(frame.normals))
  write(hiz.level0, frame.depth)
  if (frame.lobes) write(lobes, frame.lobes)
  // The blue noise made before the inputs name it: the rays are drawn from it, not from its stand-in.
  await blueNoiseTextures(device)
  const store = createSceneLightStore()
  if (frame.environment) store.setEnvironment({ exposure: 1, irradiance: frame.environment })
  const lights = createSceneLightContractBuffer(device, store)
  uploadSceneLights(device, { store, buffer: lights, uploadedEpoch: -1 } as WebgpuLightState)
  const reflection = createScreenReflection(device, width, height, true)
  const targets = { hdrTexture: hdr, hdrView: hdr.createView(), reflection }
  let lit = frame.radiance
  const inverse = new Float64Array(16)
  invertMatrix4(inverse, frame.viewProjection)
  // The lighting's view of the image: the eye, the background, an exposure of one, no display
  // curve.
  const lightView = createDeferredView(device)
  // The words `lightParams` and `display` take, then the sharpening strength, the pre-exposure, the scale shown at and the alpha flag (`DIRECT_AT`).
  const direct = [0, 0, 0, 1, TONE_MAPPING_RANK.none, 0, 0, 0, 0, 1, 1, 0]
  lightView.write(
    inverse,
    [...frame.eye, 1],
    width,
    height,
    clearValueOf(frame.background ?? 0),
    false,
    direct,
  )
  const over = { lightView: lightView.buffer }
  // What each image tells its view: the frame's, no transparent, the settings' defaults (the level's
  // block is the trace's); the lights' epoch moves with `light`.
  const settings = defaultReflections()
  const told: ReflectionFrame = {
    viewProjection: frame.viewProjection,
    eye: frame.eye,
    size: frame.size,
    depthDrawn: true,
    settings,
    front: false,
  }
  // No fog and no bounce probes: the engine's stand-ins, as an image without them binds them.
  const standIns = createDeferredPlaceholders(device)
  // The field the scene stage marches the faces' rays through, of the same faces; none without them.
  const marched = rigField(device, standIns, frame.proxy?.faces)
  // The surface atlas the hits of those rays read (`rigCache.ts`): an imprint set for each face, lit by the face's radiance; the stand-ins, whose
  // tables hold no placement, as an image whose cache is not made binds them, where the frame has no face.
  const imprints = createHitImprints(device)
  let cache: ReturnType<typeof rigCache> | undefined
  try {
    cache = marched.clipmap && rigCache(device, frame.proxy!.faces, marched.clipmap, imprints)
  } catch (error) {
    marched.dispose()
    imprints.dispose()
    throw error
  }
  // A session of no root: the hits' table names no stand-in.
  const rootless = {
    layout: { selectionRoots: [], ranksEpoch: 0 },
  } as unknown as WebgpuPagesRuntime
  const hit = cache?.hit ?? imprints.resources(rootless, WORD_LIGHT_FORMAT)
  const inputs = {
    hit,
    field: marched.field,
    base: base.createView(),
    flags: flags.createView(),
    normals: normals.createView(),
    lobes: lobes.createView(),
    lights,
    fog: { cubemap: standIns.fog.cubemap, sampler: standIns.fog.sampler },
    // No view probes: no vectors, every surface still, as an image without them binds.
    vectors: reflection.noVectors,
    // No layers' motion: the stand-in a set without its target binds (`modules/reflections/traceFrame.ts`).
    layerMotion: noLayerMotion(device),
    // No movers listed: an empty list, as an image where no pose moved binds (`moverListBuffer`).
    movers: device.createBuffer({
      size: MOVER_LIST_WORDS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM,
    }),
    // The blue noise the rays are drawn from.
    blue: noiseViewOn(device),
    // No light pattern nor profile: the stand-ins an image without them binds (`modules/reflections/traceFrame.ts`).
    lightPattern: standIns.lightPattern,
    lightProfile: lightProfileStandIn(device),
  }
  return {
    reflection,
    /** One image: staged, the depth pyramid built, the trace; then, when `radiance`, the lit image
     *  the next image reflects kept. */
    image(radiance = true) {
      // The proof stands in for the engine's frame counter with the images it staged.
      told.frameIndex = reflection.images
      stageReflectionImage(reflection, told)
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      // The visibility's builds once the depth is drawn: its culling layer, then its nearest and
      // the finished depth's farthest.
      hiz.encodePyramid({ pass })
      hiz.planes(planes)
      hiz.encodeFull({ pass })
      pass.end()
      // No sky light: the engine's stand-in, as an image without one binds it.
      const group = reflectionGroup(reflection, depth, over.lightView, skyLightStandIn(device))
      encodeReflectionTrace(
        encoder,
        reflection.traced,
        pipelines,
        inputs,
        group,
        frame.size,
        [settings.block, settings.blockY],
        settings.frontBlock,
        // The grid this image uses, as the frame sizes it (`modules/reflections/traceFrame.ts`).
        [
          usedAxis(frame.size[0], settings.block, settings.frontBlock[0]),
          usedAxis(frame.size[1], settings.blockY, settings.frontBlock[1]),
        ],
        [settings.reconstruction, settings.frontReconstruction],
        !!told.front,
      )
      if (radiance) {
        write(targets.hdrTexture, halves(lit))
        holdLitImage(reflection.lit, told.viewProjection, told.size, told.preExposure)
      }
      device.queue.submit([encoder.finish()])
      adoptLitImage(targets)
    },
    /** The lit image is another from now on: a light changed. */
    light(radiance: Float32Array) {
      lit = radiance
    },
    /** Whether the view holds a lit image of itself (`reflectionsPending`). */
    settled: () => !reflectionsPending(reflection),
    /** Every word of the reflection target set to `word`. */
    fill(word: number) {
      device.queue.writeTexture(
        { texture: reflection.target },
        new Uint16Array(width * height * 4).fill(word),
        { bytesPerRow: width * texelBytesOf(HDR_FORMAT) },
        [width, height],
      )
    },
    /** The reflection target, its raw half-float words. */
    async read() {
      const bytes = await readTexture(device, reflection.target, texelBytesOf(HDR_FORMAT))
      return new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
    },
    dispose() {
      reflection.dispose()
      lights.destroy()
      marched.dispose()
      standIns.dispose()
      imprints.dispose()
      cache?.dispose()
      hiz.dispose()
      lightView.dispose()
      // The HDR target of the next turn: the rig's own, or the one the lit image gave back.
      for (const made of [base, flags, normals, targets.hdrTexture, lobes]) made.destroy()
    },
  }
}
