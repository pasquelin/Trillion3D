// A site play's report (`sitePlay.ts`): one JSON and one Markdown under `.mesure/out/site-play/`,
// as the bench writes its own. The levels the play ran at, each set's Node bench line to paste. Per
// path, the settings its passes played with, each pass's frame interval (median, 95th percentile,
// highest), images a second, the GPU's and the CPU's times side by side (never added), what limited
// the frame, the frame kinds, every field beyond them, the levels each pass ran at; across the
// passes at one level, the median and the spread, the path flagged for a replay past 5 % — passes
// at different levels refused by name, never one median. Then the pictures' passes, and why the
// play stopped. The folder of the panel's JSON and the pictures is made for the play and removed
// again where the play throws (`inPlayFolder`).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { entryOf } from '../../../packages/math/src/sequence/counts.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { MachineReading } from './machine.ts'
import { acrossPasses, REPLAY_SPREAD, type Figure, type PathNumbers } from './numbers.ts'
import type { SitePlayOptions } from './options.ts'
import type { PlayResult } from './driver.ts'
import { loadingLine } from './loading.ts'
import type { PathRead } from './path.ts'
import { levelsAcross, pathLevelLines, playLevelLines, playLevels } from './quality.ts'
import type { EngineIdentity } from './tree.ts'
import { compilerWords } from './compiler.ts'

/** What the report says beside the reads: where and how the play ran. */
interface PlaySetup {
  options: SitePlayOptions
  engine: EngineIdentity
  site: { dir: string; commit: string | null }
  machine: MachineReading
  turnHeights: number | null
  startedAt: string
  seconds: number
}

/** The play's paths, each with its passes' reads, the levels they ran at (`levelsAcross`) and, at
 *  one level, the passes compared (`acrossPasses`; `null` where the levels refuse it). */
function pathsOf({ options }: PlaySetup, reads: readonly PathRead[]) {
  return options.paths.map((step) => {
    const passes = reads.filter((read) => read.pass !== null && read.path === step.name)
    const levels = levelsAcross(passes)
    return {
      ...step,
      passes: passes.map(({ pass, seconds, numbers, report, landed, quality, played }) => ({
        pass,
        seconds,
        numbers,
        report,
        landed,
        quality,
        played,
      })),
      levels,
      across: levels.refused ? null : acrossPasses(passes.map((read) => read.numbers)),
    }
  })
}

const fixed = (value: number | null | undefined, digits = 2) =>
  value === null || value === undefined ? '—' : value.toFixed(digits)
const percent = (share: number | null | undefined) =>
  share === null || share === undefined ? '—' : `${(share * 100).toFixed(1)} %`
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`

/** A table's lines: its header, its rule, its rows. */
const table = (head: readonly string[], rows: readonly (readonly string[])[]) => [
  `| ${head.join(' | ')} |`,
  `|${head.map(() => '---').join('|')}|`,
  ...rows.map((row) => `| ${row.join(' | ')} |`),
]

const HEAD = ['pass', 'images read', 'interval p50', 'p95', 'max', 'images/s', 'GPU p50', 'GPU p95']
const TAIL = ['CPU p50', 'CPU p95', 'limited by', 'refreshes', 'wait', 'kinds', 'end read']

/** A pass's read of a path: its seconds, its numbers, whether the window of its end landed. */
type Read = Pick<PathRead, 'seconds' | 'numbers' | 'landed'>

/** Counts as a cell: `name count`, comma separated, a dash for none. */
const counted = (counts: Readonly<Record<string, number>>) =>
  Object.entries(counts)
    .map(([name, count]) => `${name} ${count}`)
    .join(', ') || '—'

/** A pass's row: the images in the seconds read, the interval, the rate, the GPU and the CPU
 *  apart, what limited the frame in each of the path's windows, the frame kinds. */
function passRow(name: string, { seconds, numbers: n, landed }: Read) {
  const images = `${n.images} in ${fixed(seconds, 1)} s`
  return [
    ...[name, images, fixed(n.intervalMs?.p50), fixed(n.intervalMs?.p95)],
    ...[fixed(n.intervalMs?.max), fixed(n.rate, 1), fixed(n.gpuMs?.p50), fixed(n.gpuMs?.p95)],
    ...[fixed(n.cpuMs?.p50), fixed(n.cpuMs?.p95), counted(n.bounds), String(n.refreshes ?? '—')],
    ...[fixed(n.waitMs), counted(n.kinds), landed ? 'yes' : 'NO: its last images are missing'],
  ]
}

/** The passes compared: each figure's median and spread, under the passes' columns. */
function acrossRow(across: ReturnType<typeof acrossPasses>) {
  const cell = (figure: Figure, digits = 2) => {
    const found = across.figures[figure]
    return found ? `${fixed(found.median, digits)} (${percent(found.spread)})` : '—'
  }
  return [
    ...['median (spread)', '', cell('intervalP50'), cell('intervalP95'), cell('intervalMax')],
    ...[cell('rate', 1), cell('gpuP50'), cell('gpuP95'), cell('cpuP50'), cell('cpuP95')],
    ...['', '', '', '', ''],
  ]
}

const newRow = (): string[] => []

/** The fields beyond the figures read by name (the pace's state, whatever it names), a row each,
 *  a column a pass: a number's median over the pass's images or windows (its 95th percentile, its
 *  sum: a count a window holds adds up), a word's counts. */
function beyondLines(passes: readonly { pass: number | null; numbers: PathNumbers }[]) {
  const rows = new Map<string, string[]>()
  passes.forEach(({ numbers }, k) => {
    for (const kind of ['images', 'windows'] as const) {
      const { numbers: values, words } = numbers.beyond[kind]
      for (const [path, { p50, p95, n, sum }] of Object.entries(values))
        entryOf(rows, `${kind} ${path}`, newRow)[k] =
          `${fixed(p50)} (p95 ${fixed(p95)}, sum ${fixed(sum)}, n ${n})`
      for (const [path, counts] of Object.entries(words))
        entryOf(rows, `${kind} ${path}`, newRow)[k] = counted(counts)
    }
  })
  if (!rows.size) return ['No field beyond the figures above.']
  const head = ['field', ...passes.map(({ pass }) => `pass ${pass}`)]
  const body = [...rows].map(([path, cells]) => [path, ...passes.map((_, k) => cells[k] ?? '—')])
  return ['Fields beyond the figures, per pass:', '', ...table(head, body)]
}

/** The machine's line: power, the GPU driver's memory, the GPU's use by others. */
function machineLine({ power, driver, busy }: MachineReading) {
  const memory = driver
    ? `${gb(driver.allocBytes)} allocated, ${gb(driver.inUseBytes)} in use`
    : 'unread'
  const others = busy
    ? `median ${busy.median} %, highest ${busy.max} %${busy.busy ? ': DISTURBED' : ''}`
    : 'unread'
  return `- machine: ${power ?? 'power unread'}; GPU driver ${memory}; others' GPU use ${others}`
}

/** The setup's lines: the page, the engine, the site, Chrome and the display, the machine. */
function setupLines(setup: PlaySetup, result: PlayResult) {
  const { options, engine, site } = setup
  const { width, height, dpr } = options.display
  const changed = engine.dirty.length ? `, ${engine.dirty.length} files changed` : ''
  const compilers = engine.compilers.map((compiler) => `; ${compilerWords(compiler)}`).join('')
  const caches = engine.caches.map((cache) => `\n- scene cache: ${cache}`).join('')
  const loads = options.reload ? 'each in a fresh load' : 'in one load'
  return [
    `- page: ${result.url}, played ${setup.startedAt} in ${setup.seconds.toFixed(0)} s`,
    `- engine: ${engine.kind} ${engine.commit ?? '(no commit read)'} (${engine.subject ?? '—'})` +
      `${changed}, from ${engine.root}${compilers}${caches}`,
    `- site: ${site.dir} at ${site.commit ?? '(no commit read)'}`,
    `- ${result.chrome ?? 'Chrome —'}, ${width} × ${height} CSS px at ratio ${dpr}, ` +
      `words ${options.lang}, cross-origin isolation ${options.isolation ? 'on' : 'off'}`,
    machineLine(setup.machine),
    `- warm-up ${options.warmSeconds} s, ${options.passes} passes ${loads}, the Details window ${options.details ? 'open: the GPU timed on every image' : 'closed: the GPU timed one image in twelve'}`,
    ...(result.stopped ? [`- **STOPPED**: ${result.stopped}`] : []),
  ]
}

/** The pictures' passes: per view and path, the folder of its PNGs and their index, and its
 *  figures (a pass of pictures is no cadence reading: the pictures cost frames). */
function pictureLines(reads: readonly PathRead[]) {
  const rows = reads
    .filter((read) => read.pass === null)
    .map((read) => [
      ...[read.view ?? '—', read.path, String(read.pictures?.count ?? 0)],
      ...[read.pictures?.folder ?? '—', ...passRow('', read).slice(2, 6)],
    ])
  if (!rows.length) return []
  const head = ['view', 'path', 'pictures', 'folder', 'interval p50', 'p95', 'max', 'images/s']
  return ['## Pictures (their passes cost frames: no cadence reading)', '', ...table(head, rows)]
}

/** What a path's passes played with, a line each set of settings among them: each setting's label
 *  and value. */
const playedLines = (passes: readonly Pick<PathRead, 'played'>[]) =>
  [
    ...new Set(
      passes.map(
        ({ played }) => played.map(({ label, value }) => `${label} ${value}`).join(', ') || 'none',
      ),
    ),
  ].map((words) => `- settings played: ${words}`)

/** A path's lines: the settings its passes played with, their table and, at one level, their
 *  comparison; the levels they ran at or their refusal; its flags, its fields beyond. */
function pathLines(path: ReturnType<typeof pathsOf>[number]) {
  const rows = path.passes.map((read) => passRow(`${read.pass}`, read))
  const length = path.seconds === null ? 'read while the view moves' : `${path.seconds} s`
  const lines = [`## ${path.name} (${path.kind}, ${length})`, '', ...playedLines(path.passes), '']
  const { across } = path
  appendAll(lines, table([...HEAD, ...TAIL], across ? [...rows, acrossRow(across)] : rows))
  appendAll(lines, ['', ...pathLevelLines(path.levels)])
  for (const figure of across?.replay ?? [])
    lines.push(
      '',
      `**REPLAY**: ${figure} spreads ${percent(across?.figures[figure]?.spread)} between ` +
        `passes, past ${percent(REPLAY_SPREAD)}: play the path again before reading it.`,
    )
  if (path.passes.length) {
    lines.push('', "The load each pass still played (the panel's why windows, `loading.ts`):", '')
    for (const { pass, numbers } of path.passes) lines.push(loadingLine(pass, numbers.loading))
  }
  lines.push('')
  appendAll(lines, beyondLines(path.passes))
  return lines
}

/**
 * Writes the play's report: `<stem>.json`, every number with the files of the panel's reports and
 * the levels each read ran at (`levels`, set by set, each with its Node bench line), and
 * `<stem>.md`, its tables; returns the Markdown. Schema 2: every read says its levels
 * (`quality`), a path at several levels has no comparison (`across` `null`, `levels.refused`); 1
 * said neither.
 */
export function writeReport(stem: string, setup: PlaySetup, result: PlayResult) {
  const paths = pathsOf(setup, result.reads)
  const levels = playLevels(result.reads)
  const json = {
    schema: 'trillion3d-site-play/2',
    ...setup,
    url: result.url,
    chrome: result.chrome,
    stopped: result.stopped,
    levels,
    paths,
    pictures: result.reads.filter((read) => read.pass === null),
    console: result.console,
  }
  writeFileSync(`${stem}.json`, JSON.stringify(json, null, 1))
  const lines = [`# Site play: ${setup.options.page}`, '']
  appendAll(lines, setupLines(setup, result))
  appendAll(lines, ['', '## Levels', '', ...playLevelLines(levels)])
  for (const path of paths) appendAll(lines, ['', ...pathLines(path)])
  appendAll(lines, ['', ...pictureLines(result.reads)])
  if (result.console.length)
    appendAll(lines, ['', '## Console', '', ...result.console.map((line) => `    ${line}`)])
  const text = `${lines.join('\n')}\n`
  writeFileSync(`${stem}.md`, text)
  return text
}

/** Runs `play` with its folder `files` made for it, and removes the folder again where the play
 *  throws: a play refused before it reads leaves no empty folder beside the reports. */
export async function inPlayFolder<T>(files: string, play: () => Promise<T>) {
  mkdirSync(files, { recursive: true })
  try {
    return await play()
  } catch (error) {
    rmSync(files, { recursive: true, force: true })
    throw error
  }
}
