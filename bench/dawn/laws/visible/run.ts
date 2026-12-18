// THE VISIBLE LAW (#1618): no object visible in a brute-force reference of a pose is ever missing
// from the engine's image of it. Per seed and per motion regime, the generated scene of `scene.ts`
// is played along its path on this machine's GPU (Dawn, no browser), each frame's image read back
// as the engine's object-ID view and held to the CPU image of the same pose (`play.ts`,
// `reference.ts`): an object the CPU image shows on 16 pixels or more, thick enough that no level
// of its cell may shave it away, that the engine draws on none fails (`judge.ts`, THE RULE); one
// thinner is noted thin, never a failure — the thin ones lost on the frame they come into view or
// from behind another (`entering`) are listed apart, for a person to read. A path fails too when it
// judged no image, left more frames unjudged than `UNPAIRED_MOST`, or showed a stale image
// (`args.ts`, `failuresOf`).
//   node bench/dawn/laws/visible/run.ts [--seeds 1-8] [--regimes still,moving,fast] [--no-reopen]
//     [--hours 4] [--display 640x360] [--dump <dir> [--dump-frames <a-b>]]
// `--dump` writes each path's first frame, and its first that misses an object, under
// `<dir>/<seed>-<regime>/` (`dump.ts`); `--dump-frames` every frame of the range besides, each with
// its log (`watch.ts`) — for one path, name it alone (`--seeds 2 --regimes fast`).
// Every path hides the page past the engine's release delay at its reopen frame (ten seconds a path),
// its session opened again and every image it shows while it reloads judged; `--no-reopen` leaves
// that out. `--hours` bounds the whole run: a path is never begun past it, nor let run beyond it, and
// one it cut short fails by name — 4 hours by default, twice what 8 seeds × 3 regimes take. Each path plays in a process of its own (`path.ts`). One bench
// at a time on the machine (`../../runs/lock.ts`). The report, JSON and Markdown, lands in
// `.mesure/out/laws/`; exits 1 on any object missing or any path that ended without its result.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { measureOutput } from '../../../core/paths.ts'
import { LOCK_OWNER, waitBenchLock } from '../../runs/lock.ts'
import { runChild } from '../../runs/child.ts'
import { stamp } from '../../runs/options.ts'
import { readJson } from '../../../../scripts/git/repository-files.ts'
import { REGIMES, type Regime } from './scene.ts'
import type { PathResult } from './play.ts'
import { dumpFramesOf, failuresOf, regimesOf, seedsOf } from './args.ts'

const here = (file: string) => new URL(file, import.meta.url).pathname

const { values } = parseArgs({
  options: {
    seeds: { type: 'string', default: '1-8' },
    regimes: { type: 'string', default: REGIMES.join(',') },
    'no-reopen': { type: 'boolean', default: false },
    hours: { type: 'string', default: '4' },
    dump: { type: 'string' },
    'dump-frames': { type: 'string' },
    display: { type: 'string', default: '640x360' },
  },
})

// Every argument read before the lock is taken: a mistyped run never waits on the machine.
const seeds = seedsOf(values.seeds)
const regimes = regimesOf(values.regimes)
const dumpFrames = dumpFramesOf(values['dump-frames'], values.dump)
const reopen = !values['no-reopen']
if (!/^\d+x\d+$/.test(values.display))
  throw new Error(`VISIBLE_LAW: a display is <w>x<h>, not ${values.display}`)
const hours = Number(values.hours)
if (!(hours > 0))
  throw new Error(`VISIBLE_LAW: --hours takes a number above 0, not ${values.hours}`)
const deadline = Date.now() + hours * 3600_000
/** The most one path may take: its process killed past it. */
const PATH_MS = 1800_000

const release = await waitBenchLock(
  `visible law, ${seeds.length} seeds × ${regimes.length} regimes`,
)
const env = { ...process.env, [LOCK_OWNER]: String(process.pid) }
const out = measureOutput('laws')
mkdirSync(out, { recursive: true })
const stem = join(out, `${stamp()}-visible`)
/** What a path that ended without its result is held as: every frame unjudged, said by name. */
const broken = (seed: number, regime: Regime, ended: string): PathResult => ({
  seed,
  regime,
  frames: 0,
  agreement: 0,
  missing: [],
  thin: [],
  unpaired: [],
  retried: 0,
  staleShown: [],
  ended,
})
const results: PathResult[] = []
for (const seed of seeds)
  for (const regime of regimes) {
    // One path a process: a fresh device and page for each (`path.ts`).
    const file = `${stem}-${seed}-${regime}.json`
    const args = [here('./path.ts'), '--seed', String(seed), '--regime', regime, '--out', file]
    args.push('--display', values.display)
    if (!reopen) args.push('--no-reopen')
    if (values.dump) args.push('--dump', join(values.dump, `${seed}-${regime}`))
    if (dumpFrames) args.push('--dump-frames', dumpFrames)
    const left = deadline - Date.now()
    if (left <= 0) {
      results.push(broken(seed, regime, `not played: past the run's ${hours} h`))
      continue
    }
    const child = await runChild(args, env, false, Math.min(PATH_MS, left))
    const result = existsSync(file)
      ? (readJson(file) as PathResult)
      : broken(seed, regime, `ended ${child.status ?? child.signal}`)
    rmSync(file, { force: true })
    results.push(result)
    const said = failuresOf(result).join('; ') || 'held'
    console.error(
      `[visible] seed ${seed} ${regime}: ${result.frames} frames, agreement ${(100 * result.agreement).toFixed(1)} % (${result.transfer ?? '?'}), ${said}`,
    )
  }
release()

const failed = results.filter((result) => failuresOf(result).length)
const lines = [
  `# Visible law — ${seeds.length} seeds × ${regimes.join(', ')}${reopen ? ', reopen' : ''}`,
  '',
  '| seed | regime | frames | agreement | unpaired (retried) | stale shown | thin (entering) | missing (frame: id kind px, thick, entering, after) |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...results.map(
    ({ seed, regime, frames, agreement, missing, thin, unpaired, retried, staleShown, ended }) =>
      `| ${seed} | ${regime} | ${frames} | ${(100 * agreement).toFixed(1)} % | ${unpaired.length} (${retried}) | ${staleShown.join(' ') || '—'} | ${thin.length} (${thin.filter((one) => one.entering).length}) | ${ended ?? ''}${
        missing
          .slice(0, 6)
          .map(
            (one) =>
              `${one.frame}: ${one.id} ${one.kind} ${one.pixels} px, ${one.thickness} thick, ${one.merged ? 'merged' : 'plain'}${one.entering ? ', entering' : ''}, after ${one.after}`,
          )
          .join('; ') || '—'
      } |`,
  ),
  '',
  'An object is "merged" or "plain" as the law models its cell (`cells.ts`, the engine\'s own grid over the scene\'s places): the engine tells no page which placements a merged cell holds.',
  '',
  '## Thin, lost on the frame they came into view or from behind another',
  '',
  'Not failures (`judge.ts`, THE RULE), but what the rule cannot call: read them.',
  '',
  ...results.flatMap(({ seed, regime, thin }) =>
    thin
      .filter(({ entering }) => entering)
      .sort((a, b) => b.thickness - a.thickness || b.pixels - a.pixels)
      .slice(0, 8)
      .map(
        (one) =>
          `- seed ${seed} ${regime}, frame ${one.frame}: ${one.id} ${one.kind}, ${one.pixels} px, ${one.thickness} thick, after ${one.after}`,
      ),
  ),
  '',
  failed.length
    ? `FAILED: ${failed.length} of ${results.length} paths — ${failed
        .map((result) => `seed ${result.seed} ${result.regime}: ${failuresOf(result).join(', ')}`)
        .join('; ')}`
    : `Held: ${results.length} paths, every one judged, no object missing, no stale image.`,
]
writeFileSync(`${stem}.json`, JSON.stringify(results, null, 1))
writeFileSync(`${stem}.md`, lines.join('\n'))
console.log(lines.join('\n'))
console.log(`law: ${stem}.md`)
process.exit(failed.length ? 1 : 0)
