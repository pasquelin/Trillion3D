// What a set without the prefiltered distant shadow runs is the text it always ran, and a set with it
// differs by the lines the feature changes: the three page markings, the pyramid of the page marks,
// the keep and the grant of the pages. The raster's cull and the shadow views' descent are run as
// text by `prefilteredCull.test.ts`. The storage bindings of each stay within a stage's.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_PREFILTERED_WGSL } from '../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import { pagedShadowFilterableKernels } from './filterableWgsl.ts'
import { pagedShadowFroxelPageMarkingWgsl } from './froxel/froxelMarkWgsl.ts'
import {
  pagedShadowCoarseMarkingWgsl,
  pagedShadowPixelPageMarkingWgsl,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { pagedShadowPageManagementKernels } from './pageManagementWgsl.ts'
import { pagedShadowPoolPageKernels } from './poolPagesWgsl.ts'
import { pagedShadowRenderCullWgsl } from './render/renderCullWgsl.ts'
import { pagedShadowDescentWgsl } from './traversal/traversalWgsl.ts'
import { OFF, ON } from './prefiltered.fixture.ts'

const codes = (kernels: object) =>
  Object.fromEntries(
    Object.entries(kernels as Record<string, { code: string }>).map(([name, { code }]) => [
      name,
      code,
    ]),
  )

/** Every program a layout runs that the feature touches, by name. */
const programs = (layout: PagedShadowLayout, stats = false): Record<string, string> => ({
  ...{
    cull: pagedShadowRenderCullWgsl(layout),
    cullThrottled: pagedShadowRenderCullWgsl(layout, true),
  },
  ...{ descent: pagedShadowDescentWgsl(layout), coarse: pagedShadowCoarseMarkingWgsl(layout) },
  ...{
    pixels: pagedShadowPixelPageMarkingWgsl(layout),
    froxel: pagedShadowFroxelPageMarkingWgsl(layout),
  },
  ...{ pixelsThrottled: pagedShadowPixelPageMarkingWgsl(layout, false, false, true) },
  ...{ froxelThrottled: pagedShadowFroxelPageMarkingWgsl(layout, true) },
  ...codes(pagedShadowPageManagementKernels(layout)),
  ...codes(pagedShadowPoolPageKernels(layout, { stats })),
})

const MARKERS = new RegExp(
  [
    ...[
      'PAGED_SHADOW_PAGE_PRIMARY',
      'PAGED_SHADOW_PAGE_SECONDARY',
      'PAGED_SHADOW_PAGE_AUX_MASK',
      'PAGED_SHADOW_MAP_PREFILTERED',
    ],
    ...[
      'pagedShadowMapPrefiltered',
      'pagedShadowCasterMarkMask',
      'pagedShadowEntrySecondary',
      'pagedShadowClipmapLevelIndex',
    ],
    ...[
      'pagedShadowPackSecondaryTableEntry',
      'pagedShadowFilterable',
      'pagedShadowPrevFilterable',
      'PAGED_SHADOW_FILTER',
    ],
    ...['filterableArgs', 'filterablePages', 'pagedShadowPropagateFilterable'],
  ].join('|'),
)

test('a set without the feature runs no program that names it', () => {
  for (const [name, code] of Object.entries(programs(OFF, true)))
    assert.doesNotMatch(code, MARKERS, name)
  assert.deepEqual(Object.keys(pagedShadowPageManagementKernels(OFF)), [
    'pageFlagPyramid',
    'fillCoarserFallbacks',
  ])
  assert.deepEqual(
    Object.keys(pagedShadowPageManagementKernels(ON)),
    Object.keys(pagedShadowPageManagementKernels(OFF)),
  )
})

/** The lines of a text a reader skips: comments, braces and blank lines. */
const significant = (line: string) => !/^(\/\/|\/\*\*|\*|\}$|$)/.test(line.trim())

/** The lines `off` and `on` do not share, as multisets, trimmed and sorted, but for the comments and
 *  the lines of the feature's own constants block. */
function changed(off: string, on: string) {
  const own = new Set(PAGED_SHADOW_PREFILTERED_WGSL.text.split('\n'))
  const count = (text: string) => {
    const held = new Map<string, number>()
    for (const line of text.split('\n')) held.set(line, (held.get(line) ?? 0) + 1)
    return held
  }
  const [a, b] = [count(off), count(on)]
  const only = (from: Map<string, number>, other: Map<string, number>, skip: Set<string>) =>
    [...from]
      .flatMap(([line, n]) => Array<string>(Math.max(0, n - (other.get(line) ?? 0))).fill(line))
      .filter((line) => significant(line) && !skip.has(line))
      .map((line) => line.trim())
      .sort()
  return { removed: only(a, b, new Set()), added: only(b, a, own) }
}

const SORTED = (lines: string[]) => [...lines].sort()
const FLAGS_OFF = 'let flags=PAGED_SHADOW_PAGE_WANTED|PAGED_SHADOW_PAGE_FINE;'

test('with the feature every page marked from the view asks the primary request', () => {
  const [off, on] = [programs(OFF), programs(ON)]
  const marked = (name: string, plain: string, flags: string, times = 1) => {
    const { removed, added } = changed(off[name], on[name])
    assert.deepEqual([removed, added], [Array(times).fill(plain), Array(times).fill(flags)], name)
  }
  const fine =
    'let flags=PAGED_SHADOW_PAGE_WANTED|PAGED_SHADOW_PAGE_FINE|PAGED_SHADOW_PAGE_PRIMARY;'
  for (const name of ['pixels', 'pixelsThrottled']) marked(name, FLAGS_OFF, fine)
  // The froxel pass marks a froxel's pages and, with the pixel marking's helpers, a point's.
  for (const name of ['froxel', 'froxelThrottled']) marked(name, FLAGS_OFF, fine, 2)
  marked(
    'coarse',
    'let flags=PAGED_SHADOW_PAGE_WANTED;',
    'let flags=PAGED_SHADOW_PAGE_WANTED|PAGED_SHADOW_PAGE_PRIMARY;',
  )
})

test('the page marks’ pyramid, the keep and the grant carry the request bits', () => {
  const [off, on] = [programs(OFF), programs(ON)]
  const pyramid = changed(off.pageFlagPyramid, on.pageFlagPyramid)
  const flag = (mask: string) =>
    `let flag=pagedShadowPageMarksLoad(pagedShadowPageMarkIndex(tableAt.tableXY,0u))&${mask};`
  assert.deepEqual(pyramid.removed, [flag('PAGED_SHADOW_PAGE_MARK_MASK')])
  assert.deepEqual(pyramid.added, [
    flag('(PAGED_SHADOW_PAGE_MARK_MASK|PAGED_SHADOW_PAGE_PRIMARY|PAGED_SHADOW_PAGE_SECONDARY)'),
  ])
  // A page whose request bits differ from those it holds is drawn again whole.
  const keep = changed(off.keepPages, on.keepPages)
  // The keep rule reads the request bits through one const (`PM_REQUEST_MASK`), which is all that
  // differs; the rule that takes and compares them is in both programs.
  assert.deepEqual(keep.removed, ['const PM_REQUEST_MASK:u32=PAGED_SHADOW_PAGE_FINE;'])
  assert.deepEqual(keep.added, ['const PM_REQUEST_MASK:u32=PAGED_SHADOW_PAGE_AUX_MASK;'])
  for (const code of [off.keepPages, on.keepPages]) {
    assert.ok(code.includes('let requestFine=requestWord&PM_REQUEST_MASK;'))
    assert.ok(code.includes('if(requestFine!=(prevMeta&PM_REQUEST_MASK)){'))
  }
  const grant = changed(off.grantPages, on.grantPages)
  assert.deepEqual(
    grant.removed,
    SORTED([
      'let requestFine=requestWord&PAGED_SHADOW_PAGE_FINE;',
      'pagedShadowPageTableStore(entryIndex,pagedShadowPackTableEntry(poolPageXY,true));',
    ]),
  )
  assert.deepEqual(
    grant.added,
    SORTED([
      'let requestFine=requestWord&PAGED_SHADOW_PAGE_AUX_MASK;',
      'pagedShadowPageTableStore(entryIndex,pagedShadowPackSecondaryTableEntry(poolPageXY,(requestFine&PAGED_SHADOW_PAGE_SECONDARY)!=0u));',
    ]),
  )
})

/** The storage buffers of a program: the declarations of its bindings. */
const storage = (code: string) => (code.match(/var<storage/g) ?? []).length

test('the programs bind no more storage buffers than they did, and the new ones few', () => {
  for (const stats of [false, true]) {
    const [off, on] = [programs(OFF, stats), programs(ON, stats)]
    for (const name of Object.keys(off))
      if (name !== 'selectMerges') assert.equal(storage(on[name]), storage(off[name]), name)
    // The selection lists the filtered pages: the arguments, the lists; the records of the maps, which the edge bounds'
    // selection reads too.
    assert.deepEqual([storage(off.selectMerges), storage(on.selectMerges)], [4, 6])
  }
  // The propagation: the records, the requests, the cover and the per-page ids.
  assert.equal(storage(pagedShadowFilterableKernels(ON).propagateFilterable.code), 4)
})
