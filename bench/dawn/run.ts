// The GPU bench: a scene page drawn by the engine in Node on this machine's GPU (Dawn), no browser,
// through a scenario played the same on every run, `--repeat` times in fresh processes.
//   node bench/dawn/run.ts <page> [--scenario orbit|drive|chase|still|world|<file.json>] [--repeat 3]
//     [--switch trillion3dXOld=1]… [--scale 0.5|page] [--profile desktop|mobile]
//     [--display 4112x2294@2] [--features-off subgroups,shader-f16] [--cpu-profile] [--warm 120]
//     [--engine <checkout | commit>] [--dirty] [--recalibrate] [--dissect <pass label> [--dissect-segment <name>] [--dissect-cut <cut>]]
//     [--ab <checkout or commit A> <checkout or commit B> [--rounds 6] [--least 0.05] | --ab-images]
//     [--ab <setting>[=<A>,<B>] [--ab-rounds 2]]
//     [--truth [--truth-dir <dir>] | --truth-from <dir>]
//     [--ghost [--truth-dir <dir>] | --ghost-from <dir> [--ghost-tighten] | --ghost-aa]
//     [--ghost-windows 120,900] [--ghost-every 90]          (BENCH_QUALITY=<preset> set)
//     [--view <mode> [--view-clock fixed|real] [--view-log <images>]] [--step-ms 25]
//     [--instrument van-pose[:<x>,<y>] | glass-pixel:<x>,<y> | taa-pixel:<x>,<y> | bounce-pixel:<x>,<y>
//      --instrument-at '<segment>[,<segment>]…']
// `--truth` plays the scenario once in the engine's reference mode at the truth's preset and maxima
// (`truth/settings.ts`) and writes each captured camera's truth image and record under
// `--truth-dir` (`.mesure/truth/<page>-<scenario>/<commit>` by default); `--truth-from` holds the
// run's captures — or each side's of an A/B — to the truths of a folder: per camera, each play's
// mean LDR-FLIP, their median and spread. `--ghost` draws a path's references at the play's own
// quality, 64 samples, the world standing at each frame its plan captures (`runs/shots.ts`), under
// `.mesure/ghost/<page>-<scenario>/<display>/<commit>`; `--ghost-from` holds the live plays to them
// (`report/ghostRun.ts`): per frame, per window, per still view, against the path's thresholds;
// `--ghost-aa` holds two live plays to each other.
// <page>: a bench scene's name (`an-open-world-of-every-cost`), a path, a site's page's name
// (`a-coastal-city`) with TRILLION3D_SITE=<site's tree> set, or a validation page's prefix (`v06`)
// with TRILLION3D_VALIDATION_DIR set; a scenario file may name its page. A page of a site's tree
// (`<site>/site/examples/`) reads the site's runtime modules — its kit, its game — on the measured
// engine (`page/sitePage.ts`). `--scenario chase` plays a game's Play, skips its film and drives its
// car (`runs/chaseScenario.ts`); `--cpu-profile` adds each engine area's CPU per image. One bench at a time on the
// machine (`runs/lock.ts`). The report, JSON and Markdown, lands in `.mesure/out/bench-gpu/`.
// `BENCH_LATE_PROGRAMS=400` hands the engine each program compiled aside 400 ms late, the frames
// playing on meanwhile (`machine/deviceAnswers.ts`): what a slow compiler shows. The loading waits
// for those it asked (`capture/programWait.ts`); those a segment asks come late in its frames.
// `--ab <setting>` flips one setting of the world inside one play, A B B A (`runs/abPlay.ts`).
// `--engine` (and each side of `--ab`): an existing directory is a checkout, read as it is on disk;
// anything else a commit of this repository, its engine and the bench's kit exported out of git
// under `.mesure/engine/` for the run alone, which no one writes while it plays, removed when the
// run ends (`page/engineRoot.ts` `benchEngine`); the report names that commit.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measureOutput } from '../core/paths.ts'
import { playChild } from './runs/playChild.ts'
import { withEngine } from './runs/childArgs.ts'
import { takeBenchLock } from './runs/lock.ts'
import { abTest } from './report/ab.ts'
import { abImages } from './report/abSides.ts'
import { frozenScenario, sidePage, withScenario } from './runs/runInputs.ts'
import { instrumentLines } from './page/instrumentReads.ts'
import { abPlay, abSwitchRun } from './runs/abPlay.ts'
import { dissect } from './passes/dissect.ts'
import { buildInsights } from './report/insights.ts'
import { mergePlays } from './report/merge.ts'
import { engineSources, findPassSources } from './passes/passSource.ts'
import { benchOptions, stamp } from './runs/options.ts'
import { playScenario } from './runs/play.ts'
import { repeatPlays } from './runs/repeatPlays.ts'
import { slowSegments } from './report/slowPlays.ts'
import { reportText } from './report/reportText.ts'
import { loadTruths } from './truth/record.ts'
import { withTruth } from './truth/judge.ts'
import {
  ghostBlock,
  ghostFails,
  judgedSegments,
  refuseNothingJudged,
  thresholdsFile,
} from './report/ghostRun.ts'
import { judgeThreads } from './ghost/judgePool.ts'
import { REFRESH_MS } from './capture/frames.ts'
import { anchorFile, holdRunToAnchor, rewriteAnchor, seenOf } from './report/ghostAnchor.ts'
import { refuseNewRefusals } from './ghost/census.ts'

const options = benchOptions()
const label = `${options.name} ${options.scenario.name}${options.search}`

// A truth or the references this run is judged against are read and checked before any play.
const judgedFrom = options.truthFrom ?? options.ghostFrom
const truths = !options.childReport && judgedFrom ? loadTruths(judgedFrom, options) : null

const releaseLock = takeBenchLock(label)

if (options.childReport) {
  // One play of a repeated run, in a process of its own: a fresh page, the same situation. Its
  // images are named after its report. Whatever happens, the play ends: a hung GPU or page never
  // holds the machine. The run waits as long for each of its plays (`runChild`), so `--timeout`
  // bounds a play, never the whole run.
  setTimeout(() => {
    console.error(`BENCH_TIMEOUT: ${label} past ${options.timeoutS} s`)
    process.exit(3)
  }, options.timeoutS * 1000).unref()
  const play = options.abSwitch
    ? await abPlay(options)
    : await playScenario(options, options.childReport.replace(/\.json$/, ''))
  writeFileSync(options.childReport, JSON.stringify(play))
  process.exit(0)
}

if (options.abSwitch) {
  const { stem, text, errors } = await abSwitchRun(options)
  console.log(text)
  console.log(`report: ${stem}.md`)
  process.exit(errors.length ? 1 : 0)
}

if (options.dissect) {
  const { stem, text, errors } = await dissect(options, options.dissect, options.dissectSegment)
  console.log(text)
  console.log(`report: ${stem}.md`)
  process.exit(errors.length ? 1 : 0)
}

if (options.ab && options.abImages) {
  const { dir, text, errors } = await abImages(options, options.ab)
  console.log(text)
  console.log(`images: ${dir}`)
  process.exit(errors.length ? 1 : 0)
}

if (options.ab) {
  const { ab, rounds, least } = options
  const { stem, text, errors } = await abTest(options, ab, rounds, least, truths)
  console.log(text)
  console.log(`report: ${stem}.md`)
  process.exit(errors.length ? 1 : 0)
}

const out = measureOutput('bench-gpu')
mkdirSync(out, { recursive: true })
const variant = options.profileName === 'desktop' ? '' : `-${options.profileName}`
const stem = join(out, `${stamp()}-${options.name}-${options.scenario.name}${variant}`)
// The path's anchor (`report/ghostAnchor.ts`): written again from the references when asked, and
// nothing played nor checked — it reads their images alone —; else every ghost run's images are
// held to it before any is judged.
const anchorRun = options.ghost
  ? {
      file: anchorFile(options.name, options.scenario.name),
      page: options.name,
      path: options.scenario.name,
      commit: [...(truths?.values() ?? [])][0]?.commit ?? options.engine.commit,
      live: options.ghost === 'aa',
      setsThresholds:
        options.ghost === 'judged' &&
        !existsSync(thresholdsFile(options.name, options.scenario.name)),
    }
  : null
if (anchorRun && options.ghostAnchorWrite) {
  for (const line of rewriteAnchor(anchorRun, seenOf(truths!.values()), `${stem}-anchor`))
    console.error(`[bench] ${line}`)
  process.exit(0)
}
// Every play reads the engine the run resolved — a commit is exported once, by the run —, the
// scenario the run wrote once, and its page, checked unchanged around every play (`runInputs.ts`).
const scenario = frozenScenario(options.scenario, options.scenarioArg, stem)
const page = sidePage(options.pageArg, options.engine)
// And what the instrument reads of the engine from the bench's own tree (`instrumentReads.ts`).
// The settings written over the page's own and the views taken, first: no picture read at others.
const inputs = [
  ...(options.world
    ? [`world override after the page's script: ${JSON.stringify(options.world)}`]
    : []),
  ...(options.view
    ? [
        `drawn in the view ${options.view} from the first frame, on the ${options.viewClock === 'real' ? "page's clock" : 'fixed step'}`,
      ]
    : []),
  ...(options.stride > 1
    ? [
        `step: ${(REFRESH_MS * options.stride).toFixed(2)} ms a frame, every ${options.stride}th frame of the scenario's ${REFRESH_MS.toFixed(2)} ms ones, captured at the instants that fall on them and named by their instant`,
      ]
    : []),
  page.line,
  scenario.line,
  // A run held to references is refused where its mask's modules are not those of the commit that
  // drew their depths.
  ...instrumentLines(
    options.engine,
    options.ghost === 'judged' ? ([...(truths?.values() ?? [])][0]?.commit ?? null) : null,
  ),
]
for (const line of inputs) console.error(`[bench] ${line}`)
if (anchorRun)
  console.error(
    `[bench] anchor: ${existsSync(anchorRun.file) ? anchorRun.file : `none for this path (${anchorRun.file}): its images will be held to nothing`}`,
  )
const args = withScenario(
  withEngine(
    process.argv.slice(2).filter((arg) => arg !== '--cpu-profile'),
    options.engine.root,
  ),
  scenario.file,
)
/** Plays play `k` with `argv` in a process of its own (`runs/playChild.ts`, its file removed once
 *  read: a play that failed leaves no half run behind; its frame log kept beside the report); its
 *  numbers. */
const playOne = async (k: number, argv: string[]) => {
  page.check()
  const played = await playChild(
    argv,
    {},
    `${stem}-play${k + 1}.json`,
    `BENCH_PLAY: play ${k + 1} of ${label}`,
    options.timeoutS,
    true,
  )
  page.check()
  return played
}
const { plays, replayed } = await repeatPlays(
  args,
  { repeat: options.repeat, profiled: options.cpuProfile },
  playOne,
)
// The plays that ran a segment slow and were played again, and what is still slow in the last.
const mergedPlays = mergePlays(plays, { replayed, slow: slowSegments(plays) })
const merged = truths && options.truthFrom ? withTruth(mergedPlays, truths) : mergedPlays
// The images a ghost run judges by, held to its path's anchor before any is judged: the references
// it read, or its first play's captures — the references it drew, an A/A's live images
// (`BENCH_GHOST_ANCHOR`).
const firstPlay = () =>
  judgedSegments(merged).flatMap(({ captures }) =>
    seenOf((captures[0] ?? []).map(({ path, ...capture }) => ({ ...capture, image: path }))),
  )
const anchorLine = anchorRun
  ? holdRunToAnchor(anchorRun, truths ? seenOf(truths.values()) : firstPlay(), `${stem}-anchor`)
  : null
if (anchorLine) console.error(`[bench] ${anchorLine}`)
// A ghost run's plays held to their references, or to each other; its kept frames beside the report.
// The plays are over and the judging runs on the CPU's threads (`judgeThreads`), said on a line a
// script can wait for. The bench lock is held until it ends: the judge takes every core but one,
// and a measure that waits for the lock would run on a loaded CPU, its numbers void (#1598).
const judging = options.ghost === 'judged' || options.ghost === 'aa'
if (judging) {
  const captures = judgedSegments(merged).reduce(
    (sum, { captures }) => sum + (captures[0]?.length ?? 0),
    0,
  )
  console.error(
    `[bench] plays over: ${captures} captures judged on ${judgeThreads()} threads, the bench lock held until the judge ends`,
  )
}
const ghost = judging
  ? await ghostBlock(
      merged,
      {
        mode: options.ghost as 'judged' | 'aa',
        page: options.name,
        path: options.scenario.name,
        folder: `${stem}-ghost`,
        thresholds: thresholdsFile(options.name, options.scenario.name),
        tighten: options.ghostTighten,
      },
      truths,
    )
  : null
releaseLock()
// Every pass's label read back to the engine's code: its file, line, function and shaders.
const names = [...new Set(merged.segments.flatMap((s) => s.benchPasses.map((p) => p.name)))]
const insights = buildInsights(merged, findPassSources(engineSources(options.engine.root), names))
// One JSON and one Markdown a run: the plays' own files were its intermediates.
writeFileSync(
  `${stem}.json`,
  JSON.stringify({ ...merged, ghost, anchor: anchorLine, insights, inputs }, null, 1),
)
const text = [
  reportText({ ...merged, ghost, anchor: anchorLine }, insights),
  '## What the plays read',
  '',
  ...inputs.map((line) => `- ${line}`),
  '',
].join('\n')
writeFileSync(`${stem}.md`, text)
console.log(text)
console.log(`report: ${stem}.md`)
if (options.truth) console.log(`references: ${options.truthDir}`)
// A play drawn in a view whose world could not draw something ends by name, its report written:
// no view of a scene that is not the page's is read.
if (options.view)
  refuseNewRefusals(`the view ${options.view}`, null, [
    ...new Set(merged.segments.flatMap(({ refusals }) => refusals ?? [])),
  ])
refuseNothingJudged(ghost)
process.exit(merged.errors.length || ghostFails(ghost) ? 1 : 0)
