#!/usr/bin/env node
// The engine's reference images, regenerated on demand by one command:
//   node bench/runner/references/reference.ts [--scene sponza,facade-7] [--after <dist|ref>] [--references <dir>]
// `reference.json` goes to `bench/runner/references/data/` (git), the images to `.mesure/references/` (off git);
// `--references <dir>` writes both there.
// Each scene's bench poses (`trajectory/poses.ts`), at the reference case (`REFERENCE_ARGS`, any bench flag after
// them wins), drawn by the engine's reference mode and written with the commit that drew them.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { sha256 } from '../../../packages/sdk-node/src/compiler/provenance.mts'
import { startServer, type Capture } from '../../../tests/kit/server/staticServer.ts'
import { onFreshPage } from '../harness/chrome.ts'
import { benchLights } from '../lighting/lamps.ts'
import { PATH_VERSION, VIEWS, poseAt } from '../trajectory/poses.ts'
import { assetsManifest } from '../assets/scene.ts'
import { equipSides, readOptions, resolveMounts } from '../harness/options.ts'
import { parseArgs } from '../harness/flags.ts'
import { resolveSides, sdkEntryUrl } from '../harness/dists.ts'
import type * as ReferencePage from './referencePage.ts'
import {
  REFERENCE_ARGS,
  REFERENCE_SCENES,
  REFERENCES_DIR,
  REFERENCE_IMAGES_DIR,
  imageSettings,
  type ReferenceRecord,
} from './referenceStore.ts'
import { measurePayload, withGpuIncidents } from '../series/seriesPage.ts'
import { readStreet } from '../street/street.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'

/** One scene: its poses drawn in reference mode, the record written under `<dir>/<scene>/`, the
 *  images under `<images>/<scene>/`. */
async function referenceScene(argv: string[], scene: string, dir: string, images: string) {
  const { flags, settings, views } = readOptions(
    [...REFERENCE_ARGS, ...argv, '--scene', scene],
    REPOSITORY_ROOT,
  )
  const { sides, after } = equipSides(flags, settings)
  flags.refuseUnread()
  const [side] = sides
  Object.assign(side, resolveSides({ after, root: REPOSITORY_ROOT })[0])
  const manifest = assetsManifest(scene, !side.cache)
  side.manifestUrl = side.cache ? `/cache/${side.name}/native/full/manifest.json` : manifest
  const captures = new Map<string, Capture>()
  const mounts = resolveMounts(REPOSITORY_ROOT, sides, null)
  const { server, port } = await startServer({ port: settings.port, mounts, captures })
  const view = {
    url: `http://127.0.0.1:${port}/`,
    width: settings.width,
    height: settings.height,
    dpr: settings.dpr,
  }
  const onPage = <T>(run: (page: Page) => Promise<T>) =>
    onFreshPage({ headless: !settings.visible, args: side.engine.flags }, view, run)
  try {
    const urls = { sdkUrl: sdkEntryUrl(side), manifestUrl: side.manifestUrl }
    const { bounds, browser } = await onPage(async (page) => ({
      bounds: await readStreet(page, urls),
      browser: page.context().browser()!.version(),
    }))
    // The engine commit that drew them: the last one to change `packages/` in the tree drawn from,
    // the working tree or the commit `--after` named (`git <sha>` in `harness/dists.ts`).
    const tree = /^git ([0-9a-f]+)/.exec(side.from)?.[1] ?? 'HEAD'
    const commit = git(REPOSITORY_ROOT, 'log', '-1', '--format=%H', tree, '--', 'packages')
    const record: ReferenceRecord = {
      scene,
      commit,
      // The records themselves are left out: a scene drawn before this one in the same run has just
      // rewritten its own `reference.json`, which changes no image.
      dirty:
        side.from === 'folder' &&
        git(
          REPOSITORY_ROOT,
          'status',
          '--porcelain',
          '--untracked-files=no',
          '--',
          '.',
          ':(exclude)bench/references',
        ) !== '',
      // The Chrome that read the street, the first of the scene's launches.
      browser,
      from: side.from,
      command: `node bench/runner/references/reference.ts ${[...argv, '--scene', scene].join(' ')}`,
      generatedAt: new Date().toISOString(),
      pathVersion: PATH_VERSION,
      engine: settings.engine,
      settings: imageSettings(settings),
      supersampling: 0,
      approximations: [],
      views: {},
    }
    mkdirSync(join(dir, scene), { recursive: true })
    mkdirSync(join(images, scene), { recursive: true })
    const lights = benchLights(bounds, settings)
    for (const view of views) {
      const pose = poseAt(bounds, VIEWS[view].index)
      const file = `${view}.png`
      const payload = measurePayload(side, 0, pose, null, file, settings, lights, manifest)
      const result = await onPage((page) =>
        withGpuIncidents(page, () =>
          page.evaluate(async (o) => {
            const module = (await import(
              `${o.modulesUrl}references/referencePage.ts`
            )) as typeof ReferencePage
            return module.referenceView(o)
          }, payload),
        ),
      )
      const capture = captures.get(file)
      if ('error' in result || !capture)
        throw new Error(`${scene} ${view}: ${'error' in result ? result.error : 'no capture'}`)
      const png = encodePng(capture.w, capture.h, capture.body, true)
      writeFileSync(join(images, scene, file), png)
      record.supersampling = result.supersampling
      record.approximations = result.approximations
      record.views[view] = {
        pose,
        file,
        sha256: sha256(capture.body),
        width: capture.w,
        height: capture.h,
        settleFrames: result.settleFrames,
      }
      process.stdout.write(
        `${scene} ${view}: ${capture.w}×${capture.h}, held in ${result.settleFrames} frames\n`,
      )
    }
    writeFileSync(join(dir, scene, 'reference.json'), JSON.stringify(record, null, 2) + '\n')
  } finally {
    await new Promise((done) => server.close(done))
  }
}

async function main() {
  const argv = process.argv.slice(2)
  const own = parseArgs(argv)
  const scenes = (own.get('scene') ?? REFERENCE_SCENES.join(',')).split(',').filter(Boolean)
  const asked = own.get('runner/references/data')
  const dir = resolve(asked ?? REFERENCES_DIR),
    images = resolve(asked ?? REFERENCE_IMAGES_DIR)
  // The bench reads every other flag; these two are this command's own.
  const rest = argv.filter(
    (arg, i) =>
      !/^--(scene|references)(=|$)/.test(arg) && !/^--(scene|references)$/.test(argv[i - 1] ?? ''),
  )
  for (const scene of scenes) await referenceScene(rest, scene, dir, images)
}

await main().catch((error) => {
  process.stderr.write(String((error && error.stack) || error) + '\n')
  process.exitCode = 1
})
