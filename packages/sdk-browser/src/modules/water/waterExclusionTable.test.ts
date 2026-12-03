// The water's exclusion volumes: the table packing, its WGSL test against `excludes` on sample points, the variant's texts and layout,
// the texture that holds it, the session's own: a pass that cuts a water surface by it makes none of the water's targets.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { recordTable, recordWordAt, writtenTexels } from '../../gpu/core/recordTexture.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { declaredBindings } from '../../gpu/core/wgslLayoutMatch.fixture.ts'
import { withWaterBody } from './waterBodyLane.ts'
import { NO_VERTEX_WORDS, cloudVertexText } from '../../blend/cloudVertexText.ts'
import {
  WATER_EXCLUSION_BINDING,
  WATER_EXCLUSION_TEXELS,
  WATER_EXCLUSION_WGSL,
  WaterExclusionTable,
  heldTable,
  sendTable,
  waterExclusionEntry,
  type HeldTable,
} from './waterExclusionTable.ts'
import { WATER_GROUP } from './waterLayout.ts'
import { waterExclusionRevision, waterTableGroup } from './waterExclusions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { waterWgsl } from './waterStageWgsl.ts'

/** The shipped WGSL `waterExcluded`, run in JavaScript on the texels `held`'s texture holds, as the kit's device keeps them
 *  (`sendTable`): the table's words read as a fragment reads them. */
function excludedOnTexture(held: HeldTable) {
  const texture = held.records.texture as unknown as FakeTexture
  const waterExclusions = recordTable(WATER_EXCLUSION_TEXELS, held.records.capacity, texture.words)
  return shaderRun<{ waterExcluded(P: number[], body: number): boolean }>(
    WATER_EXCLUSION_WGSL,
    ['waterExclusionsTexel', 'waterExclusionRow', 'waterExcluded'],
    { waterExclusions },
  ).waterExcluded
}

/** The text less what the variant adds: the table's block, the rank and cut functions, the cut in the keep test and the label. */
function without(code: string) {
  const lines = code.split('\n'),
    from = lines.findIndex((l) => l.includes('var waterExclusions:')),
    to = lines.findIndex((l) => l.startsWith('fn waterExcluded'))
  if (from >= 0) lines.splice(from, lines.indexOf('}', to) - from + 1)
  return lines
    .filter((l) => l !== '' && !l.startsWith('fn waterBodyRank') && !l.startsWith('fn waterCut'))
    .join('\n')
    .replaceAll('&&!waterCut(in)', '')
    .replace(', exclusion volumes', '')
}

const volume = (mode: 'allExceptListed' | 'onlyListed', bodies: Object3D[], x = 0, scale = 2) => {
  const v = new WaterExclusionVolume()
  v.mode = mode
  v.bodies = bodies
  v.position.set(x, 1, 0)
  v.scale.set(scale, scale, scale)
  return v
}

const plan = 1

test('the table, sent to its texture and read by the shipped WGSL, agrees with excludes() and the box on sample points', () => {
  const lake = new Object3D(),
    pond = new Object3D()
  const ranks = new Map([
    [lake, [3, 4]],
    [pond, [7]],
  ])
  const volumes = [volume('allExceptListed', [lake]), volume('onlyListed', [pond], 10)]
  const table = new WaterExclusionTable()
  assert.equal(
    table.pack(new Set(volumes), (b) => ranks.get(b) ?? [], plan),
    true,
  )
  const held = heldTable(fakeDevice().device, table)
  sendTable(held, table)
  const excluded = excludedOnTexture(held)
  const owner = (rank: number) => (rank === 3 || rank === 4 ? lake : rank === 7 ? pond : undefined)
  const samples = [
    [0, 1, 0],
    [0.99, 1.99, -0.99],
    [1, 2, 1],
    [1.01, 1, 0],
    [10, 1, 0],
    [10.5, 1.4, 0.9],
    [11.2, 1, 0],
    [0, 3.1, 0],
    [-5, 1, 0],
  ]
  for (const p of samples)
    for (const rank of [3, 4, 7, 9]) {
      const expected = volumes.some(
        (v) => v.encompasses(p[0], p[1], p[2]) && v.excludes(owner(rank)),
      )
      assert.equal(excluded(p, rank), expected, `${p} rank ${rank}`)
    }
})

test('the table is written on change only, grows to what the world holds, and skips a flat box', () => {
  const table = new WaterExclusionTable(),
    body = new Object3D()
  const v = volume('onlyListed', [body])
  const ranksOf = () => [1]
  const pack = (volumes: WaterExclusionVolume[], ranks = ranksOf) =>
    table.pack(new Set(volumes), ranks, plan)
  assert.equal(pack([v]), true)
  assert.equal(table.revision, 1, 'one rewrite, one revision')
  assert.equal(pack([v]), false, 'nothing moved')
  assert.equal(table.revision, 1, 'nothing rewritten, the revision stays')
  v.position.x = 3
  assert.equal(pack([v]), true, 'the volume moved')
  assert.equal(pack([v]), false)
  v.mode = 'allExceptListed'
  assert.equal(pack([v]), true, 'its mode changed')
  v.bodies = []
  assert.equal(pack([v]), true, 'its bodies changed')
  assert.equal(table.pack(new Set([v]), ranksOf, plan + 1), true, 'the ranks were taken again')
  assert.equal(pack([volume('onlyListed', [body], 0, 0)]), true)
  assert.equal(table.words[0], 0, 'a flat box holds nothing')
  const many = Array.from({ length: 40 }, () => volume('allExceptListed', [body]))
  const long = () => Array.from({ length: 700 }, (_, i) => i)
  assert.equal(pack(many, long), true)
  assert.equal(table.words[0], 40, 'no volume is left out')
  assert.equal(table.words[1], 4 + 40 * 16)
  assert.equal(table.length, 4 + 40 * 16 + 40 * 700, 'no rank is left out')
  assert.equal(table.words[table.length - 1], 699)
  assert.equal(pack(many, long), false, 'grown, then unchanged')
})

test('the default texts hold nothing of the volumes; the variant adds the cut and the table alone', () => {
  const plain = wgslModule(waterWgsl({})),
    variant = wgslModule(waterWgsl({}, undefined, undefined, false, undefined, true))
  for (const word of ['waterExclusions', 'waterExcluded', 'waterCut', 'waterBodyRank'])
    assert.ok(!plain.includes(word), word)
  assert.equal(without(variant), without(plain))
  // The cut lies in the one test the colour and the depth keep their fragments by (`waterKeeps`).
  assert.equal((variant.match(/&&!waterCut\(in\);\}/g) ?? []).length, 1, 'the keep test')
  assert.equal((variant.match(/if\(!waterKeeps\(/g) ?? []).length, 2, 'colour and depth')
  // A texture of words read by load: no storage buffer past the eight the blend group's fragment stage holds.
  const bound = declaredBindings(variant).find((b) => b.name === 'waterExclusions')!
  assert.deepEqual(
    [bound.group, bound.binding, bound.kind, bound.sampleType, bound.dimension],
    [WATER_GROUP, WATER_EXCLUSION_BINDING, 'texture', 'u32', '2d-array'],
  )
  assert.deepEqual(waterExclusionEntry().texture, { sampleType: 'uint', viewDimension: '2d-array' })
})

/** The words `held`'s texture holds from its first texel, `count` of them, as the kit's device keeps them. */
function heldWords(held: HeldTable, count: number) {
  const texture = held.records.texture as unknown as FakeTexture
  return [...texture.words!.subarray(0, count)]
}

test('the texture holds the table: what differs sent, a volume that moved its own texels alone, and kept through a growth', () => {
  const gpu = fakeDevice(),
    table = new WaterExclusionTable(),
    lake = new Object3D()
  const near = volume('onlyListed', [lake]),
    far = volume('allExceptListed', [lake], 10)
  const pack = (ranks: () => number[], epoch = plan) =>
    table.pack(new Set([near, far]), ranks, epoch)
  pack(() => [3, 4])
  const held = heldTable(gpu.device, table)
  sendTable(held, table)
  const whole = () => [...table.words.subarray(0, table.length)]
  assert.deepEqual(heldWords(held, table.length), whole())
  const writes = gpu.textureWrites.length
  far.position.x = 12
  pack(() => [3, 4])
  sendTable(held, table)
  assert.deepEqual(heldWords(held, table.length), whole())
  // One run within the second volume's record (texels 5 to 8): the head, the first volume and the ranks unsent.
  const sent = gpu.textureWrites
    .slice(writes)
    .map((write) => writtenTexels(WATER_EXCLUSION_TEXELS, write as never))
  assert.equal(sent.length, 1)
  const [{ first: at, words }] = sent
  assert.ok(at >= 5 && at + words.length / 4 <= 9, `texels ${at} + ${words.length / 4}`)
  assert.deepEqual([...words], whole().slice(at * 4, at * 4 + words.length))
  sendTable(held, table)
  assert.equal(gpu.textureWrites.length, writes + 1, 'nothing differs, nothing sent')
  // Past its first row the texture grows: what it held copied on the GPU, the rest sent.
  const first = held.records.view
  pack(() => Array.from({ length: 2000 }, (_, i) => i), plan + 1)
  sendTable(held, table)
  assert.notEqual(held.records.view, first, 'a new view: the groups follow')
  assert.equal(gpu.textureCopies.length, 1)
  const grown = held.records.texture as unknown as FakeTexture
  for (let t = 0; t < table.length / 4; t++) {
    const word = recordWordAt(WATER_EXCLUSION_TEXELS, grown, 'Texel', t)
    assert.deepEqual([...grown.words!.subarray(word, word + 4)], whole().slice(t * 4, t * 4 + 4))
  }
  // A shorter table is zero past its end to its last texel's: that texel holds nothing of the longer one.
  pack(() => [7], plan + 2)
  assert.equal(table.length, 38)
  assert.deepEqual([...table.words.subarray(38, 40)], [0, 0])
})

test('the body lane finds room in every program, after the lanes the others take', () => {
  const none = withWaterBody(NO_VERTEX_WORDS, { clouds: false, fog: false }, false)
  assert.deepEqual(none.extras, ['extras0'])
  assert.match(none.vertexLanes, /out\.extras0\.x=f32\(slot\.x&/)
  const both = { clouds: true, fog: true }
  const full = withWaterBody(cloudVertexText(both), both, true)
  assert.deepEqual(
    full.extras,
    ['extras0', 'extras1'],
    'fog, clouds, the object shadow and the body: two locations',
  )
  assert.match(full.vertexLanes, /out\.extras1\.z=f32\(slot\.x&/)
  const fog = withWaterBody(
    cloudVertexText({ clouds: false, fog: true }),
    { clouds: false, fog: true },
    false,
  )
  assert.deepEqual(fog.extras, ['extras0', 'extras1'])
  assert.ok(full.declared.some((d) => String(d.name ?? d).includes('WATER_BODY_RANK_WGSL')))
})

test("a pass that cuts a water surface by the table makes the session's table alone, none of the water's targets", () => {
  const { device } = fakeDevice()
  // A session whose plan holds no water body yet: the table is packed empty, and no target of the water is asked.
  const rt = {
    blendState: {
      waterItems: [],
      waterRanks: [],
      planPass: 0,
      waterTargets: undefined,
      waterTable: undefined,
    },
    run: { frame: 1 },
  } as unknown as WebgpuPagesRuntime
  const group = waterTableGroup(rt, device)
  assert.equal(rt.blendState.waterTargets, undefined, 'no target of the water made')
  assert.ok(rt.blendState.waterTable, "the session's table")
  assert.equal(waterTableGroup(rt, device), group, 'one group while its texture stands')
  assert.equal(waterExclusionRevision(rt, device), 1, 'packed once')
})
