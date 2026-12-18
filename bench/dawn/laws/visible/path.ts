// One path of the visible law (#1618) in a process of its own, as `run.ts` spawns it under its bench
// lock: a fresh device and page for each seed and regime. Writes the path's result as JSON at `--out`.
//   node bench/dawn/laws/visible/path.ts --seed <n> --regime still|moving|fast --out <file.json>
//     [--no-reopen] [--display 640x360] [--dump <dir> [--dump-frames <a-b>]]
// `--dump` writes the first frame — and the first that misses an object — under `<dir>`: the engine's
// image, its pixels read as identifiers, the CPU image's identifiers, their difference, and the
// colours drawn against those asked (`dump.ts`). `--dump-frames` writes every frame of the range
// there too, each with its log of events and of what the engine said of it (`watch.ts`).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { installGpu } from '../../machine/device.ts'
import { installBrowser } from '../../page/dom.ts'
import { FRAME_SECONDS, REGIMES, type Regime } from './scene.ts'
import { playPath } from './play.ts'
import { frameRange } from './watch.ts'

const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    regime: { type: 'string' },
    out: { type: 'string' },
    'no-reopen': { type: 'boolean', default: false },
    display: { type: 'string', default: '640x360' },
    dump: { type: 'string' },
    'dump-frames': { type: 'string' },
  },
})
if (values['dump-frames'] && !values.dump)
  throw new Error('VISIBLE_LAW: --dump-frames writes under --dump <dir>: name one')
const seed = Number(values.seed)
const regime = values.regime as Regime
const [width, height] = (values.display ?? '').split('x').map(Number)
if (
  !Number.isInteger(seed) ||
  !REGIMES.includes(regime) ||
  !values.out ||
  !(width > 0 && height > 0)
)
  throw new Error('VISIBLE_LAW: --seed <n> --regime still|moving|fast --out <file> [--display WxH]')

// Every frame one step of the world's clock, the device's and the page's answers landed before the
// next (`../../capture/stand.ts`): one seed plays the same frames on every run.
process.env.BENCH_FIXED_STEP_MS = String(FRAME_SECONDS * 1000)
const gpu = installGpu({ limits: null, featuresOff: [] })
const browser = installBrowser(
  { width, height, ratio: 1 },
  pathToFileURL(new URL(import.meta.url).pathname).href,
  ['view'],
  [],
)
for (const canvas of browser.canvases) canvas.readable = true
const root = new URL('../../../../', import.meta.url).pathname
const engine = (await import(
  pathToFileURL(join(root, 'packages/sdk-browser/src/index.ts')).href
)) as typeof import('../../../../packages/sdk-browser/src/index.ts')
const result = await playPath(engine, { browser, gpu }, seed, regime, {
  reopen: !values['no-reopen'],
  dump: values.dump,
  dumpFrames: values['dump-frames'] ? frameRange(values['dump-frames']) : undefined,
})
writeFileSync(values.out, JSON.stringify(result))
process.exit(0)
