#!/usr/bin/env node
// The measured screen error of what the engine draws, against the source (#959).
//
//   node bench/runner/screenError/screenError.ts --scene sponza --poses bench|orbit|terrain \
//     [--pixel-errors 0,1] [--out .mesure/out/959]
//
// Each threshold opens one world in a fresh Chrome at 1728×1117, DPR 2, holds every
// pose until its cut is held and reads what it drew (`screenError/screenErrorPage.ts`); Node then measures
// it against the cache's source glTF (`screenError/screenErrorMeasure.ts`). The bound is the audit's:
// max ≤ pixelError + 0.1 px, forward and reverse. The scene is a compiled cache under the assets
// folder (`TRILLION3D_ASSETS`, `.mesure/assets` by default); one row per view is printed and the
// whole run written to `<out>/<scene>.json`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromeName, onFreshPage } from '../harness/chrome.ts'
import { readBounds } from '../harness/page.ts'
import { ENGINES } from '../harness/sideOptions.ts'
import { parseArgs } from '../harness/flags.ts'
import { resolveMounts } from '../harness/options.ts'
import { resolveSides, sdkEntryUrl } from '../harness/dists.ts'
import { sceneDerived } from '../assets/scene.ts'
import {
  auditPoses,
  benchPoses,
  POSE_SETS,
  type NamedPose,
  type PoseSet,
} from './screenErrorPoses.ts'
import { cacheSurfaces } from './screenErrorSurface.ts'
import { measureView } from './screenErrorMeasure.ts'
import { screenErrorPass } from './screenErrorVerdict.ts'
import type { HoldOptions } from './screenErrorPage.ts'
import { startServer, type Capture } from '../../../tests/kit/server/staticServer.ts'
import { buildTriangleTree } from './triangleTree.ts'
import { REPOSITORY_ROOT, readJson } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'

const [WIDTH, HEIGHT, DPR] = [1728, 1117, 2]
const PAGE = '/runner/screenError/screenErrorPage.ts'

const flags = parseArgs(process.argv.slice(2))
const scene = flags.get('scene'),
  set = flags.get('poses') as PoseSet | undefined
if (!scene || !set || !POSE_SETS.includes(set))
  throw new Error('usage: screenError.ts --scene <name> --poses bench|orbit|terrain')
const thresholds = (flags.get('pixel-errors') ?? '0,1').split(',').map(Number)
const out = resolve(flags.get('out') ?? join(REPOSITORY_ROOT, '.mesure/out/959'))
mkdirSync(out, { recursive: true })

const sides = resolveSides({ root: REPOSITORY_ROOT })
const sdkUrl = sdkEntryUrl(sides[0])
const full = join(sceneDerived(scene), 'native/full')
const manifestUrl = `/benchmark-assets/${scene}-derived/native/full/manifest.json`
const { triangles: source, twoSided, drawn: clusterTriangles } = await cacheSurfaces(full),
  sourceTree = buildTriangleTree(source)
const captures = new Map<string, Capture>()
const { server, port } = await startServer({
  captures,
  mounts: resolveMounts(REPOSITORY_ROOT, sides),
})

/** The Chrome that drew the poses: Chrome for Testing, every launch here being headless. */
let drawnOn = ''

/** Runs `work` on a fresh page of a fresh Chrome (`onFreshPage`), with the page's errors. */
async function onPage<T>(work: (page: import('playwright').Page) => Promise<T>) {
  const errors: string[] = []
  const view = { url: `http://127.0.0.1:${port}/`, width: WIDTH, height: HEIGHT, dpr: DPR }
  const result = await onFreshPage(
    { headless: true, args: ENGINES.webgpu.flags },
    view,
    work,
    (page, browser) => {
      drawnOn = chromeName(browser)
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`))
      page.on(
        'console',
        (m) => m.type() === 'error' && errors.push(`console ${m.text().slice(0, 300)}`),
      )
      page.on('response', (r) => r.status() >= 400 && errors.push(`http ${r.status()} ${r.url()}`))
    },
  )
  return { result, errors }
}

const rows = []
try {
  const poses: NamedPose[] =
    set === 'bench'
      ? benchPoses(
          (await onPage((page) => page.evaluate(readBounds, { sdkUrl, manifestUrl }))).result,
        )
      : auditPoses(set, source, sourceTree)
  for (const pixelError of thresholds) {
    const tag = `${scene}-e${pixelError}`
    const options: HoldOptions = {
      sdkUrl,
      manifestUrl,
      pixelError,
      width: WIDTH,
      height: HEIGHT,
      dpr: DPR,
      poses,
      tag,
    }
    const { result, errors } = await onPage((page) =>
      page.evaluate(async ({ url, o }) => (await import(url)).holdAndCapture(o), {
        url: PAGE,
        o: options,
      }),
    )
    for (const [i, { view, held, canvas }] of result.entries()) {
      const ids = captures.get(`${tag}-${view}.ids`)
      if (!ids) throw new Error(`screen error: no capture of ${tag}-${view}`)
      const drawn = clusterTriangles(ids.body.toString('utf8').split('\n').filter(Boolean))
      const measured = measureView({
        source,
        twoSided,
        sourceTree,
        drawn: drawn.triangles,
        drawnTwoSided: drawn.twoSided,
        pose: poses[i].pose,
        width: canvas[0],
        height: canvas[1],
      })
      const row = {
        scene,
        pixelError,
        view,
        held,
        canvas,
        ...measured,
        // A cut never held is a cut still moving: its error proves nothing.
        pass: screenErrorPass(measured, held, errors, pixelError),
        errors,
      }
      rows.push(row)
      console.log(
        [
          scene,
          `e${pixelError}`,
          view,
          `held@${held}`,
          `${measured.triangles} tri`,
          `fwd ${measured.forward.max.toFixed(3)}/${measured.forward.p99.toFixed(3)}`,
          `rev ${measured.reverse.max.toFixed(3)}/${measured.reverse.p99.toFixed(3)}`,
          row.pass ? 'ok' : 'KO',
          `errors ${row.errors.length}`,
        ].join('  '),
      )
    }
    captures.clear()
  }
} finally {
  await new Promise((done) => server.close(done))
}
const commit = git(REPOSITORY_ROOT, 'rev-parse', 'HEAD')
const cache = readJson(join(full, 'manifest.json')).key
const report = {
  scene,
  poses: set,
  width: WIDTH,
  height: HEIGHT,
  dpr: DPR,
  commit,
  cache,
  browser: drawnOn,
  rows,
}
writeFileSync(join(out, `${scene}.json`), JSON.stringify(report, null, 1))
if (rows.length === 0 || rows.some((row) => !row.pass)) process.exitCode = 1
