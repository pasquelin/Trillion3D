// The page of the moving-vehicle cadence proof (`vehicle-cadence.gpu.ts`): a generated car driven at
// full throttle over a generated terrain, through the public SDK alone, its chase camera written in
// `world.beforeFrame`, the world leading its own loop on a display of 120 Hz the page plays.
//
// The display: a refresh every `REFRESH` ms of its own time; the frames the page asked for run at
// the refresh's timestamp, as the main thread frees in the display's time. It shows what the pace
// grid's display and GPU queue (`playedQueue.ts`) make of every submit the page made, at its time
// from the refresh's start (the real CPU lead, not the engine's reading of it), every canvas texture
// taken between two submits, each frame's GPU time as the engine's timer read it — else the
// device's answer, each image run on the GPU alone —; the loop's images in flight are the played
// queue's. The display's time runs as the frames need, so a machine whose main thread is slow
// plays the same display — from the world's first frame, every refresh the page reports counted
// from it: before it, the world opens (an `auto` world reads the hardware benchmark's kept result,
// its programs compile), seconds of the page's own time, which the display plays at its
// period and the run does not count (`OPENING`). The run lasts `seconds` past it, and on until
// `JUDGED` images drawn under way were shown (`handedFrom`), at a heavy load as at a light one.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { probeWorldDevice } from '../../../packages/sdk-browser/src/api/capability/worldReady.ts'
import * as played from './playedDisplay.ts'
// The engine's own source modules: the same instances the measured world runs, so the ledger of compiles in flight is the world's.
import { heldCompiles } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { playQueue, playRefresh, ruleOf, watchSubmits } from './playedQueue.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { VEHICLE_MASSES } from '../../../packages/sdk-core/src/physics/vehicle/kit.fixture.ts'

// Diagnostic, removable: the runtime of the world, read for the device the compiles in flight are kept by.
const runtime = keepWorldRuntime()

/** The refreshes the opening is given, and past it the judged frames: a minute each at most. */
const OPENING = 7200

/** One drawn frame, as the page read it in `world.onFrame`. */
export type CadenceFrame = {
  /** The refresh it was drawn at, and the one its image was shown at, counted from the world's first frame. */
  drawn: number
  shown: number
  /** The world's seconds the frame stepped (`FrameInfo.delta`). */
  delta: number
  /** The angle, radians, between the camera's forward and the car, as the frame drew them. */
  aim: number
  /** The car's place as the frame drew it. */
  at: [number, number, number]
  /** The GPU time the display placed the image by, ms (`timer`, else `answer`); the engine
   *  timer's last reading when the frame was drawn, null before its first; the time the
   *  device took to answer the page; the frame's CPU time as the engine reads it
   *  (`FrameMetrics.cpuFrameMs`), and as the page's refresh spent it to its `onFrame` (`lead`). */
  gpu: number
  timer: number | null
  answer: number
  cpu: number
  lead: number
}

/** What the page reads: the frames drawn, the refreshes the world took to draw its first frame and
 *  the ones played from it, the car's last speed, and whether the world's device was granted GPU
 *  timestamps (`timestamp-query`), which the engine's timer, and the cadence with it, read the GPU
 *  time by. */
export type CadenceReading = {
  frames: CadenceFrame[]
  /** The refreshes the images the played display never showed were drawn at. */ dropped: number[]
  opening: number
  refreshes: number
  speed: number
  timestampQuery: boolean
  /** What the played display shows of the frames under way, by the pace's rule (`ruleOf`). */
  rule: ReturnType<typeof ruleOf>
  /** The engine's timer as the last frame reported it (`metrics.gpuTimer`: what it counted, what it skipped and why) the last error a sample carried (`metrics.gpuPassMs`) and the names of the compiles the frames waited for (`waitedFor`), said by a failure that reads no time. */
  timer: unknown
}

/** The terrain's height at `x, z`: gentle rolls a car drives over. */
const height = (x: number, z: number) => 0.4 * Math.sin(x / 13) * Math.sin(z / 17)

/**
 * Drives the car on a canvas drawn at `pixelRatio` (the GPU's load: a ratio of 3 draws nine times
 * the pixels of 1) for `seconds` of the display's time, and on until `JUDGED` images drawn under
 * way (`UNDER_WAY`) were shown, and reads every frame drawn.
 */
export function run({ seconds, pixelRatio }: { seconds: number; pixelRatio: number }) {
  return runOnDevice<CadenceReading>(async (_device, _events, result) => {
    const sdk = await measurementSdk()
    // The world draws on a device of its own, handed in, so the page hears its submits: the
    // engine's shared device outlives a world a while, and a ratio after the first would find it.
    const device = await probeWorldDevice()
    // What the run opened, each let go once it is, whichever step of the opening threw.
    const opened: {
      display?: ReturnType<typeof played.playDisplay>
      canvas?: HTMLCanvasElement
      world?: ReturnType<typeof sdk.createWorld>
    } = {}
    try {
      const display = (opened.display = played.playDisplay())
      const canvas = (opened.canvas = proofCanvas(`vehicle-cadence-${pixelRatio}`))
      const world = (opened.world = sdk.createWorld(canvas, {
        physics: true,
        pixelRatio,
        renderScale: 1,
        device,
      }))
      await world.ready
      const watch = watchSubmits(device, canvas, runtime)
      world.scene.background = sdk.math.color('#9cc3d9')
      world.camera.far = 600
      const sun = sdk.light.directional({ intensity: 3, color: '#fff4e2', castShadow: true })
      sun.position.set(40, 60, -20)
      world.scene.add(sun, sdk.light.hemisphere({ intensity: 1.2 }))
      // The terrain: 400 m square, 160 cells a side, its height rolled, simulated as its triangles.
      const ground = sdk.geometry.plane(400, 400, 160, 160).rotateX(-HALF_PI)
      const place = ground.getAttribute('position')!
      for (let i = 0; i < place.count; i++)
        place.array[i * 3 + 1] = height(place.array[i * 3], place.array[i * 3 + 2])
      place.needsUpdate = true
      ground.computeVertexNormals()
      const terrain = sdk.object.mesh(
        ground,
        sdk.material.meshStandard({ color: '#6f8f4f', roughness: 0.9, physics: 'stone' }),
      )
      terrain.physics = { type: 'static', shape: { type: 'triangles' } }
      // The car: the body of `VEHICLE_SPECS`'s machine, four wheels at their rest, facing −z.
      const paint = sdk.material.meshStandard({ color: '#c03020', metalness: 0.6, roughness: 0.3 })
      const body = sdk.object.mesh(sdk.geometry.box(1.8, 0.5, 4.4), paint)
      body.physics = { mass: VEHICLE_MASSES.car }
      body.position.set(0, height(0, 0) + 0.33 + 0.3 + 0.05, 0)
      const rubber = sdk.material.meshStandard({ color: '#202020', roughness: 0.8 })
      const wheels = [-1, 1].flatMap((z) =>
        [-0.8, 0.8].map((x) => {
          const wheel = sdk.object.mesh(sdk.geometry.cylinder(0.33, 0.33, 0.25), rubber)
          wheel.position.set(x, -0.3, z * 1.33)
          wheel.rotation.z = HALF_PI
          body.add(wheel)
          return wheel
        }),
      )
      world.scene.add(terrain, body)
      const car = sdk.vehicle.car(body, { wheels })
      world.physics.add(car)
      car.drive({ throttle: 1, brake: 0, steer: 0, handbrake: false })
      // The chase camera, ahead of each frame: the pose this frame draws (`docs/SDK.md`, Loop).
      world.beforeFrame(() => {
        world.camera.position.set(0, 2.5, 7).applyQuaternion(body.quaternion).add(body.position)
        world.camera.lookAt(body.position)
        world.invalidate()
      })
      /** The device the engine's ledgers are keyed by: the session's handle, not the world's device, none before a frame entered. */
      const engineDevice = () => runtime()?.gpu.device ?? undefined
      /** The frame the last refresh drew, if it drew one. */
      const last: { frame?: Omit<CadenceFrame, 'shown' | 'gpu' | 'answer'> } = {}
      let timer: number | null = null
      let timerStats: unknown = null
      let timerError: unknown = null
      /** The names of the compiles the frames waited for, over the whole run (`heldCompiles`): what the frames held on an answer (`skippedFrames.answering`) waited for. */
      const waitedFor = new Set<string>()
      /** Each wait, by name: the refresh it was first seen at, and the one it was last seen at (the frames the page was told of; counted from the world's first frame, as the frames' own), with how many frames saw it. */
      const waits = new Map<string, { from: number; to: number; frames: number }>()
      /** The render sizes the frames reported: a size that steps down says the budget refused the targets. */
      const sizes = new Set<string>()
      /** Every image of the run, by what the engine did with it and why (`world.diagnostic.why`): how many, the refreshes between which (from the world's first frame), and the
       *  milliseconds a refused grant was to be asked again in (`WhyImage.retryInMs`). */
      const told = new Map<
        string,
        { count: number; from: number; to: number; retryInMs: number[] }
      >()
      /** The verdicts and the causes of every image of the run, every view's, summed over the reads: what moved the revisions, by origin. */
      const totals = {
        verdicts: {} as Record<string, number>,
        causes: {} as Record<string, number>,
      }
      const why = await world.diagnostic.why.open()
      // The engine's timer, timing every image: each frame reads the samples landed since the last.
      const time = await world.diagnostic.time.open()
      let k = 0
      /** The refresh of the world's first frame, the run's first: none while it opens. */
      const first: { at?: number } = {}
      const forward = sdk.math.vector3()
      world.onFrame(({ delta, metrics }) => {
        const at = k - (first.at ??= k)
        timer = time.read()?.gpu.frame?.mean ?? timer
        timerStats = metrics.gpuTimer
        timerError = metrics.gpuPassMs?.error ?? timerError
        const engine = engineDevice()
        const read = why.read()
        const images = read?.images ?? []
        if (engine) {
          for (const name of heldCompiles(engine)) waitedFor.add(`compile: ${name}`)
          // The answer the last image read was held on (`WhyImage.answer`).
          const answer = images.at(-1)?.answer
          if (answer) waitedFor.add(`answer: ${answer}`)
          for (const name of [
            ...heldCompiles(engine).map((n) => `compile: ${n}`),
            ...(answer ? [`answer: ${answer}`] : []),
          ]) {
            const wait = waits.get(name) ?? { from: at, to: at, frames: 0 }
            wait.to = at
            wait.frames++
            waits.set(name, wait)
          }
        }
        sizes.add(`${metrics.renderWidth}x${metrics.renderHeight}`)
        for (const counts of Object.values(read?.counts ?? {}))
          for (const table of ['verdicts', 'causes'] as const)
            for (const [name, count] of Object.entries(counts[table]))
              totals[table][name] = (totals[table][name] ?? 0) + count
        for (const image of images) {
          // The compiles in flight now are the ones the last image read waits on, if it was held on them;
          // an older image's are gone.
          const names =
            image === images[images.length - 1] && image.answer === 'pipelines' && engine
              ? [...heldCompiles(engine)]
              : []
          const key = [
            image.verdict,
            ...(image.because ? [`because ${image.because}`] : []),
            ...(image.answer ? [`answer ${image.answer}`] : []),
            ...(image.term ? [`term ${image.term}`] : []),
            ...(names.length ? [`compiles ${names.join(', ')}`] : []),
            ...(image.reasons.length ? [`unsettled ${image.reasons.join(', ')}`] : []),
          ].join(' | ')
          const seen = told.get(key) ?? { count: 0, from: at, to: at, retryInMs: [] }
          seen.count++
          seen.to = at
          if (image.retryInMs !== null && !seen.retryInMs.includes(image.retryInMs))
            seen.retryInMs.push(image.retryInMs)
          told.set(key, seen)
        }
        const { position } = body,
          eye = world.camera.position
        world.camera.getWorldDirection(forward)
        const to = [position.x - eye.x, position.y - eye.y, position.z - eye.z]
        const cos =
          (to[0] * forward.x + to[1] * forward.y + to[2] * forward.z) / length3(to[0], to[1], to[2])
        last.frame = {
          drawn: at,
          delta,
          aim: Math.acos(Math.min(1, cos)),
          at: [position.x, position.y, position.z],
          timer,
          cpu: metrics.cpuFrameMs,
          lead: watch.elapsed(),
        }
      })
      const refreshes = Math.round((seconds * 1000) / played.REFRESH)
      const images = playQueue<Omit<CadenceFrame, 'shown'>>()
      for (k = 0; k < (first.at ?? 0) + OPENING; k++) {
        const under = (first.at ?? Infinity) + played.UNDER_WAY,
          judged = images.handedFrom(under, (frame) => frame.timer !== null)
        if (k - (first.at ?? k) >= refreshes && judged >= played.JUDGED) break
        if (display.waiting && images.free(k)) {
          last.frame = undefined
          const parts = { display, watch, images, runtime: runtime(), device }
          await playRefresh(k, parts, () => last.frame)
        }
        // Answers, physics ticks and pages land between refreshes; opening, the page's own time.
        await new Promise((done) => setTimeout(done, first.at === undefined ? played.REFRESH : 0))
        if (world.physics.error) throw new Error(String(world.physics.error))
      }
      const opening = first.at
      if (opening === undefined)
        throw new Error(`the world drew no frame in ${OPENING} refreshes of its opening`)
      why.close()
      time.close()
      // The images begun in the last refreshes may still be owed as the run stops: not judged.
      result.rule = ruleOf(images.shots, opening + played.UNDER_WAY, k - 8, k)
      result.frames = images.shots.flatMap((shot, i) =>
        Number.isFinite(shot.shown) ? [{ ...images.infos[i], shown: shot.shown - opening }] : [],
      )
      result.dropped = images.shots.flatMap((shot, i) =>
        Number.isFinite(shot.shown) ? [] : [images.infos[i].drawn],
      )
      result.opening = opening
      result.refreshes = k - opening
      result.speed = car.speed
      result.timestampQuery = device.features.has('timestamp-query')
      result.timer = {
        stats: timerStats,
        lastError: timerError,
        waitedFor: [...waitedFor],
        sizes: [...sizes],
        told: Object.fromEntries(told),
        waits: Object.fromEntries(waits),
        entered: totals.verdicts,
        causes: totals.causes,
      }
    } finally {
      // Each let go even when the one before threw: a world whose dispose throws keeps no device.
      try {
        opened.world?.dispose()
      } finally {
        try {
          opened.display?.restore()
        } finally {
          try {
            device.destroy()
          } finally {
            opened.canvas?.remove()
          }
        }
      }
    }
  })
}
