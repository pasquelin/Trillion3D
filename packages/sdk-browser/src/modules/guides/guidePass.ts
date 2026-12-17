import { OVER, STRAIGHT_OVER } from '../../materials/surface/materialBlending.ts'
import type { GuideSet } from './guideSet.ts'
import { createGridLayer } from './guideGridPass.ts'
import {
  GUIDE_CORNER_FLOATS,
  GUIDE_INSTANCE_FLOATS,
  createGuidePacking,
  type GuidePacking,
} from './guidePack.ts'
import { GUIDE_UNIFORM_FLOATS, GUIDE_WGSL, writeGuideView } from './guideShaders.ts'
import { preparedPipeline, UNCULLED_TRIANGLES } from '../../lighting/deferred/fullscreen.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
import {
  askedWhileLoading,
  swappedPipeline,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { GUIDE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import {
  releaseSized,
  sizedTexture,
  type SizedTexture,
  type SizedTextureSpec,
} from '../../gpu/core/sizedTexture.ts'
import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { DEPTH_CLEAR } from '../../camera/depthConvention.ts'
import { CORNER_STRIDE, STRIDE, createVertexPair } from './vertexPair.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** The vertex layouts: a segment an instance — its ends, the colour of each, its width —, a face's
 *  corner a vertex. */
const SEGMENTS: GPUVertexBufferLayout = {
  arrayStride: STRIDE,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'unorm8x4' },
    { shaderLocation: 4, offset: 28, format: 'unorm8x4' },
    { shaderLocation: 3, offset: 32, format: 'float32' },
  ],
}
const CORNERS: GPUVertexBufferLayout = {
  arrayStride: CORNER_STRIDE,
  stepMode: 'vertex',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'unorm8x4' },
  ],
}
/** Over what is drawn, by its alpha: a translucent face. */
const FACE_OVER: GPUBlendState = { color: STRAIGHT_OVER, alpha: OVER }

/** A way a guide is drawn: segments or `faces`, in the scene or in the `front`, opaque or
 *  `blend`ed — a translucent face, tested against the foreground's depth and writing none. */
type Way = { faces: boolean; front: boolean; blend: boolean }
const wayId = ({ faces, front, blend }: Way) =>
  Number(faces) + 2 * Number(front) + 4 * Number(blend)
/** Every way, by its id: asked each image without a key made. */
const WAYS: readonly Way[] = Array.from({ length: 8 }, (_, id) => ({
  faces: (id & 1) !== 0,
  front: (id & 2) !== 0,
  blend: (id & 4) !== 0,
}))

/** The pipeline of `way` on `module` and `layout`. */
function guidePipeline(
  device: GPUDevice,
  layout: GPUPipelineLayout,
  module: GPUShaderModule,
  way: Way,
) {
  const { faces, front, blend } = way
  return preparedPipeline(device, {
    label: `${GUIDE_PASS}${faces ? ' faces' : ''}${front ? ' foreground' : ''}${blend ? ' blended' : ''}`,
    layout,
    vertex: {
      module,
      entryPoint: faces ? 'faceMain' : 'vertexMain',
      buffers: [faces ? CORNERS : SEGMENTS],
    },
    fragment: {
      module,
      entryPoint: front ? 'foregroundMain' : 'fragmentMain',
      targets: [{ format: 'rgba8unorm', ...(blend ? { blend: FACE_OVER } : {}) }],
    },
    primitive: UNCULLED_TRIANGLES,
    // The foreground's own depth: its guides hide one another, nothing of the scene does; a
    // translucent face is hidden by the opaque ones in front of it, and hides none.
    depthStencil: front
      ? { format: DEPTH_FORMAT, depthWriteEnabled: !blend, depthCompare: 'greater' }
      : undefined,
  })
}

/** The guide pass's group layout and its programs, each compiled off the frame: the segments of
 *  the scene (`segments`) started at once, the world holding a guide, shown or not
 *  (`askGuidePass`), no frame waiting for it; every program swapped in at the first image that
 *  draws with it (`program`). */
function createGuidePrograms(device: GPUDevice, gate: LandingGate) {
  const module = device.createShaderModule({ label: GUIDE_PASS, code: GUIDE_WGSL })
  const layout = device.createBindGroupLayout({
    label: GUIDE_PASS,
    entries: [
      computeBufferEntry(0, 'uniform', GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT),
      computeTextureEntry(1, 'depth', '2d', GPUShaderStage.FRAGMENT),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const made = preparedPipelines(
    (way: Way) => guidePipeline(device, pipelineLayout, module, way),
    wayId,
  )
  /** The program of `way`, none while it compiles — swapped in (`programSwapped`): asked for the
   *  session's first image, which waits for it; started after it, no frame held, a page's read
   *  waiting for it and its landing telling `gate`, so a view at rest is drawn again with it. */
  const program = (faces: boolean, front: boolean, blend = false) => {
    const way = made.of(WAYS[wayId({ faces, front, blend })]!)
    return swappedPipeline(device, way, gate)
  }
  const segments = made.of(WAYS[wayId({ faces: false, front: false, blend: false })]!).start()
  return { layout, program, segments }
}

const { target: guideTarget, descriptor: GUIDE } = loadedColourTarget(GUIDE_PASS)
const frontDepth: GPURenderPassDepthStencilAttachment = {
  view: undefined as never,
  depthLoadOp: 'clear',
  depthClearValue: DEPTH_CLEAR,
  depthStoreOp: 'discard',
}
/** The foreground's depth: at the display's size, made while a guide of it is shown; its spec made
 *  at the first, once — the usage flags are the device's globals. */
let frontSpec: SizedTextureSpec | undefined
const frontDepthSpec = () =>
  (frontSpec ??= {
    label: `${GUIDE_PASS} foreground depth`,
    format: DEPTH_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
const FRONT: GPURenderPassDescriptor = frameRecord({
  label: `${GUIDE_PASS} foreground`,
  colorAttachments: [guideTarget],
  depthStencilAttachment: frontDepth,
})

/** What a packing's buffers hold, as its last whole upload left them: what is drawn. */
type Held = Pick<GuidePacking, 'count' | 'corners' | 'opaque' | 'anchor'>
/** Buffers that hold nothing. */
const EMPTY: Held = { count: 0, corners: 0, opaque: 0, anchor: new Float64Array(3) }

/**
 * A packing's instances and corners (`createVertexPair`), uploaded only when it changed
 * (`GuidePacking.stamp`): whole when it was packed whole since, else only the instances rewritten
 * in place — at the last stamp alone where the buffers hold the one it follows
 * (`GuidePacking.newest`), every one since the whole packing where they hold an older one
 * (`GuidePacking.dirty`). A growth refused, the packing keeps drawing what it held (`held`),
 * `refused` is told the reason once until one grows again — the session never refused for it —,
 * and the next image asks again.
 */
function packingVertices(device: GPUDevice, label: string, refused: (reason: string) => void) {
  const buffers = createVertexPair(device, label)
  let uploaded = -1,
    packs = -1,
    told = false
  const held: Held = { count: 0, corners: 0, opaque: 0, anchor: new Float64Array(3) }
  /** `packed` uploaded whole into buffers grown for it; false where they were not, the reason told
   *  once until a packing is uploaded whole again. */
  const whole = (packed: GuidePacking) => {
    const reason = buffers.grow(packed)
    if (reason !== undefined) {
      if (!told) refused(reason)
      told = true
      return false
    }
    told = false
    const { instances, corners } = buffers
    if (packed.count)
      device.queue.writeBuffer(instances, 0, packed.data, 0, packed.count * GUIDE_INSTANCE_FLOATS)
    if (packed.corners)
      device.queue.writeBuffer(corners, 0, packed.faces, 0, packed.corners * GUIDE_CORNER_FLOATS)
    held.count = packed.count
    held.corners = packed.corners
    held.opaque = packed.opaque
    held.anchor.set(packed.anchor)
    packs = packed.packs
    return true
  }
  return {
    /** `packed` uploaded, whole or by the instances rewritten in place: what the buffers hold. */
    upload(packed: GuidePacking): Held {
      if (uploaded === packed.stamp) return held
      const [from, to] = uploaded === packed.follows ? packed.newest : packed.dirty
      if (packs !== packed.packs) {
        if (!whole(packed)) return held
      } else if (to > from)
        device.queue.writeBuffer(
          buffers.instances,
          from * STRIDE,
          packed.data,
          from * GUIDE_INSTANCE_FLOATS,
          (to - from) * GUIDE_INSTANCE_FLOATS,
        )
      uploaded = packed.stamp
      return held
    },
    /** The two buffers, as the last upload left them. */
    buffers,
    drop() {
      buffers.drop()
      uploaded = packs = -1
      held.count = held.corners = held.opaque = 0
    },
  }
}

/** The programs one layer of one view draws with: segments, opaque faces, translucent faces, each
 *  null when it draws none of them. */
type Programs = {
  segments: GPURenderPipeline | null
  faces: GPURenderPipeline | null
  blended: GPURenderPipeline | null
}

/** The view uniform a packing is drawn with: what `writeGuideView` writes, read each image. */
type ViewOf = {
  camera: { viewProjection: ArrayLike<number> }
  size: readonly number[]
  pixelRatio: number
  jitter: ArrayLike<number>
  scene: ArrayLike<number> | undefined
}

/** The segments and opaque faces `vertices` hold (`packed`), or their translucent faces
 *  (`blended`), with `group` bound, over `pass`'s target. */
function drawPacking(
  pass: GPURenderPassEncoder,
  group: GPUBindGroup,
  vertices: ReturnType<typeof packingVertices>,
  packed: Held,
  drawn: Programs,
  blended: boolean,
) {
  pass.setBindGroup(0, group)
  if (blended) {
    if (packed.corners === packed.opaque) return
    pass.setPipeline(drawn.blended!)
    pass.setVertexBuffer(0, vertices.buffers.corners)
    pass.draw(packed.corners - packed.opaque, 1, packed.opaque)
    return
  }
  if (packed.count) {
    pass.setPipeline(drawn.segments!)
    pass.setVertexBuffer(0, vertices.buffers.instances)
    pass.draw(6, packed.count)
  }
  if (packed.opaque) {
    pass.setPipeline(drawn.faces!)
    pass.setVertexBuffer(0, vertices.buffers.corners)
    pass.draw(packed.opaque)
  }
}

/**
 * One packing's buffers — its uniform (the view, at its own anchor), its instances and corners
 * (`packingVertices`) — and the groups binding the uniform and each view's scene depth.
 */
function createPackingBuffers(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  label: string,
  refused: (reason: string) => void,
) {
  let uniform: GPUBuffer | undefined, group: GPUBindGroup | undefined
  const view = new Float32Array(GUIDE_UNIFORM_FLOATS)
  /** One group a depth target, kept as long as it: every view draws the shared guides each image
   *  through its own depth, and a resize gives a depth a new view (`gpu/bind/bindIdentity.ts`, its
   *  one exception). Disposed, the packing's buffers are never drawn again: made anew, groups too. */
  const groups = new WeakMap<GPUTextureView, GPUBindGroup>()
  const vertices = packingVertices(device, label, refused)
  return {
    /** The uniform made at the first image, then the packing's vertices uploaded: what its
     *  buffers hold (`packingVertices`). */
    upload(packed: GuidePacking) {
      uniform ??= uniformBuffer(device, label, GUIDE_UNIFORM_FLOATS * 4)
      return vertices.upload(packed)
    },
    /** The group of `depth`, the view written (`writeGuideView`) at the anchor of what the
     *  buffers hold (`packed`), after an upload. */
    prepare(packed: Held, depth: GPUTextureView, of: ViewOf) {
      group = groups.get(depth)
      if (!group) {
        group = device.createBindGroup({
          layout,
          entries: sequentialEntries([{ buffer: uniform! }, depth]),
        })
        groups.set(depth, group)
      }
      const [width, height] = of.size
      writeGuideView(
        view,
        of.camera.viewProjection,
        packed.anchor,
        width!,
        height!,
        of.pixelRatio,
        of.jitter,
        of.scene,
      )
      device.queue.writeBuffer(uniform!, 0, view)
    },
    /** Its segments and opaque faces, or its translucent faces (`blended`), over the pass's target. */
    draw: (pass: GPURenderPassEncoder, packed: Held, drawn: Programs, blended: boolean) =>
      drawPacking(pass, group!, vertices, packed, drawn, blended),
    /** The bytes its uniform and its vertices hold. */
    get bytes() {
      return (uniform?.size ?? 0) + vertices.buffers.bytes
    },
    dispose() {
      uniform?.destroy()
      vertices.drop()
      uniform = group = undefined
    },
  }
}
type PackingBuffers = ReturnType<typeof createPackingBuffers>

/** The opaque parts then the translucent faces. */
const BOTH = [false, true] as const

/** Whether a packing, or what its buffers hold, has anything to draw. */
const drawsAny = (packed: Held) => packed.count + packed.corners > 0

/** The programs a layer draws with what the buffers of `shared` and `own` hold, in the foreground
 *  or not: none while one compiles, the layer then left to a later image. */
function programsOf(
  programs: ReturnType<typeof createGuidePrograms>,
  [shared, own]: readonly Held[],
  front: boolean,
  into: Programs,
) {
  const segments = shared!.count + own!.count > 0,
    faces = shared!.opaque + own!.opaque > 0,
    blended = shared!.corners - shared!.opaque + own!.corners - own!.opaque > 0
  into.segments = segments ? (programs.program(false, front) ?? null) : null
  into.faces = faces ? (programs.program(true, front) ?? null) : null
  into.blended = blended ? (programs.program(true, front, true) ?? null) : null
  return (!segments || into.segments) && (!faces || into.faces) && (!blended || into.blended)
}

/** A view's record, written at each image (`writeView`). */
const viewOf = (): ViewOf => ({
  camera: { viewProjection: [] },
  size: [],
  pixelRatio: 1,
  jitter: [],
  scene: undefined,
})

/** The view an image draws its guides through, written into `of`: nothing allocated. */
function writeView(
  of: ViewOf,
  camera: ViewOf['camera'],
  size: readonly number[],
  pixelRatio: number,
  jitter: ArrayLike<number>,
  scene: ArrayLike<number> | undefined,
) {
  of.camera = camera
  of.size = size
  of.pixelRatio = pixelRatio
  of.jitter = jitter
  of.scene = scene
}

/** Each packing's buffers, made at its first image and dropped once it draws nothing, and its
 *  layers drawn from them. */
function createPackings(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  refused: (reason: string) => void,
) {
  const buffers = new Map<GuidePacking, PackingBuffers>()
  const buffersOf = (packed: GuidePacking) => {
    let made = buffers.get(packed)
    if (!made)
      buffers.set(packed, (made = createPackingBuffers(device, layout, GUIDE_PASS, refused)))
    return made
  }
  return {
    drop(packed: GuidePacking) {
      buffers.get(packed)?.dispose()
      buffers.delete(packed)
    },
    /** `packed` uploaded where it draws anything or has buffers: what they hold now. */
    upload: (packed: GuidePacking) =>
      drawsAny(packed) || buffers.has(packed) ? buffersOf(packed).upload(packed) : EMPTY,
    /** One layer of `packs` drawn in a pass of its own over the target, as their buffers hold them
     *  (`held`): the scene's, or the foreground's on its own depth `front`; the opaque parts first,
     *  the translucent after. */
    drawLayer(
      encoder: GPUCommandEncoder,
      packs: readonly GuidePacking[],
      held: readonly Held[],
      [depth, of, drawn]: readonly [GPUTextureView, ViewOf, Programs],
      front: SizedTexture | undefined,
    ) {
      for (let k = 0; k < packs.length; k++)
        if (drawsAny(held[k]!)) buffersOf(packs[k]!).prepare(held[k]!, depth, of)
      if (front) frontDepth.view = front.view
      const pass = encoder.beginRenderPass(front ? FRONT : GUIDE)
      for (const blended of BOTH)
        for (let k = 0; k < packs.length; k++)
          if (drawsAny(held[k]!)) buffers.get(packs[k]!)!.draw(pass, held[k]!, drawn, blended)
      pass.end()
    },
    /** The bytes every packing's buffers hold. */
    get bytes() {
      let bytes = 0
      for (const made of buffers.values()) bytes += made.bytes
      return bytes
    },
    dispose() {
      for (const made of buffers.values()) made.dispose()
      buffers.clear()
    },
  }
}

/** A display's size, as a sized texture reads it (`sizedTexture`, which copies the size it makes at). */
type Size = readonly [number, number]

/** The depth each view's foreground is ordered in, at its display's size, kept under the view's
 *  key while it draws one, released once it draws none or leaves. */
function createFrontDepths(device: GPUDevice) {
  const fronts = new Map<object, SizedTexture>()
  /** `key`'s view's depth released: none held for it any more. */
  const release = (key: object) => {
    const held = fronts.get(key)
    fronts.delete(key)
    return releaseSized(device, held)
  }
  return {
    /** The depth of `key`'s view at `size` while it `shows` a guide of the foreground. */
    of(key: object, size: readonly number[], shows: boolean) {
      if (!shows) return release(key)
      const made = sizedTexture(device, fronts.get(key), size as Size, frontDepthSpec())
      if (made) fronts.set(key, made)
      else fronts.delete(key)
      return made
    },
    release,
    dispose() {
      for (const key of [...fronts.keys()]) release(key)
    },
  }
}

/** A view the pass draws for: the camera it looks through, whose own guides it draws beside every
 *  view's (`GuideLayer.camera`), and the key its depth of the foreground is kept under — one a
 *  view, at its size (`viewKey`). */
export type GuideViewer = { camera: object | undefined; key: object }

/** The camera each view looks through, by its key (`GuideViewer`), and the packings of each
 *  camera's own guides the pass draws: a camera's are dropped (`drop`) once no view looks through
 *  it — its views left (`release`) or turned to another camera. Nothing allocated but for a new
 *  camera. */
function createCameraPackings(drop: (packed: GuidePacking) => void) {
  const looking = new Map<object, object>(),
    packings = new Map<object, GuidePacking[]>()
  const release = (key: object) => {
    const camera = looking.get(key)
    if (!camera) return
    looking.delete(key)
    for (const other of looking.values()) if (other === camera) return
    for (const packed of packings.get(camera)!) drop(packed)
    packings.delete(camera)
  }
  return {
    /** `viewer` draws its camera's `packed` in the layer `front`: the camera it looked through
     *  before let go. */
    look({ camera, key }: GuideViewer, front: boolean, packed: GuidePacking) {
      if (looking.get(key) !== camera) {
        release(key)
        if (camera) looking.set(key, camera)
      }
      if (!camera) return
      let own = packings.get(camera)
      if (!own) packings.set(camera, (own = []))
      own[Number(front)] = packed
    },
    release,
  }
}
/** The guides of no camera: what a view that looks through none draws beside every view's. */
const NOTHING = createGuidePacking()
/** The view of a pass told none: every view's guides alone. */
const ANY_VIEW: GuideViewer = { camera: undefined, key: {} }

/**
 * The layers of the guide pass (`createWebgpuGuidePass`): its programs, each packing's buffers, each
 * view's depth of the foreground and the camera it looks through, and what a layer reads — the
 * scene depth, the view, the programs —, held and never made again.
 */
function createGuideLayers(
  device: GPUDevice,
  gate: LandingGate,
  refused: (reason: string) => void,
  grids: ReturnType<typeof createGridLayer>,
) {
  const programs = createGuidePrograms(device, gate)
  const packings = createPackings(device, programs.layout, refused),
    fronts = createFrontDepths(device),
    cameras = createCameraPackings(packings.drop)
  const packs: GuidePacking[] = [],
    held: Held[] = [],
    drawn: Programs = { segments: null, faces: null, blended: null }
  const reads: [GPUTextureView, ViewOf, Programs] = [undefined as never, viewOf(), drawn]
  return {
    /** The program of the scene's segments (`createGuidePrograms`). */
    segments: programs.segments,
    /** What the layers are drawn against: the scene `depth` and the view (`writeView`). */
    reads,
    /**
     * The scene's layer, or the foreground's (`front`), of `guides` drawn for `viewer` — every
     * view's and its camera's own —, the foreground's on a depth of the view's `size`: whether it
     * was, none shown or a program it draws with compiling.
     */
    layer(encoder: GPUCommandEncoder, guides: GuideSet, viewer: GuideViewer, front: boolean) {
      packs[0] = guides.pack(front)
      packs[1] = viewer.camera ? guides.pack(front, viewer.camera) : NOTHING
      cameras.look(viewer, front, packs[1])
      // A camera's guides gone: their buffers with them.
      if (!drawsAny(packs[1])) packings.drop(packs[1]!)
      held[0] = packings.upload(packs[0])
      held[1] = packings.upload(packs[1])
      const shows = drawsAny(held[0]) || drawsAny(held[1])
      const ready = shows && programsOf(programs, held, front, drawn)
      // The grids first, under the layer's other guides, in a pass of their own (`createGridLayer`).
      const gridDrawn = grids.encode(encoder, guides, viewer.camera, front, reads)
      // The foreground's depth while it shows, released once it shows none.
      const own = front ? fronts.of(viewer.key, reads[1].size, shows) : undefined
      if (!ready || (front && !own)) return gridDrawn
      packings.drawLayer(encoder, packs, held, reads, own)
      return true
    },
    /** A view left (`GuideViewer.key`): the depth of its foreground goes, and the buffers of its
     *  camera's own guides where no other view looks through it. */
    releaseView(key: object) {
      fronts.release(key)
      cameras.release(key)
    },
    /** The bytes its packings' buffers hold: the views' depths are retired by their own release, each
     *  with its bytes (`releaseSized`), so a retire of the layers declares them not twice. */
    get bytes() {
      return packings.bytes
    },
    dispose() {
      packings.dispose()
      fronts.dispose()
    },
  }
}

/**
 * The WebGPU guide pass. Nothing exists until a guide is shown: the frame entry that first finds
 * one makes the pass (`../../frame/loop/framePipelines.ts`), whose pipeline compiles off the frame
 * from then, swapped in under the session's frame gate `gate` — the session's first image waits for
 * it, a later one is drawn without the guides until it lands, its landing drawing the view again —;
 * its buffers are made by the first image it draws. It draws on
 * the display colour target, AFTER temporal accumulation and composition, with the camera's
 * unjittered view-projection: the guides never enter the history the next image reprojects, so a
 * moving camera cannot smear them, and a still one does not make them shimmer. It reads the opaque
 * depth as a texture and tests against it in the shader, the scene's depth carried along its slopes
 * to the guide's own point (`guideDepthLimit`, `guideShaders.ts`): the scene was drawn jittered and
 * maybe smaller, the guides are not, and a guide lying on a surface compares the same every image.
 * Then the guides of the foreground in a pass of their own over everything, ordered by a depth of
 * their own the size of the view's display, made while one is shown —, their opaque parts first,
 * their translucent faces blended after, hidden by the opaque ones in front.
 *
 * Each layer draws every view's guides and those of the camera the view looks through
 * (`GuideViewer`), each packing apart with its own buffers, uploaded only when it changed — the
 * instances a guide rewrote in place alone where it was not packed whole (`packingVertices`): the
 * views of one world share the first, and each draws its own beside them. Nothing is allocated per
 * image. A buffer the memory budget refuses to grow is told to `refused` with the reason, once
 * until one grows again; its packing keeps drawing what it held.
 */
export function createWebgpuGuidePass(
  device: GPUDevice,
  gate: LandingGate,
  refused: (reason: string) => void = () => {},
) {
  const grids = createGridLayer(device, gate)
  const layers = createGuideLayers(device, gate, refused, grids)
  return {
    /**
     * Draws the visible guides over `color` — the grids through `light`, its view as light —,
     * tested against `depth`, seen through the camera's
     * own view-projection — never the jittered one — at the host's `pixelRatio`; `jitter` is the
     * pixel offset `depth` was drawn with, `scene` the size it was drawn at, the display's by
     * default; then those of the foreground over everything. Every view's guides, and those of the
     * camera `viewer` looks through. Returns false, and encodes nothing, when none is shown, or none
     * of its layers' programs is compiled yet (swapped in: `createGuidePrograms`); a layer whose
     * program compiles is left out meanwhile, the other drawn.
     */
    encode(
      encoder: GPUCommandEncoder,
      guides: GuideSet,
      color: GPUTextureView,
      light: GPUTextureView,
      depth: GPUTextureView,
      camera: { viewProjection: ArrayLike<number> },
      size: readonly number[],
      pixelRatio: number,
      jitter: ArrayLike<number>,
      scene?: ArrayLike<number>,
      viewer: GuideViewer = ANY_VIEW,
    ) {
      guideTarget.view = color
      grids.begin(light)
      layers.reads[0] = depth
      writeView(layers.reads[1], camera, size, pixelRatio, jitter, scene)
      const sceneDrawn = layers.layer(encoder, guides, viewer, false)
      const frontDrawn = layers.layer(encoder, guides, viewer, true)
      grids.end()
      return frontDrawn || sceneDrawn
    },
    /** The program of the scene's segments, started since the world held a guide, once one is
     *  shown: asked while the session has not shown its first image, which waits for it — known
     *  ahead, made ahead —, after it left to the image that draws with it (`createGuidePrograms`),
     *  no frame held (`askedWhileLoading`). */
    askShown: () => {
      if (!layers.segments.ready) askedWhileLoading(device, layers.segments)
    },
    /** The program of the grids of the layer `front`, started once the layer holds a grid through
     *  any camera, and waited for by the session's first image where one is `shown` to its view
     *  (`createGridLayer`). */
    askGrid: grids.ask,
    /** The buffers of the grids no set holds any more given back, an image drawn or not. */
    sweepGrids: grids.sweep,
    releaseView: layers.releaseView,
    /** The bytes it holds: what a retire of it whole gives back (`retireDisposable`). */
    get bytes() {
      return layers.bytes + grids.bytes
    },
    dispose() {
      layers.dispose()
      grids.dispose()
    },
  }
}

export type WebgpuGuidePass = ReturnType<typeof createWebgpuGuidePass>
