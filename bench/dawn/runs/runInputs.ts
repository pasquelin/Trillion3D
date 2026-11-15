// What the plays of a run read beyond their engine, fixed once by the run (#1598): the scenario,
// written once beside the run's report — every play reads that file, never the checkout's again,
// where a session may write it between two rounds —, and the page each side plays: a bench scene
// given by its name found in that side's own tree (a commit's export, which no one writes while the
// run plays), any other page where it is. A page's bytes are read once and checked again around
// every play: an edit while the run plays ends it by name (`BENCH_INPUT_MOVED`). The report says
// where each came from.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { sep } from 'node:path'
import { pageFile } from '../page/page.ts'
import type { EngineRoot } from '../page/engineRoot.ts'
import type { Scenario } from './scenario.ts'

/** The first 16 hex digits of the sha-256 of the file at `path`. */
const digestOf = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16)

/** `scenario`, read from `source` (a built-in's name or a file), written once at
 *  `<stem>-scenario.json`: the file every play of the run reads. The report's line says both. */
export function frozenScenario(scenario: Scenario, source: string, stem: string) {
  const file = `${stem}-scenario.json`
  writeFileSync(file, JSON.stringify(scenario, null, 1))
  return { file, line: `scenario ${scenario.name}: from ${source}, read once, played from ${file}` }
}

/** The page `name` as `side` plays it (`pageFile`): its file, its bytes' digest read now, where it
 *  comes from — the side's commit, said dirty where its checkout is, or none of its tree — and
 *  `check`, which refuses it changed since by name. */
export function sidePage(name: string, side: EngineRoot) {
  const file = pageFile(name, side.root)
  const digest = digestOf(file)
  const from = file.startsWith(side.root + sep)
    ? `${side.commit.slice(0, 10)}${side.dirty.length ? ', its checkout dirty' : ''}`
    : 'outside the engine’s tree'
  return {
    file,
    line: `page ${file} (${from}), sha-256 ${digest}`,
    check() {
      const now = digestOf(file)
      if (now !== digest)
        throw new Error(
          `BENCH_INPUT_MOVED: the page ${file} changed while the run played (${digest}, now ${now}): its plays would measure the edit`,
        )
    },
  }
}

/** `args` with the scenario every play reads (`--scenario`, `--scenario=…`) the frozen `file`. */
export function withScenario(args: readonly string[], file: string) {
  const kept: string[] = []
  for (let k = 0; k < args.length; k++)
    if (args[k] === '--scenario') k++
    else if (!args[k].startsWith('--scenario=')) kept.push(args[k])
  return [...kept, '--scenario', file]
}
