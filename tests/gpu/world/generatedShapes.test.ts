// The source a generated model is compiled from holds only what this call wrote: the area is kept
// between runs, and the compiler takes every file of it, so a file an older writer left (`crowd.gltf`
// beside the `shape.gltf` written now) would add its geometry to the model. The writer stops the
// call before the compile: what is checked is the source it was handed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generatedModel } from './generatedShapes.ts'

test('a generated model is written into an emptied source, no older file left beside it', () => {
  const root = mkdtempSync(join(tmpdir(), 'generated-model-'))
  const kept = process.env.TRILLION3D_MEASURE_OUT
  process.env.TRILLION3D_MEASURE_OUT = root
  try {
    const stale = join(root, 'gpu-proofs', 'append-models-crowd', 'source')
    mkdirSync(stale, { recursive: true })
    writeFileSync(join(stale, 'crowd.gltf'), '{}')
    let seen: string[] | undefined
    assert.throws(
      () =>
        generatedModel('append-models-crowd', (source) => {
          mkdirSync(source, { recursive: true })
          writeFileSync(join(source, 'shape.gltf'), '{}')
          seen = readdirSync(source).sort()
          throw new Error('written')
        }),
      /written/,
    )
    assert.deepEqual(seen, ['shape.gltf'])
  } finally {
    if (kept === undefined) delete process.env.TRILLION3D_MEASURE_OUT
    else process.env.TRILLION3D_MEASURE_OUT = kept
    rmSync(root, { recursive: true, force: true })
  }
})
