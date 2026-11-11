// The hardware raster's stage that writes no depth (`VIS_OWN_DEPTH_FRAGMENT`), on a real world runtime on Dawn, on a device without
// the 64-bit atomic maximum (the page address's switch, `trillion3dGpuFeaturesOff`): the hardware raster then writes its identifiers
// and the scene's depth itself. The scenes (`populate`): a posed world with overdraw — a wall, a floor whose triangles cross the near
// plane, two opaque boxes before the wall, one through the other —, a cutout sheet before them (a graph's `opacityMask`, stripes along
// its first texture axis) and the edges of the near box as lines (coplanar layer 1, their depth raised over the faces they outline);
// with a sheet through the far box whose graph wires a `pixelDepthOffset` (`offset`); with finely cut sheets the software raster
// draws (`software`); a world built to tie, coplanar surfaces over each other in slots of their own, hardware against hardware and
// the pushed sheet on a coplanar one (`tie`); and coplanar sheets of the software raster over hardware ones (`fight`), whose ties the
// export gives to the greater identifier, a row the cull's appends number. Each world is drawn until held, then its targets are read back: the hardware
// raster's identifiers, the scene's depth and the visibility (both rasters merged). `kept` opens the world with every own-depth
// pipeline the engine asks made with the stage that writes its depth key instead (`VIS_FRAGMENT`, the same constants): the slots
// draw as before the stage existed.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { FEATURE } from '../../../packages/sdk-browser/src/gpu/core/gpuCaps.ts'
import {
  VIS_FRAGMENT,
  VIS_OWN_DEPTH_FRAGMENT,
} from '../../../packages/sdk-browser/src/visibility/shader/visWgsl.ts'
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'

/** The most frames a world is given to open its session. */
const OPENING_FRAMES = 1200

/** A world's scene (`populate`). */
export type OwnDepthScene = 'plain' | 'offset' | 'software' | 'tie' | 'fight'
/** A world's case: its scene, and the own-depth stages drawn or not (`kept`: their slots draw with the stage that writes its key). */
export type OwnDepthCase = { scene: OwnDepthScene; kept: boolean }

/** What a world read: its three targets as words (row-major, render size), the own-depth pipelines the device made while it opened
 *  (none in a `kept` world: the engine asked them, the page made them with the stage that writes its key), whether its device had the
 *  64-bit word, and the errors it raised. */
export type OwnDepthReading = {
  ids: Uint32Array
  depth: Uint32Array
  visibility: Uint32Array
  size: [number, number]
  ownDepth: { opaque: number; cutout: number }
  wide: boolean
  errors: string[]
}

/** The page address's test switch that opens the session's device without the 64-bit atomic maximum (`gpuFeaturesOff`). */
const WITHOUT_WIDE_ATOMICS = `?trillion3dGpuFeaturesOff=${FEATURE.wideAtomics}`
/** What the devices made and raised, whichever world asked them (one device may serve two worlds in turn): the own-depth pipelines
 *  (their fragment's entry point), an opaque slot's (its mask test compiled out) and a cutout slot's; the newest texture of each
 *  label; the errors. Hooked on the prototypes: an adapter asked for before this page loaded opens its devices the same way. While
 *  a `kept` world opens (`keeping`), an own-depth pipeline asked is made with the stage that writes its key, its constants kept. */
const made = { opaque: 0, cutout: 0 }
const textures = new Map<string, GPUTexture>()
const raised: string[] = []
let keeping = false
{
  const device = GPUDevice.prototype as unknown as Proto
  for (const name of ['createRenderPipeline', 'createRenderPipelineAsync']) {
    const original = device[name]
    device[name] = function (this: object, ...args: never[]) {
      const descriptor = args[0] as GPURenderPipelineDescriptor
      const { fragment } = descriptor
      if (fragment?.entryPoint !== VIS_OWN_DEPTH_FRAGMENT) return original.apply(this, args)
      if (keeping)
        return original.call(this, {
          ...descriptor,
          fragment: { ...fragment, entryPoint: VIS_FRAGMENT },
        } as never)
      if (fragment.constants?.MASKED === 0) made.opaque++
      else made.cutout++
      return original.apply(this, args)
    }
  }
  hookAfter(device, 'createTexture', (_, [descriptor], texture) => {
    const label = (descriptor as GPUTextureDescriptor).label
    if (label) textures.set(label, texture as GPUTexture)
  })
  hookAfter(
    GPUAdapter.prototype as unknown as Proto,
    'requestDevice',
    (_, __, granted) =>
      void (granted as Promise<GPUDevice>).then((d) =>
        d.addEventListener('uncapturederror', (event) => raised.push(event.error.message)),
      ),
  )
}

/** A standard surface of `color`, drawn by both faces where it is a sheet (`wire` given) or `double`, its `graph` wired by `wire`. */
function surface(
  color: string,
  wire?: (g: ReturnType<typeof material.graph>) => void,
  double = !!wire,
) {
  const standard = material.meshStandard({
    color,
    roughness: 0.8,
    side: double ? 'double' : 'front',
  })
  if (wire) {
    const g = material.graph('surface')
    g.output('baseColor', g.constant(0.6, 0.5, 0.4))
    wire(g)
    standard.graph = g
  }
  return standard
}

/** A mesh of `shape` and `paint` at `position`, turned by `rotation`, added to `world`. */
function place(
  world: ReturnType<typeof createWorld>,
  shape: Parameters<typeof object.mesh>[0],
  paint: Parameters<typeof object.mesh>[1],
  position: [number, number, number],
  rotation: [number, number, number] = [0, 0, 0],
) {
  const mesh = object.mesh(shape, paint)
  mesh.position.set(...position)
  mesh.rotation.set(...rotation)
  world.scene.add(mesh)
  return mesh
}

/** A sheet whose graph pushes its depth away by up to forty centimetres along its second texture axis: its depth is its graph's. */
const pushed = () =>
  surface('#4060e0', (g) =>
    g.output('pixelDepthOffset', g.multiply(g.componentMask(g.texCoord(), 'g'), g.constant(0.4))),
  )

/** The scene of `scene`: the wall and the floor in every one. */
function populate(world: ReturnType<typeof createWorld>, scene: OwnDepthScene) {
  place(world, geometry.plane(9, 7), surface('#8090a0'), [0, 0, -3])
  // A floor that runs under the camera and behind it: its triangles cross the near plane, cut there.
  place(world, geometry.plane(30, 30).rotateX(-HALF_PI), surface('#606060'), [0, -1.2, 0])
  if (scene === 'tie') {
    // Hardware against hardware: two sheets of one plane, crossed, each of two triangles, one drawn by both faces — a slot of its
    // own, so the depth test's tie goes to the later slot, as in every world.
    place(world, geometry.plane(1.6, 1), surface('#c04040'), [-0.9, 0.3, -1.5], [0.2, 0.4, 0])
    place(
      world,
      geometry.plane(1, 1.6),
      surface('#40c040', undefined, true),
      [-0.9, 0.3, -1.5],
      [0.2, 0.4, 0],
    )
    // The pushed sheet on a sheet of its plane (a cutout slot): where its push is nought, they tie.
    place(world, geometry.plane(1.4, 1.4), surface('#e040e0'), [0.9, -0.2, -1.6], [-0.3, -0.3, 0])
    place(world, geometry.plane(1.4, 1.4), pushed(), [0.9, -0.2, -1.6], [-0.3, -0.3, 0])
    // A finely cut strip over the floor, from under the camera (the hardware raster's, near) to the wall (the software one's): its
    // seams between the rasters.
    place(
      world,
      geometry.plane(1.5, 12, 96, 768).rotateX(-HALF_PI),
      surface('#40e0e0'),
      [0.6, -1.1, -3],
    )
  } else if (scene === 'fight') {
    // Software against hardware: a finely cut sheet on the wall, and a finely cut strip on the floor, from under the camera to the
    // wall, coplanar.
    place(world, geometry.plane(2.4, 1.8, 240, 180), surface('#e0e040'), [1.2, 0.8, -3])
    place(
      world,
      geometry.plane(1.5, 12, 96, 768).rotateX(-HALF_PI),
      surface('#40e0e0', undefined, true),
      [0.6, -1.2, -3],
    )
  } else {
    place(world, geometry.box(1.6, 1.6, 1.6), surface('#c04040'), [-0.7, -0.1, -1.4], [0.3, 0.5, 0])
    const near = place(
      world,
      geometry.box(1.2, 1.2, 1.2),
      surface('#40c040'),
      [0.35, 0.15, -0.9],
      [-0.2, 0.9, 0.1],
    )
    // The near box's edges on its faces: lines draw on coplanar layer 1.
    const edges = object.lineSegments(
      geometry.edges(geometry.box(1.2, 1.2, 1.2)),
      material.line({ color: '#ffffff', linewidth: 3 }),
    )
    edges.position.copy(near.position)
    edges.rotation.copy(near.rotation)
    world.scene.add(edges)
    // Stripes: kept where the fraction of six times the first texture axis is at least the clip (a third).
    const stripes = surface('#e0e040', (g) =>
      g.output(
        'opacityMask',
        g.frac(g.multiply(g.componentMask(g.texCoord(), 'r'), g.constant(6))),
      ),
    )
    place(world, geometry.plane(2.4, 1.6), stripes, [0.2, -0.2, 0.2], [0.15, -0.35, 0])
    // Through the far box.
    if (scene === 'offset')
      place(world, geometry.plane(2.2, 2.2), pushed(), [-0.6, 0.1, -1.3], [-HALF_PI / 3, 0.2, 0])
    // Finely cut, before the wall and over the floor, from under the camera to the wall: the software raster draws them where their
    // triangles project small, the hardware one near.
    if (scene === 'software') {
      place(
        world,
        geometry.plane(2, 1.5, 200, 150),
        surface('#e0a040'),
        [1.4, 0.9, -2.5],
        [0, -0.3, 0],
      )
      place(
        world,
        geometry.plane(1.5, 12, 96, 768).rotateX(-HALF_PI),
        surface('#40e0e0'),
        [-1.6, -1.1, -3],
      )
    }
  }
  world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#404040', intensity: 1 }))
  world.camera.set({ position: [0.3, 0.4, 3], target: [-0.1, 0, -1], fov: 50 })
}

/** The words of `ids` (r32uint), `depth` (depth32float) and `visibility` (r32uint), read by one compute pass into a copyable buffer. */
async function readTargets(
  device: GPUDevice,
  ids: GPUTexture,
  depth: GPUTexture,
  visibility: GPUTexture,
) {
  const [width, height] = [ids.width, ids.height]
  const bytes = 3 * 4 * width * height
  const out = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const module = device.createShaderModule({
    code: `@group(0) @binding(0) var ids:texture_2d<u32>;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var vis:texture_2d<u32>;
@group(0) @binding(3) var<storage,read_write> out:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) p:vec3u){
 let size=textureDimensions(ids);
 if(p.x>=size.x||p.y>=size.y){return;}
 let i=p.y*size.x+p.x;let n=size.x*size.y;
 out[i]=textureLoad(ids,p.xy,0).r;
 out[n+i]=bitcast<u32>(textureLoad(depth,p.xy,0));
 out[2u*n+i]=textureLoad(vis,p.xy,0).r;
}`,
  })
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
  })
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: ids.createView() },
      { binding: 1, resource: depth.createView() },
      { binding: 2, resource: visibility.createView() },
      { binding: 3, resource: { buffer: out } },
    ],
  })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(ceilDiv(width, 8), ceilDiv(height, 8))
  pass.end()
  device.queue.submit([encoder.finish()])
  const words = await readGpuBuffer(device, out, bytes)
  out.destroy()
  if (!words) throw new Error('the targets were not read back')
  const n = width * height
  return {
    ids: words.slice(0, n),
    depth: words.slice(n, 2 * n),
    visibility: words.slice(2 * n),
    size: [width, height] as [number, number],
  }
}

/** One world of `kind`, held, its targets read. */
export async function shot({ scene, kept }: OwnDepthCase): Promise<OwnDepthReading> {
  const before = { ...made },
    errors = raised.length,
    address = location.search
  keeping = kept
  location.search = WITHOUT_WIDE_ATOMICS
  // The bench's display size.
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
  })
  try {
    await world.ready
    world.scene.background = math.color('#000000')
    populate(world, scene)
    let opened = false
    for (let i = 0; i < OPENING_FRAMES && !opened; i++) {
      await animationFrame()
      world.render()
      try {
        sessionOf(world)
        opened = true
      } catch {
        /* not drawing yet */
      }
    }
    if (!opened) throw new Error(`the world drew nothing after ${OPENING_FRAMES} frames`)
    await world.awaitPages()
    const device = sessionOf(world).gpuDevice
    if (!device) throw new Error('the world holds no device')
    const held = await settleBy(
      device,
      () => {
        world.render()
        return lastFrameOf(world)
      },
      3,
    )
    if (!held) throw new Error('the world did not hold')
    await device.queue.onSubmittedWorkDone()
    const target = (label: string) => {
      // A label carries its session's mark (`@t3d:n`): the newest session's comes last.
      const texture = [...textures].findLast(([name]) => name.split(' @')[0] === label)?.[1]
      if (!texture)
        throw new Error(
          `no ${label} target (64-bit word ${device.features.has(FEATURE.wideAtomics)}; made: ${[...textures.keys()].join(', ')})`,
        )
      return texture
    }
    const read = await readTargets(
      device,
      target('Trillion3D hardware raster identifiers'),
      target('Trillion3D opaque depth'),
      target('Trillion3D visibility'),
    )
    return {
      ...read,
      ownDepth: { opaque: made.opaque - before.opaque, cutout: made.cutout - before.cutout },
      wide: device.features.has(FEATURE.wideAtomics),
      errors: raised.slice(errors),
    }
  } finally {
    keeping = false
    location.search = address
    world.dispose()
    canvas.remove()
  }
}

/** Every case of `cases`, one world after the other. */
export async function run(cases: OwnDepthCase[]) {
  const readings: OwnDepthReading[] = []
  for (const kind of cases) readings.push(await shot(kind))
  return readings
}

/** A coplanar measure's case: the two crossed sheets of `tie` tilted by `tilt` (radians about x, then y), drawn as before the stage
 *  (`kept`) or with it. */
export type CoplanarCase = { tilt: [number, number]; kept: boolean }
/** The camera's sub-pixel offsets, in pixels at the sheets' distance (about 4.6 m, 7.1 mm a pixel). */
const JITTERS: [number, number][] = [
  [0, 0],
  [0.37, 0.21],
]
const PIXEL_METRES = 0.0071

/** Over the pixels both sheets cover at a jitter — each drawn alone over the wall, its pixels those whose row is not the wall's —, the
 *  sheet that wins when both are drawn: 1 the earlier slot's (the one-sided sheet, `BIN_BACK`), 2 the later's (two-sided,
 *  `BIN_NONE`), 0 elsewhere; one array a jitter. */
export async function coplanar({ tilt, kept }: CoplanarCase) {
  const address = location.search
  keeping = kept
  location.search = WITHOUT_WIDE_ATOMICS
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
  })
  try {
    await world.ready
    world.scene.background = math.color('#000000')
    place(world, geometry.plane(9, 7), surface('#8090a0'), [0, 0, -3])
    const rotation: [number, number, number] = [tilt[0], tilt[1], 0]
    const earlier = place(
      world,
      geometry.plane(1.6, 1),
      surface('#c04040'),
      [-0.9, 0.3, -1.5],
      rotation,
    )
    const later = place(
      world,
      geometry.plane(1, 1.6),
      surface('#40c040', undefined, true),
      [-0.9, 0.3, -1.5],
      rotation,
    )
    world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#404040', intensity: 1 }))
    const winners: Uint8Array[] = []
    for (const [jx, jy] of JITTERS) {
      const [dx, dy] = [jx * PIXEL_METRES, jy * PIXEL_METRES]
      world.camera.set({ position: [0.3 + dx, 0.4 + dy, 3], target: [-0.1 + dx, dy, -1], fov: 50 })
      const ids: Uint32Array[] = []
      for (const [a, b] of [
        [true, false],
        [false, true],
        [true, true],
      ]) {
        earlier.visible = a
        later.visible = b
        ids.push((await heldTargets(world)).ids)
      }
      const [onlyEarlier, onlyLater, both] = ids
      // The wall covers the image's corner: a row other than its, in the same image, is a sheet's (rows are numbered per image).
      const covers = (words: Uint32Array, i: number) =>
        words[i] !== 0 && words[i] >>> 8 !== words[0] >>> 8
      // The earlier sheet's row in the image of both: the row of a pixel it alone covers.
      let earlierRow = -1
      for (let i = 0; i < both.length && earlierRow < 0; i++)
        if (covers(onlyEarlier, i) && !covers(onlyLater, i)) earlierRow = both[i] >>> 8
      winners.push(
        both.map((w, i) =>
          covers(onlyEarlier, i) && covers(onlyLater, i) ? (w >>> 8 === earlierRow ? 1 : 2) : 0,
        ),
      )
    }
    return winners
  } finally {
    keeping = false
    location.search = address
    world.dispose()
    canvas.remove()
  }
}

/** `world` drawn until it opens and holds, its targets read. */
async function heldTargets(world: ReturnType<typeof createWorld>) {
  let opened = false
  for (let i = 0; i < OPENING_FRAMES && !opened; i++) {
    await animationFrame()
    world.render()
    try {
      sessionOf(world)
      opened = true
    } catch {
      /* not drawing yet */
    }
  }
  if (!opened) throw new Error(`the world drew nothing after ${OPENING_FRAMES} frames`)
  await world.awaitPages()
  const device = sessionOf(world).gpuDevice!
  const held = await settleBy(device, () => (world.render(), lastFrameOf(world)), 3)
  if (!held) throw new Error('the world did not hold')
  await device.queue.onSubmittedWorkDone()
  const target = (label: string) =>
    [...textures].findLast(([name]) => name.split(' @')[0] === label)![1]
  return readTargets(
    device,
    target('Trillion3D hardware raster identifiers'),
    target('Trillion3D opaque depth'),
    target('Trillion3D visibility'),
  )
}

/** Every case of `cases`, one world after the other. */
export async function coplanarRun(cases: CoplanarCase[]) {
  const out: Uint8Array[][] = []
  for (const c of cases) out.push(await coplanar(c))
  return out
}
