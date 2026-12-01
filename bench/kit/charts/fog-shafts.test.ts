// The fogged hall (`fog-shafts.ts`): the fog held as a volume and the volume drawn; what each load
// lays of the crowd of lamps and of the bordered volumes, up then down; what moves moving on the
// world's clock and standing on a paused one; the hall dressed with the families a headless world
// has, no pictures made by code and no compiler run in the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { dressed, freshPanels } from './charts.fixture.ts'
import type { ChartWorld } from './chart.ts'
import { fogShafts } from './fog-shafts.ts'
import { FOG_SHAFTS_LAMPS_A_STEP, fogShaftsHash, fogShaftsHue } from './fogShaftsLamps.ts'
import { FOG_SHAFTS_VOLUMES_A_STEP } from './fogShaftsVolumes.ts'

/** The lights standing in `world`'s scene, and the meshes of fog: those whose material is of the
 *  volume domain. */
function countsOf(world: ChartWorld) {
  let lights = 0,
    volumes = 0
  world.scene.traverse((node) => {
    if ((node as { isLight?: boolean }).isLight) lights++
    const matter = (node as { material?: { domain?: string } }).material
    if (matter?.domain === 'volume') volumes++
  })
  return { lights, volumes }
}

/** The hall dressed, its controls told, the tour off at its first station. */
async function hall(t: Parameters<typeof dressed>[0]) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, fogShafts)
  controls(fogShafts.controls!, chart.onChange)
  pressControl('tour', false)
  return world
}

// Mutant: the air written without its volume (`volumetric` left out), red on the scene's fog; the
// level left off where the preset draws none, red on the volume's quality.
test('the hall’s fog is held as a volume, and the volume is drawn', async (t) => {
  const world = await hall(t)
  const sky = world.scene.sky as { heightFog?: { volumetric?: unknown } }
  assert.ok(sky.heightFog?.volumetric, 'the height fog asks for its volume')
  assert.notEqual(world.volumetricFog.volumetricFogQuality, 'off')
})

// Mutant: a lower load that leaves its lamps or its volumes in the scene (`show` skipped going
// down), red on the way back; a step of the load that lays one lamp, red on the counts.
test('each load lays its lamps and its bordered volumes, up then down', async (t) => {
  const world = await hall(t)
  const start = countsOf(world)
  const fixedLights = start.lights - 4 * FOG_SHAFTS_LAMPS_A_STEP
  const fixedVolumes = start.volumes - 4 * FOG_SHAFTS_VOLUMES_A_STEP
  assert.ok(fixedLights >= 8, `the bays hold their own lights: ${fixedLights}`)
  assert.equal(fixedVolumes, 3, 'the box, the ball and the sheet')
  for (const load of [1, 16, 9, 2, 1]) {
    pressControl('load', load)
    assert.deepEqual(
      countsOf(world),
      {
        lights: fixedLights + load * FOG_SHAFTS_LAMPS_A_STEP,
        volumes: fixedVolumes + load * FOG_SHAFTS_VOLUMES_A_STEP,
      },
      `load ${load}`,
    )
  }
})

/** Where the movers stand: the fan's turn, the screen's place, the running lamp's place, the first
 *  swaying lamp of the crowd's. */
function posesOf(world: ChartWorld) {
  const named = (name: string) => world.scene.getObjectByName(name)!
  const { x, y, z } = named('fog-shafts-runner').position
  return [named('fog-shafts-fan').rotation.x, named('fog-shafts-screen').position.z, x, y, z]
}

// Mutants: a motion read off the wall clock or carried from frame to frame, red on a paused clock;
// the movers written once, red on the moving clock.
test('what moves moves on the world’s clock and stands on a paused one', async (t) => {
  const world = await hall(t)
  world.render()
  const first = posesOf(world)
  world.render()
  world.render()
  const later = posesOf(world)
  for (const [k, value] of later.entries()) assert.notEqual(value, first[k], `mover ${k} moves`)
  pressControl('pause', true)
  world.render()
  const paused = posesOf(world)
  world.render()
  world.render()
  assert.deepEqual(posesOf(world), paused, 'paused, nothing moves')
})

// Mutant: a hash that reads a counter, red on the second call; a hue past the colour's six digits.
test('the scatter is the same at every call, and every hue an sRGB colour', () => {
  assert.equal(fogShaftsHash(7, 3), fogShaftsHash(7, 3))
  assert.notEqual(fogShaftsHash(7, 3), fogShaftsHash(8, 3))
  for (let k = 0; k < 64; k++) {
    const u = fogShaftsHash(k, 1)
    assert.ok(u >= 0 && u < 1, `in [0, 1): ${u}`)
    assert.match(fogShaftsHue(u), /^#[0-9a-f]{6}$/)
  }
  assert.equal(fogShaftsHue(0, 1), '#ff0000')
  assert.equal(fogShaftsHue(1 / 3, 1), '#00ff00')
})

// Mutant: the lamp hung 60 cm off the wall, red on the distance to the wall's face.
test('the bright room’s lamp hangs a hand’s breadth from the thin wall', async (t) => {
  const world = await hall(t)
  let lamp: { x: number; y: number; z: number } | undefined
  world.scene.traverse((node) => {
    const light = node as { kind?: string; shadowsFog?: boolean }
    if (light.kind === 'point' && light.shadowsFog) lamp = node.position
  })
  assert.ok(lamp, 'the bright room’s lamp, whose shadow cuts the fog')
  // The walls three centimetres thin standing across z at the lamp's height and place, the
  // nearest face toward it.
  let nearest = Infinity
  world.scene.traverse((node) => {
    const shape = (node as { geometry?: { computeBoundingBox?(): Bounds } }).geometry
    if (!shape?.computeBoundingBox) return
    const { min, max } = shape.computeBoundingBox()
    const { x, y, z } = node.position
    const thick = max.z - min.z
    if (thick > 0.05 || x + min.x > lamp!.x || x + max.x < lamp!.x) return
    if (y + min.y > lamp!.y || y + max.y < lamp!.y) return
    nearest = Math.min(nearest, Math.abs(z + min.z - lamp!.z), Math.abs(z + max.z - lamp!.z))
  })
  assert.ok(Math.abs(nearest - 0.1) < 0.01, `10 cm from the wall, ${nearest.toFixed(3)} m`)
})
/** A shape's bounds in its own frame. */
type Bounds = Record<'min' | 'max', Record<'x' | 'y' | 'z', number>>
