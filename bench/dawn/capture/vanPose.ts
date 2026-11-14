// The van's pose through the stages that draw and light it (#1598, `--instrument van-pose`): at
// each image of the segments `--instrument-at` names, for the placements of one moving root — the
// one whose box the ray of a pixel of the captured image enters first (`van-pose:<x>,<y>`), held
// from the read that found it on —, beside the image's number:
//   (e) the world the CPU composed it at, `state.worlds · local`, and its readers' world;
//   (a) the world the raster drew it at: the roots' double worlds and the cut's worlds table;
//   (b) the global field's records of it: the tracker's world and box as the records took them,
//       the bounds and data records read back (`objectRecords.ts`);
//   (d) its placement in the surface cache: the CPU's matrix, the mesh cards the GPU reads for
//       the field's instance of it (`hitInstances.ts`, `scMeshCards`);
//   (c) along the normal of the face the pixel's ray entered, from inside the root to past an
//       image of its motion: the field's distance, the object grid's cell, a march toward the
//       face and the cards' weight at its hit, a march away from it (`vanPoseProbe.ts`);
//   (s) the screen probes about the face's pixel: their records, rays, gather and marches, the
//       face pixel's integration and history (`vanProbes.ts`).
// Each position is said as its offset from (e), and in images of the root's own motion: a stage
// one image behind reads −1.00 (`vanPoseReport.ts`). The engine's frame is left as it is: a held
// image is sent as every reader of the device sends it (`releaseHeld`), the reads are encoded
// after it, in a scope of their own and uncounted (`vanPoseGpu.ts`).
import { NO_INDEX } from '../../../packages/math/src/constants.ts'
import { multiplyMatrix4 } from '../../../packages/math/src/matrix/matrix4.ts'
import type * as CaptureState from '../../../packages/sdk-browser/src/frame/render/reflectionCaptureState.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { TrackedObject } from '../../../packages/sdk-browser/src/lighting/distanceField/objectTable.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { BenchGpu } from '../machine/device.ts'
import { hookAfter, type Proto } from '../page/hook.ts'
import { imageNumber } from './imageNumbers.ts'
import { readPoseGpu } from './vanPoseGpu.ts'
import { engineModule, loadEngine, openProbe } from './vanPoseProbe.ts'
import { faceProbes, openScreenKernel } from './vanFace.ts'
import { CM, pixelOf, pixelRay, rayBoxEntry, reportLines } from './vanPoseReport.ts'
import type { CpuPose, InstrumentAsk } from './vanPoseReport.ts'

/** The label of the cut's worlds table (`WORLD_TABLE`), before its session's mark. */
const WORLDS = 'Trillion3D DAG worlds'

/** What `armInstrument` watches from before the page opens: the runtime its engine made, the
 *  cut's worlds tables made and each one's views. */
export const watched = {
  armed: false,
  runtime: null as WebgpuPagesRuntime | null,
  tables: [] as GPUTexture[],
  views: new WeakMap<object, GPUTexture>(),
}

/** Watches what the instrument reads, before the page of the engine's tree `root` opens: the
 *  runtime its engine registers for its captures (`reflectionCaptureHosts`), and the cut's worlds
 *  tables, which no handle of the runtime names but by a view. Once a process. */
export async function armInstrument(root: string) {
  if (watched.armed) return
  watched.armed = true
  const path = 'packages/sdk-browser/src/frame/render/reflectionCaptureState.ts'
  const hosts = (await engineModule<typeof CaptureState>(root, path)).reflectionCaptureHosts
  const set = hosts.set.bind(hosts)
  hosts.set = (rt, host) => ((watched.runtime = rt), set(rt, host))
  const g = globalThis as unknown as Record<string, { prototype: Proto } | undefined>
  const label = (of: unknown) => (of as { label?: string } | undefined)?.label ?? ''
  hookAfter(g.GPUDevice?.prototype, 'createTexture', (_self, [given], texture) => {
    if (!label(given).startsWith(WORLDS)) return
    watched.tables.push(texture as GPUTexture)
    if (watched.tables.length > 8) watched.tables.shift()
  })
  hookAfter(g.GPUTexture?.prototype, 'createView', (self, _args, view) => {
    if (label(self).startsWith(WORLDS)) watched.views.set(view as object, self as GPUTexture)
  })
}

/** The root a run reads, from the read that found it on: its point on the face the pixel's ray
 *  entered, from its box's centre, centimetres, the face's outward normal, and the scene's node
 *  nearest it. */
interface Lock {
  root: TrackedObject['root']
  rel: number[]
  normal: number[]
  name: string | null
  cache: number | null
}

/** What a run's reads go through: the world, the device, the canvas's image now. */
export interface InstrumentRig {
  world: World
  gpu: BenchGpu
  device: GPUDevice
  canvas: () => GPUTexture | null
}

const centreOf = (box: ArrayLike<number>) => [0, 1, 2].map((k) => (box[k] + box[3 + k]) / 2)

/** The moving placement whose box the ray of `pixel` enters first, its point and face; else the
 *  pixels the moving placements stand at, for the run to name one. */
function findVan(
  rig: InstrumentRig,
  placements: readonly TrackedObject[],
  pixel: readonly number[],
) {
  const image = rig.canvas()
  if (!image) return 'no image drawn yet'
  const { camera } = rig.world
  const ray = pixelRay(camera, image.width, image.height, pixel[0], pixel[1])
  const eye = ray.eye.map((v) => v * CM)
  let best: { p: TrackedObject; t: number; axis: number } | null = null
  for (const p of placements) {
    const hit = p.moving ? rayBoxEntry(eye, ray.dir, p.box) : null
    if (hit && (!best || hit.t < best.t)) best = { p, ...hit }
  }
  if (!best) {
    const at = placements
      .filter((p) => p.moving)
      .map((p) =>
        pixelOf(
          camera,
          image.width,
          image.height,
          centreOf(p.box).map((v) => v / CM),
        ),
      )
      .flatMap((xy) => (xy ? [`(${xy.map(Math.round).join(', ')})`] : []))
    const size = `${image.width}×${image.height}`
    const named = at.slice(0, 12).join(' ') || 'none'
    return `no moving box under pixel (${pixel.join(', ')}) of ${size}; moving boxes at ${named}`
  }
  const { p, t, axis } = best
  const point = eye.map((v, k) => v + ray.dir[k] * t)
  const normal = [0, 0, 0]
  normal[axis] = -Math.sign(ray.dir[axis])
  // The point from the box's centre: on its face along the normal, whatever the box the tracker
  // took lags, beside it as the ray met it.
  const centre = centreOf(p.box)
  const half = (k: number) => (p.box[3 + k] - p.box[k]) / 2
  const rel = point.map((v, k) => (k === axis ? normal[k] * half(k) : v - centre[k]))
  const name = nearestNode(
    rig.world,
    centre.map((v) => v / CM),
  )
  const lock: Lock = { root: p.root, rel, normal, name, cache: null }
  return lock
}

/** The named node of the scene nearest the world point `p`, metres, and how far it is. */
function nearestNode(world: World, p: readonly number[]) {
  let best: { name: string; d: number } | null = null
  world.scene.traverse((node) => {
    const { name, matrixWorld } = node as unknown as {
      name?: string
      matrixWorld: { elements: ArrayLike<number> }
    }
    const m = matrixWorld.elements
    const d = Math.hypot(m[12] - p[0], m[13] - p[1], m[14] - p[2])
    if (name && (!best || d < best.d)) best = { name, d }
  })
  const found = best as { name: string; d: number } | null
  return found && `'${found.name}' (${found.d.toFixed(2)} m off)`
}

/** The root's placement in the surface cache and its mesh cards' matrix, none where it has none. */
function cacheOf(rt: WebgpuPagesRuntime, lock: Lock) {
  const surface = rt.surfaceCache
  if (!surface) return null
  const holds = (id: number) => surface.placements.rootsOf(id).includes(lock.root)
  if (lock.cache === null || !holds(lock.cache))
    lock.cache = [...surface.cache.placements.keys()].find(holds) ?? null
  const placement = lock.cache === null ? undefined : surface.cache.placements.get(lock.cache)
  if (!placement) return null
  const { meshCards } = surface.cache
  const cards = placement.meshCards >= 0 && meshCards.has(placement.meshCards)
  return {
    id: placement.id,
    world: [12, 13, 14].map((k) => placement.world[k]),
    meshCards: placement.meshCards,
    localToWorld: cards ? Array.from(meshCards.at(placement.meshCards).localToWorld) : null,
  }
}

/** An image a read is of: its segment, its place in the segment from 1, the engine's number of it. */
type Image = { label: string; index: number; frame: number | null }

/** The CPU's side of a read of `lock`'s root, its motion from `before`. */
function cpuPose(
  rt: WebgpuPagesRuntime,
  lock: Lock,
  records: { p: TrackedObject; record: number }[],
  image: Image,
  before: { at: number[]; frame: number | null } | null,
): CpuPose {
  const rank = records[0].p.rank
  // Read first: a root a parent composes composes its readers' world on read (`composeOnRead`).
  const reader = Array.from(lock.root.world.elements).slice(0, 16)
  const state = rt.compose
  const slot = state && rank < state.roots ? state.parentOf[rank] : NO_INDEX
  const composed =
    slot === NO_INDEX
      ? null
      : Array.from(
          multiplyMatrix4(
            new Float64Array(16),
            state!.worlds.subarray(slot * 16, slot * 16 + 16),
            state!.localMats.subarray(rank * 16, rank * 16 + 16),
          ),
        )
  const world = composed ?? reader
  const at = [world[12], world[13], world[14]]
  // A read's motion is an image's, the images between two reads counted where both are numbered.
  const numbered = before && before.frame !== null && image.frame !== null
  const apart = numbered ? image.frame! - before!.frame! : 1
  const step = before && apart > 0 ? at.map((v, k) => (v - before.at[k]) / apart) : null
  // Where the world puts the centre of a placement's field now: its records' box centre.
  const now = ({ field }: TrackedObject) => {
    const c = [0, 1, 2].map((a) => (field.min[a] + field.max[a]) / 2)
    return [0, 1, 2].map(
      (k) => (world[k] * c[0] + world[4 + k] * c[1] + world[8 + k] * c[2] + world[12 + k]) * CM,
    )
  }
  const centre = now(records[0].p)
  return {
    ...image,
    rank,
    name: lock.name,
    composed,
    slot: slot === NO_INDEX ? null : slot,
    reader,
    worldAt: lock.root.worldAt,
    step,
    records: records.map(({ p, record }) => ({
      record,
      instance: p.instance,
      version: p.version,
      moving: p.moving,
      taken: [p.world[12], p.world[13], p.world[14]],
      box: centreOf(p.box),
      now: now(p),
    })),
    cache: cacheOf(rt, lock),
    line: { origin: centre.map((v, k) => v + lock.rel[k]), normal: lock.normal },
  }
}

/** The van's pose read at each image of the segments `ask` names, once the page has opened on
 *  the engine's tree `root` (`armInstrument` before it): `segment` says the segment that plays,
 *  `null` between two; `done` waits for the reads still landing and stops. */
export async function openInstrument(ask: InstrumentAsk, root: string, rig: InstrumentRig) {
  const rt = watched.runtime
  if (!rt) throw new Error('BENCH_INSTRUMENT: no runtime of the engine was seen; armed too late?')
  const engine = await loadEngine(root)
  const probe = await openProbe(engine, rig.device, rt)
  const screen = await openScreenKernel(engine, rig.device, rt)
  for (const [name, kernel] of [
    ['probe', probe],
    ['screen kernel', screen],
  ] as const)
    if ('refused' in kernel)
      console.error(`[bench] van-pose: the ${name} refused: ${kernel.refused}`)
  const io = { gpu: rig.gpu, device: rig.device }
  let label: string | null = null,
    index = 0,
    lock: Lock | null = null,
    before: { at: number[]; frame: number | null } | null = null
  const pending: Promise<void>[] = []
  /** The reads of image `image`, encoded before the next frame; what they found said once they land. */
  const readImage = (image: Image, head: string) => {
    engine.slot.releaseHeld(rt)
    const placements = rt.distanceFields?.scene.meshes.placements ?? []
    const found = lock ?? findVan(rig, placements, ask.pixel)
    if (typeof found === 'string') return void console.error(`${head}: ${found}`)
    lock = found
    const records = placements.flatMap((p, record) =>
      p.root === found.root ? [{ p, record }] : [],
    )
    if (!records.length) return void console.error(`${head}: the root has no field record`)
    const cpu = cpuPose(rt, found, records, image, before)
    before = { at: (cpu.composed ?? cpu.reader).slice(12, 15), frame: image.frame }
    const view = rt.compose?.gpu?.frame.worlds
    const worlds = (view && watched.views.get(view)) ?? watched.tables.at(-1)
    const gpuAsk = { rank: cpu.rank, records: records.map((r) => r.record), worlds }
    const read = readPoseGpu(io, engine, rt, probe, {
      ...gpuAsk,
      ...cpu.line,
      instance: records[0].p.instance,
    })
    // The screen probes about the face, read after the stages, said after them (`vanProbes.ts`).
    const seen = { camera: rig.world.camera, canvas: rig.canvas() }
    const probes = faceProbes(io, engine, rt, screen, seen, cpu.line)
    pending.push(
      Promise.all([read, probes]).then(
        ([gpu, lines]) => console.error([...reportLines(cpu, gpu), ...lines].join('\n')),
        (error) => console.error(`${head}: the read failed: ${error}`),
      ),
    )
  }
  const stop = rig.world.onFrame(({ metrics }) => {
    if (label === null) return
    const image = { label, index: ++index, frame: imageNumber(metrics) }
    const head = `[bench] van-pose ${label} image ${index} (frame ${image.frame ?? 'held'})`
    // An error of the instrument is said, never thrown into the engine's frame.
    try {
      readImage(image, head)
    } catch (error) {
      console.error(`${head}: the instrument failed: ${(error as Error).stack ?? error}`)
    }
  })
  return {
    /** The segment playing now, by its label and its name, `null` between two. */
    segment(playing: string | null, name = playing) {
      label = playing !== null && ask.at.includes(name!) ? playing : null
      index = 0
    },
    async done() {
      stop()
      await Promise.all(pending)
    },
  }
}
