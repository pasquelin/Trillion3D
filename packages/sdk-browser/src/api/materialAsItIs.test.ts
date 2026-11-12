// A material value written as the material holds it — a colour through a new array of the same
// numbers, a mode, a cutoff, a tiling — writes nothing: no surface journaled, no engine asked, so a
// page that writes its materials at every tick leaves a still view at rest. Written changed, the
// surfaces it moved are journaled once and the engine reads them again once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { scene } from './materialApi.fixture.ts'
import type { SceneMaterial, SceneMaterialPatch } from './materialValues.ts'

type Field = keyof SceneMaterial & keyof SceneMaterialPatch

/** Each value a page writes: the material, the field read back and written as it is, a patch that
 *  changes it, and how many times each of its surfaces is journaled then. Rank 0 is opaque, worn
 *  in two variants that share its map — a tiling moves the map, which journals itself, and the
 *  first variant written —; rank 1 is masked. */
const ROWS: readonly (readonly [string, Field, SceneMaterialPatch, readonly number[]])[] = [
  ['0', 'baseColor', { baseColor: [0.25, 0.5, 0.75] }, [1, 1]],
  ['0', 'opacity', { opacity: 0.5 }, [1, 1]],
  ['0', 'metalness', { metalness: 0.75 }, [1, 1]],
  ['0', 'roughness', { roughness: 0.25 }, [1, 1]],
  ['0', 'emissive', { emissive: [2, 1, 0] }, [1, 1]],
  ['0', 'alphaMode', { alphaMode: 'mask' }, [1, 1]],
  ['0', 'tiling', { tiling: [4, 2] }, [1, 0]],
  ['1', 'alphaCutoff', { alphaCutoff: 0.25 }, [1]],
]

test('a material value written as it is journals no surface and asks the engine nothing; written changed, once', async () => {
  for (const [id, field, changed, journaled] of ROWS) {
    const { api, draws, refreshes } = await scene()
    const worn = (id === '0' ? [draws[0], draws[1]] : [draws[2]]).flatMap(({ declaration }) =>
      [declaration].flat(),
    )
    const versions = worn.map((surface) => surface.version)
    const moved = () => worn.map((surface, at) => surface.version - versions[at])
    api.setMaterial(id, { [field]: api.material(id)[field] } as SceneMaterialPatch)
    assert.equal(refreshes.length, 0, `${field} written as it is: the engine is asked nothing`)
    assert.deepEqual(
      moved(),
      journaled.map(() => 0),
      `${field} written as it is: nothing journaled`,
    )
    api.setMaterial(id, changed)
    assert.equal(refreshes.length, 1, `${field} written changed: the engine reads it again, once`)
    assert.deepEqual(moved(), journaled, `${field} written changed: its surfaces journaled once`)
  }
})

test('a value changed beside a cutoff named as it is held moves no alpha', async () => {
  const { api, refreshes } = await scene()
  api.setMaterial('1', { roughness: 0.5, alphaCutoff: api.material('1').alphaCutoff })
  assert.equal(refreshes.length, 1, 'the roughness is read again')
  assert.equal(refreshes[0], undefined, 'no engine cuts the shadows again: the cutoff stands')
})
