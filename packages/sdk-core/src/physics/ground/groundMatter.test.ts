// What a wheel's ground keeps of its tyre, read into its words (`readGroundMatter`): its material's
// preset, the body's own shares over it, nothing named a hard ground.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { box } from '../../world/geometry/basic.ts'
import { Material } from '../../world/material/material.ts'
import { Mesh } from '../../world/object/mesh.ts'
import { GROUND, GROUND_WORDS } from '../groundWords.ts'
import { groundMesh, readGroundMatter } from './groundMatter.ts'

test("a wheel's ground keeps its material's shares, the body's own over them, none a hard ground's", () => {
  const sand = new Mesh(box(1, 1, 1), new Material('meshStandard', { physics: 'sand' }))
  sand.physics = { type: 'static' }
  const host = { meshOf: (id: number) => (id === 0 ? sand : null) }
  const words = new Float64Array(2 * GROUND_WORDS)
  const read = (body: number) => {
    words[GROUND_WORDS + GROUND.body] = body
    words[GROUND_WORDS + GROUND.rank] = -1
    readGroundMatter(groundMesh(host, body), words, GROUND_WORDS)
    return [words[GROUND_WORDS + GROUND.rubber], words[GROUND_WORDS + GROUND.print]]
  }
  assert.deepEqual(read(0), [0.05, 0.5], "sand's preset")
  sand.physics!.rubber = 0.4
  assert.deepEqual(read(0), [0.4, 0.5], "the body's own rubber over it")
  assert.deepEqual(read(NO_INDEX), [1, 0], 'none: a hard ground')
  assert.deepEqual([...words.subarray(0, GROUND_WORDS)], [0, 0, 0, 0], 'only its own words written')
})
