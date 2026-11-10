// A camera's truth image (#1553): at a captured frame the clock stands, the view holds its image
// and the engine's reference capture is written as that camera's PNG with its record.
import { writeFileSync } from 'node:fs'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { BenchClock } from '../capture/frames.ts'
import { benchCapture } from '../page/page.ts'
import type { BenchOptions } from '../runs/options.ts'
import { truthSubject, writeTruthRecord, truthStem, type TruthRecord } from './record.ts'
import { TRUTH_SETTINGS } from './settings.ts'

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

/** The engine's refusal of a capture, named as it named it: `BENCH_TRUTH: <code> …`. */
function refusal(error: unknown, shot: string) {
  const { code, message, details } = error as { code?: string; message?: string; details?: unknown }
  return new Error(
    `BENCH_TRUTH: ${code ?? 'ERROR'} at ${shot}: ${message ?? String(error)} ${JSON.stringify(details ?? null)}`,
    { cause: error },
  )
}

/**
 * Takes the truth of the camera `shot` of `segment` of the world's camera, now: the clock stands for
 * the capture (the world takes no step but the one frame the capture starts with, of no time), and
 * the image is written under `options.truthDir`, opaque as a canvas capture is. Resolves to the
 * image's path and size, as a canvas capture does. A camera the engine refuses by a reference's name
 * (`REFERENCE_*`: a view that never holds, samples past their bound, …) resolves to its refusal as it
 * named it, no image written, and the play goes on; any other failure ends the play.
 */
export async function takeTruth(
  world: World,
  canvas: { width: number; height: number },
  clock: BenchClock,
  options: BenchOptions,
  { segment, shot }: { segment: string; shot: string },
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
  try {
    const taken = await api.buffer(world, { width, height }).catch((error: unknown) => {
      const named = refusal(error, shot)
      if (!(error as { code?: string }).code?.startsWith('REFERENCE_')) throw named
      console.error(`[bench] truth refused: ${named.message}`)
      return { refused: named.message }
    })
    if ('refused' in taken) return taken
    const { data } = taken
    const seconds = Number(process.hrtime.bigint() - started) / 1e9
    for (let at = 3; at < data.length; at += 4) data[at] = 255
    const path = `${truthStem(options.truthDir, shot)}.png`
    writeFileSync(path, encodePng(width, height, data))
    const record: TruthRecord = {
      ...truthSubject(options),
      segment,
      shot,
      commit: options.engine.commit,
      samples: mode.samples,
      settings: TRUTH_SETTINGS,
      seconds,
      framesToHold: mode.last!.holdFrames,
      secondsToHold: mode.last!.holdSeconds,
      image: path,
    }
    writeTruthRecord(options.truthDir, record)
    console.error(
      `[bench] truth ${shot}: ${seconds.toFixed(1)} s, held in ${record.framesToHold} frames (${record.secondsToHold.toFixed(1)} s)`,
    )
    return { path, width, height }
  } finally {
    console.error(`[bench] truth ${shot}, the capture's images: ${holdReasons(why)}`)
    why?.close()
    clock.frozen = standing
  }
}
