// Texture pages two worlds sit on (`../prepare/joinTextures.ts`) never shrink for one world's
// budget: the tiles the other reads stay, the budget recorded is the one declared. Alone, a world's
// budget draws its pages as ever.
import { MIB } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { setWebgpuMemoryBudgets } from './memory.ts'
import { texturePoolFor } from '../../geometry/residency/memoryBudgets.ts'
import { laneCounts, poolEncoding } from '../../materials/texture/blockFormats.ts'
import { noTails } from '../../materials/texture/noTails.fixture.ts'

/** A session whose pages hold a large pool, `seats` sessions sitting on them; the layers each
 *  resize asked. */
function session(seats: number) {
  const encoding = poolEncoding(undefined)
  const lanes = { ...laneCounts(), lossless: 20_000 }
  const poolFor = (bytes: number, held?: Parameters<typeof texturePoolFor>[5]) =>
    texturePoolFor(
      bytes,
      undefined,
      { color: lanes, data: lanes },
      encoding.texelBytes,
      noTails,
      held,
    )
  const setup = {
    texturePoolBudget: 512 * MIB,
    texturePools: { encoding, poolFor, pool: poolFor(512 * MIB) },
  }
  const resized: unknown[] = []
  const rt = {
    setup,
    gpu: { device: fakeDevice({ limits: {} }).device },
    vis: {
      textures: {
        color: { pools: [] },
        data: { pools: [] },
        residency: { seats },
        resize: (layers: unknown) => (resized.push(layers), 0),
        sources: { liveBytes: 0 },
      },
    },
    run: { lost: false, gate: { resourcesChanged() {} } },
    diag: { engineDiagnostic() {} },
  }
  return { rt, setup, resized }
}

test("one world's smaller budget leaves the pages another world reads as they are", async () => {
  const { rt, setup, resized } = session(2)
  const held = setup.texturePools.pool
  await setWebgpuMemoryBudgets(rt as never, { texturePoolBytes: 64 * MIB })
  assert.deepEqual(resized, [], 'no lane given up')
  assert.equal(setup.texturePools.pool, held, 'the pages as they were')
  assert.equal(setup.texturePoolBudget, 64 * MIB, 'the budget recorded is the one declared')
})

test('a world alone on its pages draws them smaller for its budget, as ever', async () => {
  const { rt, setup, resized } = session(1)
  const held = setup.texturePools.pool
  await setWebgpuMemoryBudgets(rt as never, { texturePoolBytes: 64 * MIB })
  assert.equal(resized.length, 1, 'its lanes drawn again')
  assert.ok(setup.texturePools.pool.allocatedBytes < held.allocatedBytes)
})
