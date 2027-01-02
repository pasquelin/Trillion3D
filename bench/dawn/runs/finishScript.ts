// A page's script that stands, waiting on what only its frames bring (`../page/pageScript.ts`), is
// ended by the frames of a running clock (`finishScript`): the same number at every play, bounded,
// and refused by name past the bound. A play's own step (`openPlay.ts`), beside the Dawn machine's
// frames, which the page's run and document never read.
import { READER_EVERY } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/cadence.ts'
import { filesReading, readsInFlight } from '../../kit/fileFetch.ts'
import { runFrames, type BenchClock, type FrameRig } from '../capture/frames.ts'
import type { PageScript } from '../page/pageScript.ts'

/** The most frames of a running clock a script's end is waited for: ten seconds of its world's
 *  time at the bench's 120 Hz. */
const SCRIPT_FRAMES_MOST = 1200

/** What a script that does not end waits on, as far as the bench sees: its files, or neither its
 *  files nor its workers. */
function waitsOn() {
  const reads = readsInFlight()
  return reads
    ? `${reads} file reads in flight (${filesReading().slice(0, 4).join(', ') || 'in a worker'})`
    : 'no file nor worker of the page: a promise none of its frames settled — a wait on its world’s time past the bound, an event no one sends'
}

/**
 * Runs the world's clock frame by frame until `script` ends — a wait on its world's own time
 * passes as the frames move it —, the frames counted and said; none for a script that ended. One
 * reader of the engine's frame time stays open across the frames. Throws the script's own error
 * where it failed, and BENCH_PAGE_SCRIPT, naming what it waits on, where it has not ended after
 * `most` frames. Resolves to the frames run.
 */
export async function finishScript(
  rig: FrameRig,
  clock: BenchClock,
  script: PageScript,
  page: string,
  most = SCRIPT_FRAMES_MOST,
) {
  let frames = 0
  if (script.state === 'running') {
    const time = await rig.world.diagnostic.time.open({ every: READER_EVERY })
    try {
      for (; script.state === 'running' && frames < most; frames++)
        await runFrames(rig, clock, 1, undefined, time)
    } finally {
      time.close()
    }
  }
  const seconds = ((frames * clock.step) / 1000).toFixed(3)
  if (script.state === 'failed') throw script.error
  if (script.state === 'running')
    throw new Error(
      `BENCH_PAGE_SCRIPT: ${page}'s script has not ended after ${frames} frames, ${seconds} s of its world's time: it waits on ${waitsOn()}`,
    )
  if (frames)
    console.error(
      `[bench] ${page}: its script ended after ${frames} frames, ${seconds} s of its world's time from its loads landed`,
    )
  return frames
}

/** Loads the page (`load`), then runs its script to its end (`finishScript`): what a script that took
 *  frames added meanwhile is loaded as the page's own, before the play goes on (#1710). */
export async function loadPage(
  rig: FrameRig,
  clock: BenchClock,
  script: PageScript,
  page: string,
  load: () => Promise<void>,
) {
  await load()
  rig.log?.segment('script')
  if (await finishScript(rig, clock, script, page)) await load()
}
