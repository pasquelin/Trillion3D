// The depth pyramid built again over the scene's depth, which the grass's blades are sealed by,
// leaves level 0 and the pyramid as the build over level 0 made them, bit for bit, where nothing
// was drawn into the depth after the image's build (`sceneDepthPage.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

test("the build over the scene's depth is the build over level 0, bit for bit, level 0 written again with its words", async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'sceneDepthPage.ts'),
    'hizSceneDepth',
  )) as typeof import('./sceneDepthPage.ts')
  const pageErrors: string[] = []
  const cases = [
    { width: 1, height: 1, seed: 1, full: false },
    { width: 17, height: 33, seed: 2, full: true },
    { width: 200, height: 120, seed: 3, full: false },
    { width: 1920, height: 1080, seed: 4, full: true },
  ]
  const { adapter, mismatches, errors } = await runOnDawn(page.testSceneDepth, cases, pageErrors)
  console.log(JSON.stringify({ adapter, mismatches }))
  assert.deepEqual([...errors, ...pageErrors], [])
  assert.deepEqual(mismatches, [])
})
