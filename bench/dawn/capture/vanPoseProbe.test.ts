// The engine's modules the probe loads by path in the page (#1598): the type beside each path is
// checked, the path itself is a string no check reads, so a file moved left the probe dead.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

test('each module the pose probe loads by its path stands there', () => {
  const source = readFileSync(new URL('./vanPoseProbe.ts', import.meta.url), 'utf8')
  const paths = [...source.matchAll(/at<typeof \w+>\(\s*['`]([^'`]+)['`]/g)].map(([, path]) =>
    path!.replace('${sdk}', 'sdk-browser/src/'),
  )
  assert.ok(paths.length > 10, `${paths.length} paths read`)
  const packages = new URL('../../../packages/', import.meta.url)
  assert.deepEqual(
    paths.filter((path) => !existsSync(new URL(path, packages))),
    [],
  )
})
