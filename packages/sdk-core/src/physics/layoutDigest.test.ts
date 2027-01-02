import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PHYSICS_LAYOUT_DIGEST } from './layoutDigest.ts'

test('the layouts digest is the one the committed physics module was built with', () => {
  const header = readFileSync(
    join(import.meta.dirname, '../../../physics-jolt-wasm/drivers/jolt/world/layout.h'),
    'utf8',
  )
  const built = /LAYOUT_DIGEST = (\d+)u;/.exec(header)
  assert.ok(built, 'layout.h names its digest')
  assert.equal(PHYSICS_LAYOUT_DIGEST, Number(built[1]))
})
