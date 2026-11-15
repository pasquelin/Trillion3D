// The lists a pass's clipmaps share — the page tiles to update, the culling cells, the pages composed —
// are read by indirect dispatches in rows of 65,535 workgroups, whose last row is whole: a list of more
// workgroups than a row runs up to a row of them past its end, over the words an earlier pass left
// there. One list of every clipmap's tiles passes a row far more often than each clipmap's did — the
// 6 × 46,656 page tiles of a whole composite always, a burst of refined meshes' regions often —, and
// the allocation of a stale tile, whose cell the pass never culled, gave back the pages of buildings
// (the towers' glass reflected the sky). Every stage that reads a list stops at its count, which the
// arguments' setup writes at the head of the tiles; every tile and cell of the tiles' dispatch is its
// own clipmap's. Red at 2e9a521607: no stage stopped, and none of these names existed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { GROUP_GRID_WGSL, groupWidth } from '../../gpu/dispatch/grid.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { ALLOCATE_ENTRIES, ALLOCATE_SHADER, LISTS_SHADER } from './allocateWgsl.ts'
import { LISTED_GROUP_WGSL } from './clipmapCommonWgsl.ts'
import { COMPOSE_ENTRY, composeShader } from './composeWgsl.ts'
import { COVERAGE_ENTRY, coverageShader } from './coverageWgsl.ts'
import { CELL_OF_GROUP_WGSL, CULL_ENTRIES, CULL_GRID_SHADER } from './cullWgsl.ts'
import { OBJECT_GRID_ENTRY, OBJECT_GRID_SHADER } from './objectGridWgsl.ts'

type V = number[]
const run = shaderRun<{
  groupGrid: (groups: number) => V
  gdfListedGroup: (group: V, n: V, per: number, listed: number) => boolean
}>(wgslModule(GROUP_GRID_WGSL, LISTED_GROUP_WGSL), ['groupGrid', 'gdfListedGroup'], {
  GROUP_WIDTH: groupWidth(),
})

test('a dispatch of a list past a row runs groups past its end, and each stage takes the listed ones alone', () => {
  // A list of one row exactly, one past it, a whole composite's page tiles, and composed pages that
  // ask eight groups each.
  for (const [listed, per] of [
    [65_535, 1],
    [65_536, 1],
    [279_936, 1],
    [9_000, 8],
  ]) {
    const [x, y] = run.groupGrid(listed * per)
    let taken = 0,
      refused = 0
    const seen = new Uint8Array(listed)
    for (let row = 0; row < y; row++)
      for (let column = 0; column < x; column++) {
        if (!run.gdfListedGroup([column, row, 0], [x, y, 1], per, listed)) {
          refused++
          continue
        }
        taken++
        seen[Math.floor((column + row * x) / per)]++
      }
    assert.equal(taken, listed * per, `${listed} × ${per}: every listed group`)
    assert.ok(
      seen.every((groups) => groups === per),
      `${listed} × ${per}: each tile its groups`,
    )
    assert.equal(refused, x * y - listed * per, `${listed} × ${per}: the rest refused`)
    if (listed * per > 65_535) assert.ok(refused > 0, `${listed} × ${per}: past the list`)
  }
})

/** The text of the entry `entry` of `program`: from its name to the next entry or the end. */
function entryText(program: string, entry: string) {
  const from = program.indexOf(`fn ${entry}(`)
  assert.ok(from >= 0, entry)
  const next = program.indexOf('@compute', from)
  return program.slice(from, next < 0 ? undefined : next)
}

test('every stage that reads a list stops at its count before it takes a tile, the count its setup wrote', () => {
  const stages: [string, string, string, string][] = [
    [ALLOCATE_SHADER, ALLOCATE_ENTRIES.allocate, 'GDF_LISTED_PAGES', '1u'],
    [CULL_GRID_SHADER, CULL_ENTRIES.grid, 'GDF_LISTED_CELLS', '1u'],
    [composeShader(true), COMPOSE_ENTRY, 'GDF_LISTED_COMPOSED', 'GDF_PAGE_GROUPS'],
    [composeShader(false), COMPOSE_ENTRY, 'GDF_LISTED_COMPOSED', 'GDF_PAGE_GROUPS'],
    [coverageShader(true), COVERAGE_ENTRY, 'GDF_LISTED_COMPOSED', '1u'],
    [coverageShader(false), COVERAGE_ENTRY, 'GDF_LISTED_COMPOSED', '1u'],
    [OBJECT_GRID_SHADER, OBJECT_GRID_ENTRY, 'GDF_LISTED_COMPOSED', '1u'],
  ]
  for (const [program, entry, count, per] of stages) {
    const text = entryText(program, entry)
    const stop = text.indexOf(`gdfListedGroup(group,n,${per},`)
    assert.ok(stop >= 0, `${entry} stops at its list's end`)
    assert.ok(stop < text.indexOf('takeTile('), `${entry} stops before it takes a tile`)
    assert.ok(text.indexOf(`=tiles[${count}];`) >= 0, `${entry} reads ${count}`)
  }
  const update = entryText(LISTS_SHADER, ALLOCATE_ENTRIES.updateArgs)
  const compose = entryText(LISTS_SHADER, ALLOCATE_ENTRIES.composeArgs)
  for (const [text, count] of [
    [update, 'GDF_LISTED_PAGES'],
    [update, 'GDF_LISTED_CELLS'],
    [compose, 'GDF_LISTED_COMPOSED'],
  ])
    assert.ok(text.includes(`tiles[${count}]=`), `the setup writes ${count}`)
})

test("every workgroup of the tiles' dispatch takes a cell of its own clipmap, each cell of each clipmap once", () => {
  const { gdfCellOfGroup } = shaderRun<{ gdfCellOfGroup: (group: V, cells: number) => V }>(
    CELL_OF_GROUP_WGSL,
    ['gdfCellOfGroup'],
    {},
  )
  const CELLS = 9,
    CLIPMAPS = 6
  const taken = new Set<string>()
  for (let z = 0; z < CELLS * CLIPMAPS; z++)
    for (let y = 0; y < CELLS; y++)
      for (let x = 0; x < CELLS; x++) {
        const [cx, cy, cz, rank] = gdfCellOfGroup([x, y, z], CELLS)
        assert.ok(rank < CLIPMAPS && cx < CELLS && cy < CELLS && cz < CELLS, `group ${[x, y, z]}`)
        assert.equal(rank * CELLS + cz, z, `group ${[x, y, z]}: its clipmap's rows`)
        taken.add(`${rank}:${cx},${cy},${cz}`)
      }
  assert.equal(taken.size, CELLS ** 3 * CLIPMAPS)
})
