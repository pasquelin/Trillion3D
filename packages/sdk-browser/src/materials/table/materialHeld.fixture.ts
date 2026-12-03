// The tables and surfaces the held-record tests share (`materialHeld.test.ts`,
// `materialHeldReads.test.ts`): graphs worn in place, a table whose classes land when told, and what
// a record and its rows say once uploaded.
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { F, landWhenTold, layers, sentWords } from './materialTable.fixture.ts'
import { MATERIAL_RECORD_WORDS } from './materialLayout.ts'
import { surfaceOf, type PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { surfaceVariant } from '../../geometry/pages/surfaceVariant.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf, type GraphSurface } from '../graph/surfaceProgram.ts'

/** A graph whose base colour is a parameter, or a noise of `scale`: two programs. */
export function paint(noise?: number) {
  const graph = material.graph('surface')
  if (noise === undefined)
    graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  else graph.output('baseColor', graph.noise({ scale: noise }))
  return graph
}

/** A lit surface wearing `graph`, declared as a page's material is (`declareSurface`). */
export const wearing = (graph: ReturnType<typeof paint>) => surfaceOf(G.standardSurface({ graph }))

/** The id of the program `surface` wears. */
export function programId(surface: GraphSurface) {
  const program = programOf(surface)
  assert.ok(isProgram(program))
  return program.id
}

/** A table whose classes land once the test says so (`landWhenTold`). */
export function holding() {
  const table = createMaterialTable()
  return { table, state: landWhenTold(table) }
}

/** The surfaces `table` hands as released now (`followReleased`), none when it hands none. */
export function releasedOf(table: ReturnType<typeof createMaterialTable>) {
  let handed: object[] | undefined
  table.followReleased((_: undefined, surfaces) => void (handed = [...surfaces]), undefined)
  return handed
}

/** A table holding, on a fake device, and what its record of `surface` names of a graph program
 *  and what its rows wear, read once uploaded; and the thickness its record holds (`thickness`). */
export function recordAndRows() {
  const { device, textureWrites } = fakeDevice()
  const held = holding()
  const l = layers()
  const drawn = (surface: PageSurface) => {
    const seen = held.table.surface(surface, l)
    held.table.viewFor(device)
    const words = sentWords(textureWrites)
    const first = words[seen.rank * MATERIAL_RECORD_WORDS + F.graph] - 1
    return { rows: seen.row.graph?.id, record: words[first * 4] }
  }
  const thickness = (surface: PageSurface) => {
    const { rank } = held.table.surface(surface, l)
    held.table.viewFor(device)
    const floats = new Float32Array(sentWords(textureWrites).buffer)
    return floats[rank * MATERIAL_RECORD_WORDS + F.thickness]
  }
  return { ...held, l, drawn, thickness }
}

/** `plain`'s variant with vertex colours: its material's record, its own rows. */
export const colouredOf = (plain: PageSurface) =>
  surfaceVariant(plain, new Map(), { vertexColors: true, flatShading: false, twoSided: false })

/** `surface`'s cutoff written in place. */
export function cut(surface: PageSurface, cutoff: number) {
  surface.alphaTest = cutoff
  surfaceWritten(surface)
}
