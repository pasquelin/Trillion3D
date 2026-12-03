import test from 'node:test'
import assert from 'node:assert/strict'
import * as sdk from 'trillion3d'
import { REPOSITORY_ROOT, readJson } from '../../scripts/git/repository-files.ts'

test('Built public ESM exports work without DOM initialization', () => {
  assert.equal(sdk.SDK_VERSION, readJson(`${REPOSITORY_ROOT}/package.json`).version)
  sdk.assertFormat(sdk.FORMAT_VERSION)
  assert.equal(typeof sdk.prepare, 'function')
  assert.equal('createWorld' in sdk, false)
})

test('former consumer subpaths are not exported', async () => {
  for (const subpath of ['core', 'browser', 'node'])
    await assert.rejects(import(`trillion3d/${subpath}`), {
      code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    })
})
