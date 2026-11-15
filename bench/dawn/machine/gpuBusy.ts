// How busy the GPU is with other programs, read before and after a play, while the bench draws
// nothing: the GPU is shared, and a window server, a terminal or a page drawing elsewhere takes time
// the bench would count as its own. Through a segment the same gauge reads the bench's frames too.
import { execFile, execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { stats } from '../../core/chrono.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

const IOREG = ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']
/** The share of the GPU in the accelerator's `ioreg` text, 0–100, or `null` where it says none. */
const utilizationOf = (text: string) => {
  const found = /"Device Utilization %"=(\d+)/.exec(text)
  return found ? Number(found[1]) : null
}

/** The macOS accelerator's `ioreg` text, or `null` where `ioreg` does not answer. */
function ioregText(): string | null {
  try {
    return execFileSync('ioreg', IOREG, { encoding: 'utf8' })
  } catch {
    return null
  }
}

/** The share of the GPU the macOS accelerator says it is busy, 0–100, or `null` where none says. */
function gpuUtilization(): number | null {
  return utilizationOf(ioregText() ?? '')
}

/** The memory the macOS accelerator says the GPU holds in use, bytes — the whole machine's
 *  (`In use system memory`) —, or `null` where none says: read beside a process's heap and
 *  resident bytes, a growth of the GPU's own memory is told apart from theirs. */
export function gpuMemoryInUse(): number | null {
  const found = /"In use system memory"=(\d+)/.exec(ioregText() ?? '')
  return found ? Number(found[1]) : null
}

/** The median and highest of the readings. */
const readingOf = (read: number[]) => {
  const { medianeMs: median } = stats(read)
  return { median, max: maxOf(read) }
}

/** Above this median share the GPU is called busy: the run is marked disturbed in its report. */
const BUSY_PERCENT = 30

/** The GPU's share taken by others over `samples` readings `everyMs` apart: median and highest,
 *  `null` where the machine does not say. */
export async function gpuBusy(samples = 8, everyMs = 250) {
  const read: number[] = []
  for (let i = 0; i < samples; i++) {
    const value = gpuUtilization()
    if (value !== null) read.push(value)
    if (i < samples - 1) await sleep(everyMs)
  }
  if (!read.length) return null
  const reading = readingOf(read)
  return { ...reading, busy: reading.median > BUSY_PERCENT }
}

/** Starts one reading of the gauge without stopping the event loop: `done` takes the share once
 *  `ioreg` answers, `null` where it says none. */
const ioregReading = (done: (value: number | null) => void) =>
  void execFile('ioreg', IOREG, { encoding: 'utf8' }, (error, text) =>
    done(error ? null : utilizationOf(text)),
  )

/** The gauge read through a stretch of frames: `between()`, called between two frames, in no
 *  frame's window, starts a reading (`take`) once `everyMs` passed since the last began and none is
 *  out — starting a process costs the main thread time a frame would count as its own, and only
 *  the answer, a few kilobytes, lands in one; `stop()` gives the readings' median, highest and
 *  count (`null` for none). Through a segment it reads the whole device's use, the bench's own
 *  frames included: how busy the GPU was, not by whom. The bench cannot take its own share out: the
 *  figure is the accelerator's, its averaging its own, and the bench times only the passes it wraps
 *  in a frame, never its own commands. */
export function watchGpu(
  everyMs = 500,
  take: (done: (value: number | null) => void) => void = ioregReading,
) {
  const read: number[] = []
  let last = -Infinity,
    out = false
  return {
    between() {
      const now = performance.now()
      if (out || now - last < everyMs) return
      last = now
      out = true
      take((value) => {
        out = false
        if (value !== null) read.push(value)
      })
    },
    stop() {
      if (!read.length) return null
      return { ...readingOf(read), n: read.length }
    },
  }
}
