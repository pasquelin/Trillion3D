#!/usr/bin/env node
// Plays an example page of the site — or an engine chart's page (`--chart`, `chartPage.ts`) — in
// the system's Chrome against the engine of a chosen checkout, and writes its cadence the boss's
// way (bench/runner/readme/site-pages-in-chrome.md):
//   node bench/runner/sitePlay/sitePlay.ts --page <example> | --chart <id>
//        [--paths <control>[:<s>],set:<key>=<value>[:<s>],turn,…]
//        [--engine site|<checkout>|<commit>] [--passes 3] [--warm 10] [--lock <file>] …
// One page load, one tab, the bench's GPU lock and `--lock` held throughout; refused on battery or
// with the GPU driver holding far more than it uses. Writes `.mesure/out/site-play/<stamp>-<page>`
// `.json` and `.md`, beside them a folder of the panel's JSON per path and the pictures asked;
// prints last the Node bench's line of each set of levels the play ran at (`quality.ts`), to paste.
import { existsSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'
import { lockHolder, processAlive, tryLock } from '../../../scripts/native/machine-lock.ts'
import { measureOutput } from '../../core/paths.ts'
import { takeBenchLock } from '../../dawn/runs/lock.ts'
import { playPage } from './driver.ts'
import { machineRefusals, readMachine } from './machine.ts'
import { pageAddress, readSitePlayOptions, type SitePlayOptions } from './options.ts'
import { pageCamera } from './pageFacts.ts'
import { playLevels } from './quality.ts'
import { inPlayFolder, writeReport } from './report.ts'
import { servePages } from './server.ts'
import { gitSays } from '../../dawn/page/engineRoot.ts'
import { pageSource, pageTree, pageWords } from './tree.ts'

/** The site's checkout when `--site` is not given: `TRILLION3D_SITE`, else `Trillion3D-Site`
 *  beside the main checkout of this repository (a worktree's included). */
function defaultSite() {
  if (process.env.TRILLION3D_SITE) return process.env.TRILLION3D_SITE
  const common = git(REPOSITORY_ROOT, 'rev-parse', '--git-common-dir')
  return join(dirname(dirname(realpathSync(resolve(REPOSITORY_ROOT, common)))), 'Trillion3D-Site')
}

/** Holds the lock file at `path` for the play (`machine-lock.ts`: a holder whose process died is
 *  taken over); refused while a live process holds it, or when it holds no holder that mechanism
 *  wrote (a lock of another kind is never taken over). Released on every exit. */
function takeFileLock(path: string, what: string) {
  if (existsSync(path) && !lockHolder(path))
    throw new Error(`SITE_PLAY_LOCK_FOREIGN: ${path} holds no holder this play can read`)
  const holder = { pid: process.pid, since: new Date().toISOString(), what }
  const taken = tryLock(path, holder, processAlive)
  if (!taken) throw new Error(`SITE_PLAY_LOCK: ${path} could not be taken`)
  if ('holder' in taken)
    throw new Error(`SITE_PLAY_LOCK_BUSY: pid ${taken.holder.pid} holds ${path}`)
  const release = () => void taken.release()
  process.once('exit', release)
  return release
}

/** What the play read before it serves its tree: when it started and under what name, the
 *  machine, and the drag of a full turn. */
interface PlayStart {
  name: string
  started: Date
  machine: Awaited<ReturnType<typeof readMachine>>
  turnHeights: number | null
}

/** Serves `tree`, plays the page in Chrome and writes the report named `name`: the panel's JSON
 *  and the pictures in the play's folder, made for it and removed where the play throws
 *  (`inPlayFolder`). */
async function playServed(
  options: SitePlayOptions,
  tree: Awaited<ReturnType<typeof pageTree>>,
  { name, started, machine, turnHeights }: PlayStart,
) {
  const files = join(options.out, name)
  const uploads = join(files, 'pictures')
  const { port, isolation } = options
  await inPlayFolder(files, async () => {
    const server = await servePages(tree.root, { port, isolation, uploads })
    try {
      const words = pageWords(tree, options.lang)
      const where = { origin: server.origin, words, turnHeights, files, uploads }
      const result = await playPage(options, where)
      const setup = {
        options,
        engine: tree.engine,
        site: { dir: options.site, commit: gitSays(options.site, 'rev-parse', 'HEAD') },
        machine,
        turnHeights,
        startedAt: started.toISOString(),
        seconds: (Date.now() - started.getTime()) / 1000,
      }
      console.log(writeReport(files, setup, result))
      console.log(`report: ${files}.md`)
      // Last, the Node bench's line of each set of levels the play ran at, ready to paste.
      for (const { reads, bench } of playLevels(result.reads))
        console.log(`levels of ${reads.join(', ')}:\n${bench ?? '(unread or changed: no line)'}`)
      process.exitCode = result.stopped ? 1 : 0
    } finally {
      await server.close()
    }
  })
}

/** The play: refusals first, then the locks, the page tree, its server, Chrome, the report. */
async function main() {
  const options = readSitePlayOptions(process.argv.slice(2), {
    site: defaultSite,
    out: measureOutput('site-play'),
    isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
  })
  const machine = await readMachine()
  const refused = machineRefusals(machine, options)
  if (refused.length) throw new Error(refused.join('\n'))
  const releases = [takeBenchLock(`site play ${options.page}`)]
  try {
    if (options.lock) releases.push(takeFileLock(options.lock, `site play ${options.page}`))
    const started = new Date()
    const name = `${started.toISOString().replace(/[:.]/g, '-')}-${options.page}`
    const chart = options.chart ? options.page : null
    const tree = await pageTree(options.site, options.engine, name, chart, pageAddress(options))
    // A play ended by a signal leaves no scratch tree behind either.
    process.once('exit', tree.remove)
    try {
      const camera = pageCamera(pageSource(tree, pageAddress(options)))
      const turnHeights = options.turnHeights ?? camera.heights
      if (turnHeights === null && options.paths.some(({ kind }) => kind === 'turn'))
        throw new Error(
          `SITE_PLAY_TURN: the page's camera (${camera.control ?? 'none named'}) turns by no ` +
            'known drag: give --turn <canvas heights of a full turn>',
        )
      await playServed(options, tree, { name, started, machine, turnHeights })
    } finally {
      tree.remove()
    }
  } finally {
    for (const release of releases) release()
  }
}

main().then(
  () => process.exit(),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
