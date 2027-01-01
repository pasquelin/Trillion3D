// The fog behind thin water (#1819): the sky the water shows takes the fog without end once, the fog up to the water being laid over the
// water after it, whether the image blends its fog at once or draws it into textures of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { SEPARATE_COMPOSE_ENTRY, separateComposeWgsl } from '../../lighting/fog/separateWgsl.ts'
import { SKY_SHARE_WGSL } from '../../lighting/fog/scatterShareWgsl.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { seen } from './waterRefraction.fixture.ts'
import { waterWgsl } from './waterStageWgsl.ts'
import { WATER_FOG_COPY_ENTRY, waterFogCopyShader } from './passes/waterFogCopyWgsl.ts'

type Four = [number, number, number, number]
const SKY = 2,
  WHOLE: Four = [0.5, 0.5, 0.5, 0.2],
  FRONT: Four = [0.3, 0.3, 0.3, 0.5]
const SCATTER = [0.6, 1]
const near = (got: number, want: number, what = '') =>
  assert.ok(Math.abs(got - want) < 1e-5, `${what} ${got} for ${want}`)
/** What the fog of its own textures leaves of the image under a fog letting \`a\` through. */
const left = (a: number) => a * (1 - (1 - a) * SCATTER[0]!)

/** What a pixel of the scene's copy takes, or, `tiled`, of the scene itself: \`fogs\` the water's word, the scene behind it and what is laid over the water. */
function copied({
  fogs = [1, 0, 0, 1],
  linear = 1e30,
  shaft = 1,
  haze = [0, 0, 0, 1] as Four,
  mist = 0,
  covered = true,
  view = 0,
  front = FRONT,
  air = 1,
  tiled = 0,
}) {
  let laid = 0
  const words = {},
    waterDepth = {}
  const run = shaderRun<Record<string, (pixel: number[]) => number[] | undefined>>(
    // A discarded pixel is one that returns nothing.
    waterFogCopyShader(false).replaceAll('discard;', 'return;'),
    [WATER_FOG_COPY_ENTRY],
    {
      water: { fogs, filters: [0, 0, 0, tiled] },
      view: {
        viewport: [8, 8, 0, 0],
        camera: [0, 0, 0, 1],
        display: [1, 0, 0, 0],
        preExposure: [1, 1, 0, 0],
        views: [view, 0, 0, 0],
        viewProjection: {},
      },
      ...{ words, waterDepth, sceneLinear: 'linear' },
      directLights: {
        atmosphere: [[air, 0, 0, 0]],
        atmosphereView: Array(64).fill([4, 4, 4, 4]),
        fogView: Array(64).fill([0, 0, 0, 0]),
      },
      textureDimensions: () => [8, 8],
      textureLoad: (of: unknown) =>
        of === waterDepth
          ? covered
            ? 0.5
            : 0
          : of === 'linear'
            ? [linear]
            : [(tiled ? linear > 0 : linear < 9) ? 1 : 0],
      worldAt: () => [0, 0, 1],
      depthRow: () => [0, 0, 0, 10],
      lightShaftMask: () => shaft,
      fogBeyondWith: () => WHOLE,
      fogsBackground: () => false,
      fogOpaque: () => (laid++, front),
      opaqueHazeMarched: () => haze[3] < 1,
      aerialPerspective: () => haze,
      // A height fog that holds its light out: the haze's is held in its volume, not here.
      fogHeld: ([, , , a]: Four) => [0, 0, 0, a],
      loadingMistAt: () => mist,
    },
  )
  return { out: run[WATER_FOG_COPY_ENTRY]!([4, 4, 0, 1]), laid }
}
/** The sky under what the copy takes, then under the fog and the haze laid after the water, and the mist. */
const shown = (out: number[], haze: Four = [0, 0, 0, 1], mist = 0) => {
  const copy = out[0]! + (1 - out[3]!) * SKY
  const fogged = 4 * mist + (FRONT[0] + FRONT[3] * copy) * (1 - mist)
  return haze[0] + haze[3] * fogged
}

test('the sky behind the water, under the fog up to it, is the fog without end over the sky, once', () => {
  const want = WHOLE[0] + WHOLE[3] * SKY
  near(shown(copied({}).out!), want, 'the fog')
  const haze: Four = [0.2, 0.2, 0.2, 0.8]
  near(shown(copied({ haze }).out!, haze), want, 'the haze the sky already holds')
  near(shown(copied({ mist: 0.35 }).out!, undefined, 0.35), want, 'the loading mist')
  const { out } = copied({ covered: false })
  near(out![0]! + (1 - out![3]!) * SKY, want, 'no water there: nothing to take out')
})

test('a sky that takes no fog, no air shown and a background the fog leaves, is seen through the water without any', () => {
  near(shown(copied({ air: 0 }).out!), SKY)
})

test('the light shafts mask the light of the fog behind the water, as they do the sky beside it', () => {
  near(shown(copied({ shaft: 0.3 }).out!), WHOLE[0] * 0.3 + WHOLE[3] * SKY)
})

test('a view of one lighting term, whose water shows unfogged, takes the whole fog under its sky; a bed under a fog that lets all through nothing', () => {
  const { out, laid } = copied({ view: 1, haze: [0.2, 0.2, 0.2, 0.8] })
  near(out![0]! + (1 - out![3]!) * SKY, WHOLE[0] + WHOLE[3] * SKY)
  assert.equal(laid, 1)
  const bed = copied({ linear: 5, fogs: [0, 1, 0, 1], front: [0, 0, 0, 1] }).out!
  assert.deepEqual([...bed], [0, 0, 0, 0])
})

test('a copy that asks no fog under the sky, or none over the surfaces, keeps it and works none out', () => {
  assert.deepEqual(copied({ fogs: [0, 1, 0, 1] }), { out: undefined, laid: 0 }, 'the sky')
  assert.deepEqual(copied({ linear: 5 }), { out: undefined, laid: 0 }, 'a bed')
  assert.deepEqual(copied({ linear: 5, fogs: [0, 1, 0, 1] }).out!.map(Math.fround), [
    ...[0.3, 0.3, 0.3, 0.5].map(Math.fround),
  ])
})

test('with no copy of the scene its own depth tells the sky, which takes the same fog', () => {
  const haze: Four = [0.2, 0.2, 0.2, 0.8]
  assert.deepEqual(copied({ tiled: 1, linear: 0, haze }), copied({ haze }))
  assert.deepEqual(copied({ tiled: 1, linear: 0.004 }), { out: undefined, laid: 0 }, 'a far bed')
})

test('the sky’s share of a water pixel is read back beside its reflectance, a grey one or a metal’s', () => {
  const run = shaderRun<{
    skySharePack: (f0: number[], share: number[]) => number[]
    skyShareRough: (f0: number[], rough: number) => number
    skyShareOf: (surface: number[], rough: number) => number[]
    skyShareReflectance: (surface: number[], rough: number) => number[]
  }>(
    wgslModule(SKY_SHARE_WGSL),
    ['skySharePack', 'skyShareRough', 'skyShareOf', 'skyShareReflectance'],
    {},
  )
  for (const [f0, share] of [
    [
      [0.04, 0.04, 0.04],
      [1, 0.5, 0.25],
    ],
    [
      [0.04, 0.04, 0.04],
      [0, 0, 1],
    ],
    [
      [0.9, 0.5, 0.1],
      [0.5, 0.5, 0.5],
    ],
  ] as const) {
    const packed = run.skySharePack([...f0], [...share]),
      rough = run.skyShareRough([...f0], 0)
    run
      .skyShareOf(packed, rough)
      .forEach((got, c) => assert.ok(Math.abs(got - share[c]!) < 1 / 250, `${got}`))
    run
      .skyShareReflectance(packed, rough)
      .forEach((got, c) => assert.ok(Math.abs(got - f0[c]!) < 1 / 500, `${got}`))
    assert.ok(packed[3]! >= 128, 'the flag that it is water stays')
  }
  assert.deepEqual([...run.skyShareOf([10, 10, 10, 255], 0.2)], [0, 0, 0], 'water with no sky')
})

/** What the fog's own textures take of a pixel at `depth` whose image holds `scene` and whose copy holds `copy`: its surface's `flag`, the
 *  haze marched over the image and whether the image shows the sky's own dome (`overSky`: 2). */
function composed(
  depth: number,
  scene: number,
  copy: number,
  { flag = 0, haze = [0, 0, 0, 1] as Four, over = 2 } = {},
) {
  const depthTexture = {}
  const loaded: Record<string, number[]> = {
    words: [flag, 0, 0, 0],
    scene: [scene, scene, scene, 1],
    surface: [10, 255, 255, 254],
    normals: [0, 1, 0, -0.1],
    copy: [copy, copy, copy, 1],
  }
  const run = shaderRun<Record<string, (pixel: number[]) => { fog: number[]; side: number[] }>>(
    wgslModule(separateComposeWgsl(false)),
    [SEPARATE_COMPOSE_ENTRY],
    {
      view: {
        viewport: [8, 8, 0, 0],
        camera: [0, 0, 0, 1],
        display: [1, 0, 0, 0],
        preExposure: [1, 1, 0, 0],
        views: [0, 0, 0, 0],
        reflection: [1, 1, over, 0],
        background: [0.5, 0.5, 0.5, 1],
        viewProjection: {},
      },
      textureDimensions: () => [8, 8],
      textureLoad: (of: unknown) =>
        of === depthTexture ? depth : (loaded[of as string] ?? [0, 0, 0, 0]),
      ...{ words: 'words', depth: depthTexture, sceneColor: 'scene', scatter: [...SCATTER, 0, 0] },
      ...{ waterSurface: 'surface', waterNormals: 'normals', waterCopy: 'copy' },
      directLights: { atmosphere: [[1, 0, 0, 0]] },
      worldAt: () => [0, 0, 1],
      depthRow: () => [0, 0, 0, 10],
      fogBeyondAt: () => WHOLE,
      fogOpaque: () => FRONT,
      opaqueHazeMarched: () => haze[3] < 1,
      aerialPerspective: () => haze,
    },
  )
  return run[SEPARATE_COMPOSE_ENTRY]!([4, 4, 0, 1])
}

test('the fog’s own textures hold at clear water what they hold at the sky beside it, and the image ends the same', () => {
  const taken = copied({ fogs: [2, 0, ...SCATTER] }).out!
  const copy = taken[0]! + (1 - taken[3]!) * SKY
  near(copy, (SKY * left(WHOLE[3])) / left(FRONT[3]), 'what is left of the sky')
  const sky = composed(0, SKY, 0),
    water = composed(0.5, copy, copy)
  near(water.fog[0]!, sky.fog[0]!, 'the light the blur mixes')
  near(water.side[0]! / sky.side[0]!, 1, 'its spread')
  near(water.fog[0]! + water.side[1]! * copy, sky.fog[0]! + sky.side[1]! * SKY, 'the image')
})

test('over a dome under a marched haze, those textures take the sky with the haze it holds, as the sky beside it', () => {
  const haze: Four = [0.2, 0.2, 0.2, 0.8],
    dome = { haze, over: 1 }
  const taken = copied({ fogs: [2, 0, ...SCATTER], haze }).out!
  const copy = taken[0]! + (1 - taken[3]!) * SKY,
    scene = haze[0] + haze[3] * copy
  const sky = composed(0, SKY, 0, dome),
    water = composed(0.5, scene, copy, dome)
  near(water.fog[0]!, sky.fog[0]!, 'the light the blur mixes')
  near(water.fog[0]! + water.side[1]! * scene, sky.fog[0]! + sky.side[1]! * SKY, 'the image')
})

test('at the edge of a bed, where the copy holds the bed and the water the sky, no colour of the bed is taken for the sky’s', () => {
  const of = (bed: number) => composed(0.5, SKY, bed, { flag: 1, over: 1 }).fog[0]!
  near(of(100), of(0))
})

test('at that edge under the air’s own sky, clear water holds what the sky beside it does: its sky’s light is not taken twice', () => {
  near(composed(0.5, SKY, 100, { flag: 1 }).fog[0]!, composed(0, SKY, 0).fog[0]!)
})

test('the clouds before the water dim its sky and the sky’s share alike, ahead of the bound on its light', () => {
  const code = wgslModule(waterWgsl({}, undefined, { clouds: true, fog: true }))
  const at = (text: string) => {
    const found = code.indexOf(text)
    assert.ok(found > 0, text)
    return found
  }
  const dimmed = at('rgb=cloudFogged(rgb,in);')
  assert.ok(at('rgb+=volume.luminance;') < dimmed, 'the sky is in the colour the clouds dim')
  assert.ok(dimmed < at('{skyShare*=cloudFogLayer(in).a;}'))
  assert.ok(dimmed < at('select(preExposedClipped(rgb)'))
  assert.ok(
    code.indexOf('skyShare*=cloudFogLayer(in).a;') < code.indexOf('skySharePack(f0,skyShare)'),
  )
})

test('clear water says how much of its colour is the sky: all of it with no bed, none over a bed nor in water that lets nothing through', () => {
  const bare = { depth: 0.5, pitch: 45, bedFrom: 1000 }
  const open = seen(bare)
  for (const share of open.skyShare) assert.ok(Math.abs(share - 1) < 1e-6, `a share of ${share}`)
  assert.deepEqual(seen({ ...bare, absorbs: 0.01 }).skyShare, [0, 0, 0])
  assert.deepEqual(seen({ depth: 0.5, pitch: 45 }).skyShare, [0, 0, 0], 'a bed: no fog of the sky')
})
