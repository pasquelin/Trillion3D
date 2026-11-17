import { createAirEncoder } from './encode.ts'
import { createAirResources, type AirResources } from './resources.ts'
import { createOpaqueHazeDraw } from './opaqueHaze.ts'
import { createSkyDraw } from './sky.ts'
import type { AirShape } from './shape.ts'
import { listSwapped } from '../deferred/fullscreen.ts'
import { programSwapped, type LandingGate } from '../deferred/compileLedger.ts'

/**
 * THE ATMOSPHERE'S GPU WORK, made once a scene declares an atmosphere and kept while it does:
 * the tables, the passes that build them and the sky's draw.
 *
 * What changes when decides what runs (`createAirEncoder`). Its pipelines compile off the frame,
 * swapped in (`swapped`): the session's first image waits for them, a later one draws no air of
 * this work until all are ready, no frame held.
 */
export function createAtmosphereGpu(
  device: GPUDevice,
  shape: AirShape,
  failed: (error: unknown) => void,
) {
  const resources = createAirResources(device, shape, failed)
  const { asked, skyPipeline } = resources
  const work = createAirEncoder(device, resources)
  const draw = createSkyDraw(resources, () => work.groups)
  const opaque = createOpaqueHazeDraw(device, resources, () => work.groups, failed)
  /** Every pipeline the air draws with, listed once: the sky's draw, each compute pass, then the
   *  haze marched on the opaque surfaces where the shape marches it. */
  const stages = [
    skyPipeline,
    ...asked.map((pass) => pass.pipeline),
    ...(opaque ? [opaque.pipeline] : []),
  ]

  return {
    /** Whether every pipeline is compiled: until then the image draws no air of this work. A pure
     *  read, it starts nothing. */
    get ready() {
      for (const stage of stages) if (!stage.ready) return false
      return true
    },
    /** Whether every pipeline is compiled, each not compiled swapped in (`listSwapped`): asked for the
     *  session's first image, which waits for it; started after it, no frame held, a page's read
     *  waiting for it and its landing telling `gate`, so a view at rest is drawn again with it. */
    swapped: (device: GPUDevice, gate: LandingGate) => listSwapped(device, stages, gate),
    /** Whether the sky's draw that holds its light out is compiled, swapped in as `swapped`: the
     *  sky is drawn by no image that holds it out until it landed. */
    holdoutSwapped: (device: GPUDevice, gate: LandingGate) =>
      programSwapped(device, resources.skyHoldoutPipeline(), gate),
    ...airVariants(resources),
    /** The tables and the volume of this image, built on `encoder`: the air's tables when the air
     *  changed, the sky around the eye and the haze every image — and the copy of the harmonics,
     *  read back once the image is submitted. */
    encode: work.encode,
    /** The sky over the lit image where no surface was drawn, `width × height` pixels of `hdr`, its
     *  march jittered by `noise` where it is marched. */
    drawSky: draw,
    /** The haze marched on the opaque surfaces over the lit image, where the shape asks for it
     *  (`aerialFastOnOpaque` off); none otherwise (`createOpaqueHazeDraw`). */
    drawOpaqueHaze: opaque?.draw,
    /** The shape the passes were made for. */
    shape,
    /** The buffer of the image's frame (`writeAirFrame`), written by `encode`: what the cloud
     *  shadow maps' trace reads of the camera. */
    get frameBuffer() {
      return resources.frameBuffer
    },
    /** The volume of the haze, a 3D texture the haze pass wrote this image: what the fog pass samples
     *  (`hazeSampledWgsl`). */
    get hazeVolume() {
      return resources.hazeVolume
    },
    /** The tables the sky light's capture reads, with the sampler they are read through. */
    get tables() {
      return tablesOf(resources)
    },
    /** The buffer of the volumes the clouds read besides the haze — the haze's light alone, the air's
     *  alone, the haze around the capture's place —, made when first read; their cells are the
     *  main volume's (`AirShape.aerial`). */
    get volumes() {
      return resources.volumes
    },
    dispose() {
      resources.dispose()
    },
  }
}

/** The air's variants (`createAtmosphereGpu`), the haze apart and the capture's volume the clouds
 *  ask, each compiled only where it is wanted. */
function airVariants(resources: AirResources) {
  return {
    /** Whether the variant `name` (the haze apart, the capture's volume) the clouds ask is compiled,
     *  swapped in where it is not (`programSwapped`): asked for the session's first image, which
     *  waits for it; started after it, no frame held — the image builds the air as the last one did
     *  until it landed, the plain haze in place of the one apart, the capture's volume left as the
     *  last build wrote it —, its landing telling `gate`. */
    variantSwapped: (
      device: GPUDevice,
      gate: LandingGate,
      name: 'hazeSeparate' | 'capture360',
    ) => programSwapped(device, resources.pass(name).pipeline, gate),
    /** The pipeline of the variant `name`, its compile started now off the frame where it was not,
     *  no frame waiting for it: what a sky not shown yet warms before any image asks it
     *  (`variantSwapped`), and what an image reads to build it. */
    variant: (name: 'hazeSeparate' | 'capture360') => resources.pass(name).pipeline,
  }
}

/** The tables the sky light's capture reads, with the sampler they are read through. */
function tablesOf({ tables, sampler }: AirResources) {
  return {
    transmittance: tables.transmittance.view,
    multiScatter: tables.multiScatter.view,
    sampler,
  }
}

/** The atmosphere's GPU work (`createAtmosphereGpu`). */
export type AtmosphereGpu = ReturnType<typeof createAtmosphereGpu>
