import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { KEEP_ALPHA, LIGHT_THROUGH } from '../../../materials/surface/materialBlending.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { askedWhileLoading } from '../../../lighting/deferred/compileLedger.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { resetHistory, stampRecord, type StampKind } from '../../../gpu/core/stampOnSubmit.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import { drawFullscreenTriangle, FULLSCREEN_ENTRY } from '../../../gpu/shader/fullscreenTriangle.ts'
import { CUBE_FACES, SKY_LIGHT_CUBE_FORMAT } from './layout.ts'
import {
  SKY_MESH_CODE,
  SKY_MESH_DEPTH_ENTRY,
  SKY_MESH_DEPTH_FORMAT,
  SKY_MESH_ENTRY,
  SKY_MESH_LAYOUT,
} from './skyMeshWgsl.ts'

/**
 * THE SKY MESHES' CUBE: the image of the sky meshes (the surfaces of a sky material), drawn alone from the sky light's place through the
 * six cameras of a cube (`../frame/encodeSkyMeshes.ts`), kept a layer a face, its alpha what the meshes let through of what
 * lies behind them (the image's own: 1 where no mesh is, 0 under an opaque one). The real-time capture lays the faces from it over what
 * the face holds — the sky module's backdrop, as the image's sky pass draws it first, or a clear black — in the place of the atmosphere
 * while the scene has a sky material (`drawFace`, `captureFaces.ts`). With the depth buffer
 * (`skyLightDepthBuffer`) the cube keeps beside it the depth of each camera, a layer a face, which the fog over the faces reads
 * (`depthLayer`). Its programs are asked before the session's first image and started after it (`askedWhileLoading`): a sky surface
 * that appears later, or the depth buffer switched on, holds no frame — the faces are drawn again until they land, nothing taken
 * meanwhile (`copyIn`).
 */
export interface SkyMeshes {
  /** The cube's side, the real-time capture's. */
  readonly width: number
  /** Whether every face holds an image, and its draw into a face is compiled. */
  readonly ready: boolean
  /** Counts the changes of what the cube holds: an image taken into a face, a face given up. */
  readonly revision: number
  /** Face `face` holds no image any more (the meshes it showed are gone): the cube is not whole until it is drawn again. */
  drop(face: number): void
  /** Whether the cube keeps the depth of the meshes (`skyLightDepthBuffer`). */
  readonly depthBuffer: boolean
  /** Face `face` taken from the lit image `lit` of its camera, `drawn` pixels of a target of `allocated` (`HdrViewsJob.copy`), and,
   *  with the depth buffer, its depth from `depth` of the same camera, once every program of the cube is compiled. Whether it waits
   *  for one still compiling: nothing is taken, and the face is drawn again at the next image; one refused waits for its retry,
   *  whose landing redraws the view. */
  copyIn(
    encoder: GPUCommandEncoder,
    face: number,
    lit: GPUTextureView,
    drawn: readonly number[],
    allocated: readonly number[],
    depth?: GPUTextureView,
  ): boolean
  /** The depth of face `face`: a texture of the cube's side, the hardware depth of its camera, zero where no mesh was drawn; none without the depth buffer. */
  depthLayer(face: number): GPUTextureView | undefined
  /** Face `face` of the real-time capture laid in `pass`, open over the face: its layer multiplied by `preExposure` added to what the
   *  pass holds there times what the meshes let through of it. */
  drawFace(pass: GPURenderPassEncoder, face: number, preExposure: number): void
  dispose(): void
}

/** What the copies write: into a layer, the colour and what it lets through; into a face of the capture, the colour added to what lies
 *  there times what it lets through, the face's alpha left (`LIGHT_THROUGH`, as the fog and the clouds are laid); the depth's one channel. */
const COLOUR_TARGET: GPUColorTargetState = { format: SKY_LIGHT_CUBE_FORMAT }
const OVER_TARGET: GPUColorTargetState = {
  format: SKY_LIGHT_CUBE_FORMAT,
  writeMask: 7,
  blend: { color: LIGHT_THROUGH, alpha: KEEP_ALPHA },
}
const DEPTH_TARGET: GPUColorTargetState = { format: SKY_MESH_DEPTH_FORMAT, writeMask: 1 }

/** Every face's bit. */
const ALL_FACES = (1 << CUBE_FACES) - 1

/** One program of the cube: its pipeline, compiled off the frame — asked before the session's first image, started after it, no
 *  frame held (`askedWhileLoading`) —, and a bind group for each block, made again only where its source or the pipeline moved. */
function copyStage(
  device: GPUDevice,
  module: GPUShaderModule,
  entryPoint: string,
  target: GPUColorTargetState,
  groups: number,
) {
  const prepared = preparedPipeline(device, {
    label: `Trillion3D sky meshes ${entryPoint}`,
    layout: 'auto',
    vertex: { module, entryPoint: FULLSCREEN_ENTRY },
    fragment: { module, entryPoint, targets: [target] },
  })
  askedWhileLoading(device, prepared)
  return {
    prepared,
    groups: Array.from({ length: groups }, () => createCachedGroup()),
    layout: undefined as GPUBindGroupLayout | undefined,
  }
}
type CopyStage = ReturnType<typeof copyStage>

/** The cube of `width` pixels a side: its texture and its layers, with `depthBuffer` its depth beside it, its programs, the blocks of
 *  its copies and the words they are written from, and which faces hold an image (`written`, a bit each). */
function cubeOf(device: GPUDevice, width: number, depthBuffer: boolean) {
  const cube = (label: string, format: GPUTextureFormat) =>
    device.createTexture({
      label,
      size: { width, height: width, depthOrArrayLayers: CUBE_FACES },
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
  const layersOf = (texture: GPUTexture) =>
    Array.from({ length: CUBE_FACES }, (_, face) =>
      texture.createView({ dimension: '2d', baseArrayLayer: face, arrayLayerCount: 1 }),
    )
  const texture = cube('Trillion3D sky meshes', SKY_LIGHT_CUBE_FORMAT)
  const depthTexture = depthBuffer
    ? cube('Trillion3D sky meshes depth', SKY_MESH_DEPTH_FORMAT)
    : undefined
  const module = device.createShaderModule({ label: 'Trillion3D sky meshes', code: SKY_MESH_CODE })
  const block = () =>
    device.createBuffer({
      label: 'Trillion3D sky meshes block',
      size: SKY_MESH_LAYOUT.words * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
  return {
    device,
    width,
    texture,
    layers: layersOf(texture),
    depthTexture,
    depthLayers: depthTexture && layersOf(depthTexture),
    colour: copyStage(device, module, SKY_MESH_ENTRY, COLOUR_TARGET, CUBE_FACES),
    over: copyStage(device, module, SKY_MESH_ENTRY, OVER_TARGET, CUBE_FACES),
    depth: depthBuffer
      ? copyStage(device, module, SKY_MESH_DEPTH_ENTRY, DEPTH_TARGET, CUBE_FACES)
      : undefined,
    sampler: postSamplers(device).clamped,
    blocks: Array.from({ length: 2 * CUBE_FACES }, block),
    words: new Float32Array(SKY_MESH_LAYOUT.words),
    written: 0,
    revision: 0,
  }
}
type Cube = ReturnType<typeof cubeOf>

/** The block `at` of `c` written with `scale`: the share of the source image the copy reads, whether it is turned, the factor it is
 *  multiplied by. */
function writeBlock(c: Cube, at: number, scale: readonly [number, number, number, number]) {
  c.words.set(scale, SKY_MESH_LAYOUT.at.scale)
  c.words[SKY_MESH_LAYOUT.at.side] = 1 / c.width
  c.device.queue.writeBuffer(c.blocks[at], 0, c.words)
}

/** The pipeline of `stage` and its group `at` over `entries` of `source`; none while the program compiles — never asked here, which
 *  would hold the frames for it (`PreparedPipeline.get`). */
function bound(
  c: Cube,
  stage: CopyStage,
  at: number,
  source: GPUTextureView,
  entries: GPUBindGroupEntry[],
) {
  if (!stage.prepared.ready) return undefined
  const pipeline = stage.prepared.get()!
  stage.layout ??= pipeline.getBindGroupLayout(0)
  return {
    pipeline,
    group: stage.groups[at % CUBE_FACES](c.device, stage.layout, [source], () => entries),
  }
}

/** One copy by `stage`: `entries` over the block `at` of the source, into `target`; false while the program is still compiling. */
function copy(
  c: Cube,
  stage: CopyStage,
  encoder: GPUCommandEncoder,
  at: number,
  source: GPUTextureView,
  target: GPUTextureView,
  entries: GPUBindGroupEntry[],
) {
  const made = bound(c, stage, at, source, entries)
  if (!made) return false
  drawFullscreenTriangle(
    encoder,
    {
      label: 'Trillion3D sky meshes copy',
      colorAttachments: [
        {
          view: target,
          loadOp: 'clear',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          storeOp: 'store',
        },
      ],
    },
    made.pipeline,
    made.group,
  )
  return true
}

const blockEntry = (c: Cube, at: number): GPUBindGroupEntry => ({
  binding: 2,
  resource: { buffer: c.blocks[at] },
})

/** Whether every program of `c` is compiled: the faces are taken only then, so the cube is whole with every face drawn by the same
 *  programs, and its draw into the capture with them. */
const compiled = ({ colour, over, depth }: Cube) =>
  colour.prepared.ready && over.prepared.ready && (!depth || depth.prepared.ready)

/** Whether a program of `c` still compiles (a refused one does not: its retry, landing, redraws the view). */
const compiling = ({ colour, over, depth }: Cube) =>
  colour.prepared.pending || over.prepared.pending || !!depth?.prepared.pending

/** `SkyMeshes.copyIn` of the cube `c`. */
function copyFace(
  c: Cube,
  encoder: GPUCommandEncoder,
  face: number,
  lit: GPUTextureView,
  drawn: readonly number[],
  allocated: readonly number[],
  depthImage?: GPUTextureView,
) {
  if (!compiled(c)) return compiling(c)
  writeBlock(c, face, [drawn[0] / allocated[0], drawn[1] / allocated[1], 1, 1])
  const copied = copy(c, c.colour, encoder, face, lit, c.layers[face], [
    { binding: 0, resource: lit },
    { binding: 1, resource: c.sampler },
    blockEntry(c, face),
  ])
  // The depth is taken in the same image as the colour: a face counts as held once both are.
  const depthCopied =
    !c.depth ||
    (!!depthImage &&
      copy(c, c.depth, encoder, face, depthImage, c.depthLayers![face], [
        { binding: 3, resource: depthImage },
        blockEntry(c, face),
      ]))
  // The face is held once the encoder that copies it is submitted: one dropped leaves the cube as it was.
  if (copied && depthCopied) {
    const held = stampRecord(encoder, c, FACES)
    held.faces |= 1 << face
    held.count++
  }
  return false
}

/** The faces an encoder copied into a cube, and how many copies: the cube's once it is submitted
 *  (`stampRecord`), each copy a revision — one record an encoder, no closure a face. */
type CopiedFaces = { faces: number; count: number }
const FACES: StampKind<Cube, CopiedFaces> = {
  make: () => ({ faces: 0, count: 0 }),
  clear(copied) {
    copied.faces = 0
    copied.count = 0
  },
  apply(c, copied) {
    c.written |= copied.faces
    c.revision += copied.count
  },
}

/** `SkyMeshes.drawFace` of the cube `c`. */
function drawFaceOf(c: Cube, pass: GPURenderPassEncoder, face: number, preExposure: number) {
  const at = CUBE_FACES + face
  writeBlock(c, at, [1, 1, 0, preExposure])
  const made = bound(c, c.over, at, c.layers[face], [
    { binding: 0, resource: c.layers[face] },
    { binding: 1, resource: c.sampler },
    blockEntry(c, at),
  ])
  if (!made) return
  pass.setPipeline(made.pipeline)
  pass.setBindGroup(0, made.group)
  pass.draw(3)
}

/** The cube of `width` pixels a side: its texture, with `depthBuffer` its depth beside it, its programs and the blocks of its copies. */
export function createSkyMeshes(device: GPUDevice, width: number, depthBuffer: boolean): SkyMeshes {
  const c = cubeOf(device, width, depthBuffer)
  return {
    width,
    depthBuffer,
    get ready() {
      return c.written === ALL_FACES && c.over.prepared.ready
    },
    get revision() {
      return c.revision
    },
    drop(face) {
      // A copy in flight holds the face as it was: none of the cube's lands (`resetHistory`).
      resetHistory(c)
      if (!(c.written & (1 << face))) return
      c.written &= ~(1 << face)
      c.revision++
    },
    copyIn: (encoder, face, lit, drawn, allocated, depthImage) =>
      copyFace(c, encoder, face, lit, drawn, allocated, depthImage),
    depthLayer: (face) => c.depthLayers?.[face],
    drawFace: (pass, face, preExposure) => drawFaceOf(c, pass, face, preExposure),
    // The commands of this image may still name them: they go once it is submitted (`retire`).
    dispose: () => {
      for (const resource of [c.texture, c.depthTexture, ...c.blocks])
        if (resource) retire(device, resource)
    },
  }
}
