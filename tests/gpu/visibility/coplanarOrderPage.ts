// Page of the coplanar order proof (`coplanar-order.gpu.ts`): two sheets laid crossed in one plane before a wall — the earlier
// placed red, the later green, unlit —, square-on or oblique, two triangles each (the hardware raster draws them) or finely cut
// (the software raster's), on the device's 64-bit atomic path or without it (`trillion3dGpuFeaturesOff`), each sheet given its
// `renderOrder`. At two sub-pixel offsets of the camera, the image is read with each sheet alone and with both: over the pixels
// both cover, which one the image shows. Then `world.raycast` at an 8 × 8 grid of the overlap, and the imprints' atlas
// (`surface-atlas-albedo`) over two captures: what each names.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../packages/sdk-core/src/world/math/volumes.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { FEATURE } from '../../../packages/sdk-browser/src/gpu/core/gpuCaps.ts'
import { settleBy } from '../world/proofWorld.ts'

/** A world's case: its path, its sheets' cut, their orders (earlier, later), their tilt (radians about x, then y), and whether
 *  the later sheet takes the row of a mesh removed after the earlier was placed — a rank under the earlier's, a serial after. */
export type CoplanarCase = {
  wide: boolean
  fine: boolean
  orders: [number, number]
  tilt: [number, number]
  reused: boolean
}

/** What a world read: per offset, the overlap's pixels the earlier and the later sheet won (the earlier's rank 1, the later's 2,
 *  0 off the overlap); what each ray of the pick named; the atlas's texels (1 red, 2 green) at two captures; the device's path. */
export type CoplanarReading = {
  winners: number[][]
  picks: string[]
  atlas: number[][]
  wide: boolean
}

/** The camera's sub-pixel offsets, in pixels at the sheets' distance (about 4.6 m, 7.1 mm a pixel at 50° over 320 × 240). */
const JITTERS: [number, number][] = [
  [0, 0],
  [0.37, 0.21],
]
const PIXEL_METRES = 0.0143
/** The sheets' centre. */
const CENTRE: [number, number, number] = [-0.4, 0.2, -1.5]

const unlit = (color: string) => material.meshBasic({ color })

/** The image's pixels (RGBA, a row after the other), each 1 red, 2 green, 0 neither. */
const classes = (pixels: Uint8Array) => {
  const out = new Uint8Array(pixels.length / 4)
  for (let i = 0; i < out.length; i++) {
    const [r, g, b] = [pixels[4 * i], pixels[4 * i + 1], pixels[4 * i + 2]]
    out[i] = r > 2 * g + 8 && r > 2 * b + 8 ? 1 : g > 2 * r + 8 && g > 2 * b + 8 ? 2 : 0
  }
  return out
}

/** `world` drawn until it holds, its image read. */
async function held(world: ReturnType<typeof createWorld>) {
  await world.awaitPages()
  const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
  const ok = await settleBy(device, () => (world.render(), lastFrameOf(world)))
  if (!ok) throw new Error('the world did not hold')
  return sessionOf(world).capture()
}

/** `world` drawn a frame at a time until it holds, each frame's image read (the held one last): a flicker lives in the frames
 *  between two held images. */
async function framesTillHeld(world: ReturnType<typeof createWorld>) {
  await world.awaitPages()
  const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
  const images: Uint8Array[] = []
  for (let i = 0; i < 64; i++) {
    // One frame (no frame held asked for), drawn once the compiles in flight are done.
    const metrics = await settleBy(device, () => (world.render(), lastFrameOf(world)), 0)
    if (!metrics) throw new Error('the world drew no frame')
    images.push(classes(await sessionOf(world).capture()))
    if (metrics.frameHeld) return images
  }
  throw new Error('the world did not hold')
}

/** A world on a canvas of its own, 320 × 240, one pixel a CSS pixel, no temporal pass, at a scale
 *  of one: what each reading draws in, the reader disposing of it and removing its canvas. */
function canvasWorld() {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'width:320px;height:240px;display:block'
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
  })
  return { canvas, world }
}

/** One world of `c`, read. */
export async function coplanar(c: CoplanarCase): Promise<CoplanarReading> {
  const address = location.search
  if (!c.wide) location.search = `?trillion3dGpuFeaturesOff=${FEATURE.wideAtomics}`
  const { canvas, world } = canvasWorld()
  try {
    await world.ready
    world.exposure = 1
    const wall = object.mesh(geometry.plane(9, 7), unlit('#2020a0'))
    wall.position.set(0, 0, -3)
    world.scene.add(wall)
    const cut = (a: number, b: number) =>
      c.fine ? [Math.round(a * 100), Math.round(b * 100)] : [1, 1]
    const look = (w: number, h: number, color: string) => ({
      shape: geometry.plane(w, h, ...cut(w, h)),
      paint: unlit(color),
    })
    const sheet = ({ shape, paint }: ReturnType<typeof look>, order: number) => {
      const mesh = object.mesh(shape, paint)
      mesh.position.set(...CENTRE)
      mesh.rotation.set(c.tilt[0], c.tilt[1], 0)
      mesh.renderOrder = order
      world.scene.add(mesh)
      return mesh
    }
    const [red, green] = [look(1.6, 1, '#ff0000'), look(1, 1.6, '#00ff00')]
    // A mesh of the later's shape and paint placed first, removed once the earlier is: the later takes its row.
    const first = c.reused ? sheet(green, 0) : undefined
    const earlier = sheet(red, c.orders[0])
    if (first) {
      await held(world)
      world.scene.remove(first)
      await held(world)
    }
    const later = sheet(green, c.orders[1])
    const winners: number[][] = []
    for (const [jx, jy] of JITTERS) {
      const [dx, dy] = [jx * PIXEL_METRES, jy * PIXEL_METRES]
      world.camera.set({ position: [0.3 + dx, 0.4 + dy, 3], target: [-0.1 + dx, dy, -1], fov: 50 })
      const seen: Uint8Array[] = []
      for (const [a, b] of [
        [true, false],
        [false, true],
        [true, true],
      ]) {
        earlier.visible = a
        later.visible = b
        seen.push(classes(await held(world)))
      }
      const [alone1, alone2, both] = seen
      winners.push(
        [...both].map((k, i) =>
          alone1[i] === 1 && alone2[i] === 2 ? (k === 1 ? 1 : k === 2 ? 2 : 3) : 0,
        ),
      )
    }
    world.camera.set({ position: [0.3, 0.4, 3], target: [-0.1, 0, -1], fov: 50 })
    await held(world)
    const picks: string[] = []
    earlier.updateMatrixWorld(true)
    for (let i = 0; i < 64; i++) {
      const point = new Vector3(
        ((i % 8) - 3.5) * 0.12,
        (Math.floor(i / 8) - 3.5) * 0.12,
        0,
      ).applyMatrix4(earlier.matrixWorld)
      const eye = new Vector3(0.3, 0.4, 3)
      const hit = await world.raycast(new Ray(eye, point.clone().sub(eye).normalize()))
      picks.push(
        hit?.object === earlier
          ? 'earlier'
          : hit?.object === later
            ? 'later'
            : String(hit?.object.name ?? 'none'),
      )
    }
    world.diagnostic.mode = 'surface-atlas-albedo'
    const atlas: number[][] = []
    for (let k = 0; k < 2; k++) {
      atlas.push([...classes(await held(world))])
      world.render()
    }
    return {
      winners,
      picks,
      atlas,
      wide: sessionOf(world).gpuDevice!.features.has(FEATURE.wideAtomics),
    }
  } finally {
    location.search = address
    world.dispose()
    canvas.remove()
  }
}

/** Every case, one world after the other. */
export async function run(cases: CoplanarCase[]) {
  const out: CoplanarReading[] = []
  for (const c of cases) out.push(await coplanar(c))
  return out
}

/** A sheet slid along a wall it shares a plane with, from off the wall's left edge, across it, past its right one, square-on:
 *  at each step, in every frame drawn till the image holds, the mover's pixels (green) and the wall's (blue-dominant) inside
 *  the box the mover's pixels span, less its edge — what shows of the wall through the mover: the fewest mover pixels and the
 *  most shown through of the step's frames, and how many frames it drew. */
export async function mover(steps: number) {
  const { canvas, world } = canvasWorld()
  try {
    await world.ready
    world.exposure = 1
    const wall = object.mesh(geometry.plane(4, 2), unlit('#2020a0'))
    wall.position.set(0, 0, -3)
    world.scene.add(wall)
    const sheet = object.mesh(geometry.plane(1, 1), unlit('#00ff00'))
    world.scene.add(sheet)
    world.camera.set({ position: [0, 0, 3], target: [0, 0, -3], fov: 50 })
    const out: { at: number; frames: number; mover: number; through: number }[] = []
    for (let k = 0; k <= steps; k++) {
      const at = -3 + (6 * k) / steps
      sheet.position.set(at, 0.3, -3)
      const images = await framesTillHeld(world)
      const width = canvas.width
      let [fewest, most] = [Infinity, 0]
      for (const shown of images) {
        let [x0, y0, x1, y1, mine] = [Infinity, Infinity, -1, -1, 0]
        shown.forEach((v, i) => {
          if (v !== 2) return
          mine++
          const [x, y] = [i % width, Math.floor(i / width)]
          ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
        })
        let through = 0
        for (let y = y0 + 1; y < y1; y++)
          for (let x = x0 + 1; x < x1; x++) if (shown[y * width + x] !== 2) through++
        ;[fewest, most] = [Math.min(fewest, mine), Math.max(most, through)]
      }
      out.push({ at, frames: images.length, mover: fewest, through: most })
    }
    return out
  } finally {
    world.dispose()
    canvas.remove()
  }
}
