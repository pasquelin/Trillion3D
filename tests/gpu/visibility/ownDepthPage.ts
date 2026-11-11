// The hardware raster's stage whose depth is the rasterizer's own (`VIS_OWN_DEPTH_FRAGMENT`), on a real world runtime on Dawn, on a
// device without the 64-bit atomic maximum (the page address's switch, `trillion3dGpuFeaturesOff`): the hardware raster then writes
// its identifiers and the scene's depth itself. A posed world with overdraw — a wall, a floor whose triangles cross the near plane,
// two opaque boxes before the wall, one through the other —, a cutout sheet before them (a graph's `opacityMask`, stripes along its
// first texture axis), the edges of the near box as lines (coplanar layer 1, their depth raised over the faces they outline), and, in
// the case `offset`, a sheet through the far box whose graph wires a `pixelDepthOffset` (pushed away along its second texture axis).
// Each world is drawn until held, then its targets are read back: the hardware raster's identifiers, the scene's depth and the
// visibility (both rasters merged). `kept` opens the world with no own-depth stage made (`ownDepthStages`): every slot writes its
// depth key as before.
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
import { ownDepthStages } from '../../../packages/sdk-browser/src/visibility/passes/pipelines.ts'
import { VIS_OWN_DEPTH_FRAGMENT } from '../../../packages/sdk-browser/src/visibility/shader/visWgsl.ts'
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'

/** The image's size: every box edge projects past the hardware threshold, so the boxes, the wall and the sheets draw by the hardware
 *  raster. */
const SIZE = { width: 256, height: 192 }
/** The most frames a world is given to open its session. */
const OPENING_FRAMES = 1200

/** A world's case: with the sheet whose depth its graph moves (`offset`), and with the own-depth stages made or not (`kept`: not). */
export type OwnDepthCase = { offset: boolean; kept: boolean }

/** What a world read: its three targets as words (row-major, render size), the own-depth pipelines the device made while it opened,
 *  whether its device had the 64-bit word, and the errors it raised. */
export type OwnDepthReading = {
  ids: number[]
  depth: number[]
  visibility: number[]
  size: [number, number]
  ownDepth: { opaque: number; cutout: number }
  wide: boolean
  errors: string[]
}

/** The page address's test switch that opens the session's device without the 64-bit atomic maximum (`gpuFeaturesOff`). */
const WITHOUT_WIDE_ATOMICS = `?trillion3dGpuFeaturesOff=${FEATURE.wideAtomics}`
/** What the devices made and raised, whichever world asked them (one device may serve two worlds in turn): the own-depth pipelines
 *  (their fragment's entry point), an opaque slot's (its mask test compiled out) and a cutout slot's; the newest texture of each
 *  label; the errors. Hooked on the prototypes: an adapter asked for before this page loaded opens its devices the same way. */
const made = { opaque: 0, cutout: 0 }
const textures = new Map<string, GPUTexture>()
const raised: string[] = []
{
  const count = (_: object, [descriptor]: never[]) => {
    const { fragment } = descriptor as GPURenderPipelineDescriptor
    if (fragment?.entryPoint !== VIS_OWN_DEPTH_FRAGMENT) return
    if (fragment.constants?.MASKED === 0) made.opaque++
    else made.cutout++
  }
  const device = GPUDevice.prototype as unknown as Proto
  hookAfter(device, 'createRenderPipeline', count)
  hookAfter(device, 'createRenderPipelineAsync', count)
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

/** A standard surface of `color`, drawn by both faces where it is a sheet (`wire` given), its `graph` wired by `wire`. */
function surface(color: string, wire?: (g: ReturnType<typeof material.graph>) => void) {
  const standard = material.meshStandard({ color, roughness: 0.8, side: wire ? 'double' : 'front' })
  if (wire) {
    const g = material.graph('surface')
    g.output('baseColor', g.constant(0.6, 0.5, 0.4))
    wire(g)
    standard.graph = g
  }
  return standard
}

/** The scene of `offset`. */
function populate(world: ReturnType<typeof createWorld>, offset: boolean) {
  const wall = object.mesh(geometry.plane(9, 7), surface('#8090a0'))
  wall.position.set(0, 0, -3)
  const far = object.mesh(geometry.box(1.6, 1.6, 1.6), surface('#c04040'))
  far.position.set(-0.7, -0.1, -1.4)
  far.rotation.set(0.3, 0.5, 0)
  const near = object.mesh(geometry.box(1.2, 1.2, 1.2), surface('#40c040'))
  near.position.set(0.35, 0.15, -0.9)
  near.rotation.set(-0.2, 0.9, 0.1)
  // The near box's edges on its faces: lines draw on coplanar layer 1.
  const edges = object.lineSegments(
    geometry.edges(geometry.box(1.2, 1.2, 1.2)),
    material.line({ color: '#ffffff', linewidth: 3 }),
  )
  edges.position.copy(near.position)
  edges.rotation.copy(near.rotation)
  // Stripes: kept where the fraction of six times the first texture axis is at least the clip (a third).
  const cutout = object.mesh(
    geometry.plane(2.4, 1.6),
    surface('#e0e040', (g) =>
      g.output(
        'opacityMask',
        g.frac(g.multiply(g.componentMask(g.texCoord(), 'r'), g.constant(6))),
      ),
    ),
  )
  cutout.position.set(0.2, -0.2, 0.2)
  cutout.rotation.set(0.15, -0.35, 0)
  // A floor that runs under the camera and behind it: its triangles cross the near plane, cut there.
  const floor = object.mesh(geometry.plane(30, 30).rotateX(-HALF_PI), surface('#606060'))
  floor.position.set(0, -1.2, 0)
  for (const mesh of [wall, floor, far, near, edges, cutout]) world.scene.add(mesh)
  if (offset) {
    // Through the far box, pushed away by up to forty centimetres along its second texture axis: its depth is its graph's.
    const pushed = object.mesh(
      geometry.plane(2.2, 2.2),
      surface('#4060e0', (g) =>
        g.output(
          'pixelDepthOffset',
          g.multiply(g.componentMask(g.texCoord(), 'g'), g.constant(0.4)),
        ),
      ),
    )
    pushed.position.set(-0.6, 0.1, -1.3)
    pushed.rotation.set(-HALF_PI / 3, 0.2, 0)
    world.scene.add(pushed)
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
    ids: Array.from(words.subarray(0, n)),
    depth: Array.from(words.subarray(n, 2 * n)),
    visibility: Array.from(words.subarray(2 * n)),
    size: [width, height] as [number, number],
  }
}

/** One world of `kind`, held, its targets read. */
export async function shot({ offset, kept }: OwnDepthCase): Promise<OwnDepthReading> {
  const before = { ...made },
    errors = raised.length,
    address = location.search
  ownDepthStages.made = !kept
  location.search = WITHOUT_WIDE_ATOMICS
  const canvas = document.createElement('canvas')
  canvas.style.cssText = `width:${SIZE.width}px;height:${SIZE.height}px;display:block`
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
    populate(world, offset)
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
    ownDepthStages.made = true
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
