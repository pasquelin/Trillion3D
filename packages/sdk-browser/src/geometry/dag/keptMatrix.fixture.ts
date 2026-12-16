import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

/** The sixteen floats of the matrix a poses table on the kit's device keeps for placement rank
 *  `rank`. */
export function keptMatrix(table: { readonly texture: unknown }, rank: number) {
  const texture = table.texture as FakeTexture
  const at = recordWordAt(WORLD_TABLE, texture, 'Matrix', rank)
  return Array.from(new Float32Array(texture.words!.slice(at, at + 16).buffer))
}
