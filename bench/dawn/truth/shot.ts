// A camera's truth image (#1553): at a captured frame the clock stands, the view holds its image
// and the engine's reference capture is written as that camera's PNG with its record — and, for a
// ghost's reference (#1598), the world's poses it was drawn at, its camera and, where a window's
// mask reads it, its depth. The capture is that instant: a world it moved ends the play by name.
import { rmSync, writeFileSync } from 'node:fs'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { BenchClock } from '../capture/frames.ts'
import { posesDigest } from '../capture/poses.ts'
import { benchCapture } from '../page/page.ts'
import type { BenchOptions } from '../runs/options.ts'
import { truthSubject, writeTruthRecord, truthStem, type TruthRecord } from './record.ts'
import type { CameraRecord } from '../capture/cameraRecord.ts'
import { depthMetres, writeDepth } from './depthView.ts'

/** What the main view's images were drawn or held for while the capture ran
 *  (`world.diagnostic.why`): each verdict, reason and cause counted — a tile served (`tilesServed`)
 *  among the causes, what a view never held for its textures was kept moving by —, and the last
 *  images. The capture's images are the session's alone: the world's frame hooks hear none. */
function holdReasons(window: Awaited<ReturnType<World['diagnostic']['why']['open']>>) {
  const read = window?.read()
  const main = (read?.images ?? []).filter((image) => image.role === 'main')
  const counted = (names: (string | null)[]) =>
    names.reduce<Record<string, number>>(
      (counts, name) => ((counts[name ?? 'held'] = (counts[name ?? 'held'] ?? 0) + 1), counts),
      {},
    )
  return JSON.stringify({
    images: main.length,
    verdicts: counted(main.map((image) => image.verdict)),
    because: counted(main.map((image) => image.because)),
    unsettled: counted(main.flatMap((image) => image.reasons)),
    causes: counted(main.flatMap((image) => image.causes)),
    last: main.slice(-4).map(({ verdict, because, reasons }) => ({ verdict, because, reasons })),
  })
}

/** The world's poses as a capture of it reads them (`../capture/poses.ts`). */
type Posed = Parameters<typeof posesDigest>[0]

/**
 * The world's poses once the capture of `shot` is over, said beside `before`, read as it began; a
 * world they differ in ends the play by name (`BENCH_TRUTH_MOVED`): a reference is the instant it
 * was asked at, and the frames of its capture move nothing — no step of the world's clock, its
 * clips or its physics, no frame hook of the world nor of its page —, or the play goes on from
 * another world than a live play's, and every reference after it is of that other world.
 */
function stoodStill(world: Posed, shot: string, before: string) {
  const after = posesDigest(world)
  console.error(`[bench] truth ${shot}: poses ${before} before its capture, ${after} after`)
  if (after !== before)
    throw new Error(
      `BENCH_TRUTH_MOVED: ${shot}: the world moved while its capture was drawn, its poses ${before} before it and ${after} after`,
    )
}

/** The refusals that are the camera's own: a view that does not hold, samples past their bound,
 *  shadows coarser than they ask. Any other — a capture busy, a canvas resized — is the harness's. */
const CAMERA_REFUSALS: ReadonlySet<string | undefined> = new Set([
  'REFERENCE_NOT_HELD',
  'REFERENCE_SAMPLE_NOT_DRAWN',
  'REFERENCE_SHADOWS_REDUCED',
])

/** The engine's refusal of a capture, named as it named it: `BENCH_TRUTH: <code> …`. */
function refusal(error: unknown, shot: string) {
  const { code, message, details } = error as { code?: string; message?: string; details?: unknown }
  return new Error(
    `BENCH_TRUTH: ${code ?? 'ERROR'} at ${shot}: ${message ?? String(error)} ${JSON.stringify(details ?? null)}`,
    { cause: error },
  )
}

/** What a reference's record holds beside its image: the world's poses at the frame (`poses`,
 *  `../capture/poses.ts`), the camera it is drawn from, and the engine's reversed depth of its last
 *  sample, read once the samples are drawn, where a window's mask reads it. */
type ShotExtra = {
  poses?: string
  /** What the engine drew at the frame the truth is of, and what the world could not draw
   *  (`../ghost/census.ts`). */
  census?: Record<string, number>
  refusals?: string[]
  /** Why the truth's own image may miss an object, read as it ends (`SceneQuiet.aside`). */
  incomplete?: () => string | null
  camera?: CameraRecord
  depth?: () => Promise<Float32Array>
}

/**
 * Takes the truth of the camera `shot` of `segment` of the world's camera, now: the clock stands for
 * the capture, which draws no frame of the world, and the image is written under
 * `options.truthDir`, opaque as a canvas capture is, with what `extra` holds. Resolves to the
 * image's path and size, as a canvas capture does, and why it may miss an object. The world's poses
 * — `extra.poses`, else read as it begins — are read again once the capture is over (`stoodStill`):
 * a world it moved ends the play by name, refused or not. A camera the engine refuses as its own
 * (`CAMERA_REFUSALS`) resolves to its refusal as it named it, its image and record of an older run
 * taken out of the folder, and the play goes on; any other failure ends the play, named.
 */
export async function takeTruth(
  world: World,
  canvas: { width: number; height: number },
  clock: BenchClock,
  options: BenchOptions,
  { segment, shot, ...extra }: { segment: string; shot: string } & ShotExtra,
) {
  const api = benchCapture()
  const mode = world.reference
  if (!api || !mode) throw new Error('BENCH_TRUTH: the page opened no world in reference mode')
  const { width, height } = canvas
  const before = extra.poses ?? posesDigest(world)
  const standing = clock.frozen
  clock.frozen = true
  const started = process.hrtime.bigint()
  // Why each image of the capture was drawn or held, said once it is over.
  const why = await world.diagnostic.why.open()
  try {
    const taken = await api.buffer(world, { width, height }).catch((error: unknown) => {
      const named = refusal(error, shot)
      if (!CAMERA_REFUSALS.has((error as { code?: string }).code)) throw named
      for (const kind of ['png', 'json', 'depth.f32'])
        rmSync(`${truthStem(options.truthDir, shot)}.${kind}`, { force: true })
      console.error(`[bench] truth refused: ${named.message}`)
      return { refused: named.message }
    })
    stoodStill(world, shot, before)
    if ('refused' in taken) return taken
    const incomplete = extra.incomplete?.()
    const { data } = taken
    const seconds = Number(process.hrtime.bigint() - started) / 1e9
    for (let at = 3; at < data.length; at += 4) data[at] = 255
    const stem = truthStem(options.truthDir, shot)
    const path = `${stem}.png`
    writeFileSync(path, encodePng(width, height, data))
    const { poses, camera, census, refusals } = extra
    const depth =
      extra.depth && camera ? writeDepth(stem, depthMetres(await extra.depth(), camera.near)) : null
    const record: TruthRecord = {
      ...truthSubject(options),
      segment,
      shot,
      commit: options.engine.commit,
      samples: mode.samples,
      settings: options.reference,
      seconds,
      framesToHold: mode.last!.holdFrames,
      secondsToHold: mode.last!.holdSeconds,
      image: path,
      ...(poses && { poses }),
      ...(census && { census }),
      ...(refusals && { refusals }),
      ...(incomplete && { incomplete }),
      ...(camera && { camera }),
      ...(depth && { depth }),
    }
    writeTruthRecord(options.truthDir, record)
    console.error(
      `[bench] truth ${shot}: ${seconds.toFixed(1)} s, held in ${record.framesToHold} frames (${record.secondsToHold.toFixed(1)} s)`,
    )
    return { path, width, height, ...(incomplete && { incomplete }) }
  } finally {
    console.error(`[bench] truth ${shot}, the capture's images: ${holdReasons(why)}`)
    why?.close()
    clock.frozen = standing
  }
}
