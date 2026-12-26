// Thin water with nothing behind it but the sky (#1819): the sky is laid before the water, which covers and refracts it, and the fog and
// the haze after, over the water's surface told from the sky by its depth. Without water, each pixel no surface drew is the sky's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { HEIGHT_FOG_PASS, WATER_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { HEIGHT_FOG_ENTRY, heightFogWgsl } from '../../lighting/fog/fogPassWgsl.ts'
import { waterWgsl } from './waterStageWgsl.ts'
import { SEPARATE_COMPOSE_ENTRY, separateComposeWgsl } from '../../lighting/fog/separateWgsl.ts'
import { opaqueHazeProgram } from '../../lighting/atmosphere/opaqueHazeWgsl.ts'
import { DEFAULT_AIR_SHAPE } from '../../lighting/atmosphere/shape.ts'
import { FRAME_FLOATS } from '../../lighting/atmosphere/frame.ts'
import { FRAME_LAYOUT } from '../../lighting/atmosphere/frameLayout.ts'
import { VIEW_LAYOUT } from '../../lighting/deferred/worldAtWgsl.ts'
import { AWAY, FRONT, commandsUnder, over } from './waterOutOfView.fixture.ts'

const SKY = 'Trillion3D sky'

test('the sky is laid once, ahead of the water, and the fog once, after it', async () => {
  await over([MEMBERS.water], FRONT, async (session) => {
    const { rt, gpu } = session
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    await session.backend.prepare()
    for (let k = 0; k < 6; k++) await commandsUnder(session, FRONT)
    const laid = async (turn: number) =>
      (await commandsUnder(session, turn))
        .map((command) => command.replace(/^\w+ /, ''))
        .filter((label) => [SKY, WATER_PASS, HEIGHT_FOG_PASS].includes(label))
    /** What the view says of the water to the fog, as last sent. */
    const said = () => {
      const at = (VIEW_LAYOUT.at.reflection + 2) * 4
      const sent = gpu.writes.filter((write) => write.offset === at).at(-1)
      return sent && new Float32Array(sent.data as ArrayLike<number>)[0]
    }
    /** Whether the air's frame, as last sent, says the water is shaded ahead of the haze. */
    const hazed = () => {
      const sent = gpu.writes.filter(
        (write) => (write.data as ArrayLike<number>).length === FRAME_FLOATS,
      )
      return (sent.at(-1)!.data as ArrayLike<number>)[FRAME_LAYOUT.at.hidden + 2]
    }
    assert.deepEqual(await laid(FRONT), [SKY, WATER_PASS, HEIGHT_FOG_PASS])
    assert.equal(said(), 2)
    assert.equal(hazed(), 1)
    assert.deepEqual(await laid(AWAY), [SKY, HEIGHT_FOG_PASS])
    assert.equal(said(), 0, 'an image without water asks nothing of the fog')
    assert.equal(hazed(), 0, 'nor of the haze')
  })
})

/** The fog's fragment `entry` of `code` on a pixel no opaque surface drew: at the depth `depth`, `water` what the view says of the water. */
function fogOn(code: string, entry: string, depth: number, water: number) {
  const loads = { depth: 0 }
  const depthTexture = {},
    sceneColor = {}
  const run = shaderRun<Record<string, (pixel: number[]) => unknown>>(code, [entry, 'preExposed'], {
    view: {
      viewport: [8, 8, 0, 0],
      camera: [0, 0, 0, 1],
      display: [1, 0, 0, 0],
      preExposure: [1, 1, 0, 0],
      views: [0, 0, 0, 0],
      reflection: [1, 1, water, 0],
      background: [1, 1, 1, 1],
      viewProjection: {},
    },
    textureLoad: (texture: unknown) =>
      texture === depthTexture
        ? (loads.depth++, depth)
        : texture === sceneColor
          ? [8, 8, 8, 1]
          : [0, 0, 0, 0],
    words: {},
    depth: depthTexture,
    sceneColor,
    scatter: [1, 1, 0, 0],
    directLights: { atmosphere: [[1, 0, 0, 0]] },
    fogsBackground: () => true,
    worldAt: () => [0, 0, 1],
    depthRow: () => [0, 0, 0, 10],
    fogBeyondAt: () => [0.9, 0.9, 0.9, 0.5],
    fogOpaque: () => [0.1, 0.1, 0.1, 0.75],
  })
  return { out: run[entry]!([4, 4, 0, 1]), loads: loads.depth }
}

test('the fog over the water stops at its surface; the sky beside it, and a view without water, keep the fog without end', () => {
  const code = wgslModule(heightFogWgsl(false))
  const fog = (depth: number, water: number) => fogOn(code, HEIGHT_FOG_ENTRY, depth, water)
  assert.deepEqual(fog(0.5, 1).out, [0.1, 0.1, 0.1, 0.25])
  assert.deepEqual(fog(0, 1).out, [0.9, 0.9, 0.9, 0.5])
  const without = fog(0.5, 0)
  assert.deepEqual(without.out, [0.9, 0.9, 0.9, 0.5])
  assert.equal(without.loads, 0, 'the sky of a view without water reads no depth')
})

test('the haze marched on the surfaces is laid over the water, up to its surface', () => {
  const marched = (depth: number, water: number) => {
    let marches = 0
    const { opaqueHazeMain } = shaderRun<{ opaqueHazeMain: (pixel: number[]) => unknown }>(
      // A discarded pixel is one that returns with nothing marched.
      opaqueHazeProgram(DEFAULT_AIR_SHAPE).code.replaceAll('discard;', 'return vec4f(0.0);'),
      ['opaqueHazeMain'],
      {
        frame: {
          size: [8, 8, 0.125, 0.125],
          index: [0, 0, 0, 0],
          hidden: [0, 0, water, 0],
          preExposure: [1, 0, 0, 0],
        },
        flags: { load: () => [0, 0, 0, 0] },
        depthTex: { load: () => depth },
        airStart: () => [0, 0, 0],
        airUnproject: () => [0, 0, -5],
        airRayOf: (origin: number[], dir: number[]) => ({ origin, dir }),
        blueNoiseScalar: () => 0.5,
        cloudHaze: () => (marches++, [0, 0, 0, 1]),
      },
    )
    opaqueHazeMain([4, 4, 0, 1])
    return marches
  }
  assert.equal(marched(0.5, 1), 1)
  assert.equal(marched(0, 1), 0, 'the sky beside the water')
  assert.equal(marched(0.5, 0), 0, 'no water')
})

test('the fog of its own textures takes the water’s distance, and the background, not the sky laid ahead of it, where no water is', () => {
  const code = wgslModule(separateComposeWgsl(false))
  const fog = (depth: number, water: number) =>
    fogOn(code, SEPARATE_COMPOSE_ENTRY, depth, water).out as { fog: number[] }
  // Its light, and the share of the water's the scattering takes: the coverage of what the fog lets through.
  assert.equal(fog(0.5, 2).fog[0], 0.1 + 0.75 * 0.25 * 8)
  assert.deepEqual(fog(0.5, 2).fog, fog(0.5, 1).fog)
  assert.equal(fog(0, 2).fog[0], 0.9 + 0.5 * 0.5 * 1, 'the background, as an image without water')
  assert.equal(fog(0, 1).fog[0], 0.9 + 0.5 * 0.5 * 8, 'a background, no sky of the air')
})

test('the fog beyond the water, under the fog up to its surface, is the fog without end of the sky beside it, once', () => {
  const code = wgslModule(waterWgsl({}))
  const front = [0.3, 0.3, 0.3, 0.5],
    whole = [0.5, 0.5, 0.5, 0.2]
  const sky = (asked: number, air = 1, lightView = 0) => {
    let fogs = 0
    const { waterSkyFogged } = shaderRun<{ waterSkyFogged: (...args: unknown[]) => number[] }>(
      code,
      ['waterSkyFogged'],
      {
        uni: { eye: [0, 4, 0], camPos: [0, 4, 0, 1], lightView },
        water: { filters: [0, 0, 0, asked] },
        directLights: { atmosphere: [[air, 0, 0, 0]] },
        fogsBackground: () => false,
        fogOverNoHaze: () => (fogs++, front),
        fogBeyondWith: () => (fogs++, whole),
      },
    )
    const [light] = waterSkyFogged([2, 2, 2], [0, 0, -9], [0, 0, 1], [4, 4])
    return { light: light!, fogs }
  }
  const { light } = sky(1)
  assert.ok(
    Math.abs(front[0]! + front[3]! * light - (whole[0]! + whole[3]! * 2)) < 1e-6,
    `${light}`,
  )
  const unfogged = { light: 2, fogs: 0 }
  assert.deepEqual(sky(0), unfogged, 'no fog in the image, or one laid before the water')
  assert.deepEqual(sky(1, 0), unfogged, 'a background no fog lies on')
  assert.deepEqual(sky(1, 1, 1), unfogged, 'a view of the lit image')
})
