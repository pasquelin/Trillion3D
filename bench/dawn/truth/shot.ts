// A camera's truth image (#1553): at a captured frame the clock stands, the view holds its image
// and the engine's reference capture is written as that camera's PNG with its record — and, for a
// ghost's reference (#1598), the world's poses it was drawn at, its camera and, where a window's
// mask reads it, its depth.
import { rmSync, writeFileSync } from 'node:fs'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { BenchClock } from '../capture/frames.ts'
import { benchCapture } from '../page/page.ts'
import type { BenchOptions } from '../runs/options.ts'
import { truthSubject, writeTruthRecord, truthStem, type TruthRecord } from './record.ts'
import { depthMetres, writeDepth, type CameraRecord } from './depthView.ts'

/** What the main view's images were drawn or held for while the capture ran
 *  (`world.diagnostic.why`): each verdict and reason counted, and the last images. */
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
    last: main.slice(-4).map(({ verdict, because, reasons }) => ({ verdict, because, reasons })),
  })
}

/** The texture tiles' counters a capture is read by (`counters.ts`, the engine's metrics). */
const TILE_COUNTERS = [
  'textureTilesRequested',
  'textureTilesPending',
  'textureTilesDeferred',
  'textureTilesServed',
  'textureTilesEvicted',
  'textureTilesRefused',
  'textureTilesResident',
] as const

/** A tile counter as an image's metrics hold it: a number, or `null` where they hold none — a
 *  world streaming no texture —, never read as a value. */
const counterOf = (metrics: Record<string, unknown>, key: string) => {
  const value = metrics[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Whether a counter moved from one image to the next: both read, and not alike. */
const movedFrom = (was: number | null, now: number | null) =>
  was !== null && now !== null && was !== now

/**
 * Watches the texture tiles while a capture runs: a view that never holds for its textures
 * (`texturesPending`) says here what kept them moving — tiles served, evicted or refused image
 * after image, or left pending. `read` gives the counters' first and last values — `null` for one
 * the metrics hold none of, named `missing` —, and the images that served, evicted or refused a
 * tile, or left one pending, counted where the counter was read on both; `off` stops the watch.
 */
export function watchTiles(world: Pick<World, 'onFrame'>) {
  type Counts = Record<(typeof TILE_COUNTERS)[number], number | null>
  let first: Counts | null = null
  let last: Counts | null = null
  const moved = { served: 0, evicted: 0, refused: 0, pending: 0 }
  const off = world.onFrame(({ metrics }) => {
    const read = metrics as unknown as Record<string, unknown>
    const now = Object.fromEntries(
      TILE_COUNTERS.map((key) => [key, counterOf(read, key)]),
    ) as Counts
    if (last) {
      if (movedFrom(last.textureTilesServed, now.textureTilesServed)) moved.served++
      if (movedFrom(last.textureTilesEvicted, now.textureTilesEvicted)) moved.evicted++
      if (movedFrom(last.textureTilesRefused, now.textureTilesRefused)) moved.refused++
    }
    if ((now.textureTilesPending ?? 0) > 0) moved.pending++
    first ??= now
    last = now
  })
  const missing = () => TILE_COUNTERS.filter((key) => !last || last[key] === null)
  return {
    off,
    read: () => JSON.stringify({ first, last, missing: missing(), imagesThat: moved }),
  }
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
  camera?: CameraRecord
  depth?: () => Promise<Float32Array>
}

/**
 * Takes the truth of the camera `shot` of `segment` of the world's camera, now: the clock stands for
 * the capture (the world takes no step but the one frame the capture starts with, of no time), and
 * the image is written under `options.truthDir`, opaque as a canvas capture is, with what `extra`
 * holds. Resolves to the image's path and size, as a canvas capture does. A camera the engine
 * refuses as its own (`CAMERA_REFUSALS`) resolves to its refusal as it named it, its image and
 * record of an older run taken out of the folder, and the play goes on; any other failure ends the
 * play, named.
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
  const standing = clock.frozen
  clock.frozen = true
  const started = process.hrtime.bigint()
  // Why each image of the capture was drawn or held, said once it is over.
  const why = await world.diagnostic.why.open()
  const tiles = watchTiles(world)
  try {
    const taken = await api.buffer(world, { width, height }).catch((error: unknown) => {
      const named = refusal(error, shot)
      if (!CAMERA_REFUSALS.has((error as { code?: string }).code)) throw named
      for (const kind of ['png', 'json', 'depth.f32'])
        rmSync(`${truthStem(options.truthDir, shot)}.${kind}`, { force: true })
      console.error(`[bench] truth refused: ${named.message}`)
      return { refused: named.message }
    })
    if ('refused' in taken) return taken
    const { data } = taken
    const seconds = Number(process.hrtime.bigint() - started) / 1e9
    for (let at = 3; at < data.length; at += 4) data[at] = 255
    const stem = truthStem(options.truthDir, shot)
    const path = `${stem}.png`
    writeFileSync(path, encodePng(width, height, data))
    const { poses, camera } = extra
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
      ...(camera && { camera }),
      ...(depth && { depth }),
    }
    writeTruthRecord(options.truthDir, record)
    console.error(
      `[bench] truth ${shot}: ${seconds.toFixed(1)} s, held in ${record.framesToHold} frames (${record.secondsToHold.toFixed(1)} s)`,
    )
    return { path, width, height }
  } finally {
    console.error(`[bench] truth ${shot}, the capture's images: ${holdReasons(why)}`)
    console.error(`[bench] truth ${shot}, the capture's texture tiles: ${tiles.read()}`)
    tiles.off()
    why?.close()
    clock.frozen = standing
  }
}
