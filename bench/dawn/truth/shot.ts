// A segment's truth image (#1553): at the segment's last frame the clock stands, the view holds its
// image and the engine's reference capture is written as that camera's PNG with its record.
import { writeFileSync } from 'node:fs'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { BenchClock } from '../capture/frames.ts'
import type { BenchOptions } from '../runs/options.ts'
import { truthSubject, writeTruthRecord, truthStem, type TruthRecord } from './record.ts'
import { TRUTH_SETTINGS } from './settings.ts'

/** The object API's capture of the page's engine (`page/page.ts` keeps it): the same module the
 *  page's world was made by. */
type CaptureApi = {
  buffer(world: object, size: { width: number; height: number }): Promise<{ data: Uint8Array }>
}

/**
 * Takes the truth of `segment` of the world's camera, now: the clock stands for the capture (the
 * world takes no step but the one frame the capture starts with, of no time), and the image is
 * written under `options.truthDir`. Resolves to the image's path and size, as a canvas capture does.
 */
export async function takeTruth(
  world: World,
  canvas: { width: number; height: number },
  clock: BenchClock,
  options: BenchOptions,
  segment: string,
) {
  const api = (globalThis as { benchCapture?: CaptureApi }).benchCapture
  const mode = world.reference
  if (!api || !mode) throw new Error('BENCH_TRUTH: the page opened no world in reference mode')
  const { width, height } = canvas
  const standing = clock.frozen
  clock.frozen = true
  const started = process.hrtime.bigint()
  try {
    const { data } = await api.buffer(world, { width, height })
    const seconds = Number(process.hrtime.bigint() - started) / 1e9
    const path = `${truthStem(options.truthDir, segment)}.png`
    writeFileSync(path, encodePng(width, height, data))
    const record: TruthRecord = {
      ...truthSubject(options),
      segment,
      commit: options.engine.commit,
      samples: mode.samples,
      settings: TRUTH_SETTINGS,
      seconds,
      framesToHold: mode.last?.holdFrames ?? -1,
      image: path,
    }
    writeTruthRecord(options.truthDir, record)
    return { path, width, height }
  } finally {
    clock.frozen = standing
  }
}
