// The sky module's word at a still view, in images: another word — parts added, taken out or
// changed, the module turned off — draws the view at the next tick and rests, and the shown image is
// read again; the word held, handed again as the lights are written, draws nothing. A sky with no
// sun: no light of its own tells the image it moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_KEY, openGrid } from '../restGrid.fixture.ts'
import { assertGrid, type GridRow } from '../restGridRows.fixture.ts'
import { changeRow, noOpRow } from '../restGridCases.fixture.ts'
import { MEMBERS, SUN, gridScene } from '../restGridScenes.fixture.ts'
import { applySkyToRuntime } from '../../modules/sky/frame/encodeCloudsSky.ts'
import { runtime, SCENE, word } from './skyFollow.fixture.ts'
import type { ResolvedSky } from '../../../../sdk-core/src/modules/sky/descriptor.ts'

const MAIN = [MAIN_KEY]

test('a sunless sky word at rest: another word draws the view and rests, the word held draws nothing', async (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  const rows: GridRow[] = []
  const grid = await openGrid(gridScene([MEMBERS.floor(), MEMBERS.caster()]), { lights: [SUN] })
  // Two words of a module whose parts are all off: what no GPU part of the fake device draws.
  const first: ResolvedSky = {},
    second: ResolvedSky = {}
  const given = (sky: ResolvedSky | undefined) => () => grid.engine.applySky(sky)
  try {
    await changeRow(rows, grid, 'the sky module given its word', given(first), MAIN)
    await noOpRow(rows, grid, 'the word held given again (the lights written)', given(first))
    await changeRow(rows, grid, 'the module resolved other parts', given(second), MAIN)
    await changeRow(rows, grid, 'the module turned off', given(undefined), MAIN)
    await noOpRow(rows, grid, 'the module off, given again', given(undefined))
  } finally {
    await grid.engine.dispose()
  }
  assertGrid('the sky module word', rows)
})

test('another sky word drops the shown image read and moves the resources revision; the word held, neither', () => {
  const rt = runtime({})
  const { revisions } = rt.run.gate
  const clouds = word({ skyLight: true, clouds: true })
  applySkyToRuntime(rt, clouds, SCENE)
  rt.capture.capturedRevision = 7
  const resources = revisions.resources
  applySkyToRuntime(rt, clouds, SCENE)
  assert.equal(revisions.resources, resources, 'the word held: nothing drawn again')
  assert.equal(rt.capture.capturedRevision, 7, 'the word held: the image read stands')
  applySkyToRuntime(rt, word({ skyLight: false, clouds: true }), SCENE)
  assert.notEqual(revisions.resources, resources, 'the sky light taken out: drawn again')
  assert.equal(rt.capture.capturedRevision, -1, 'a capture reads the new sky')
})
