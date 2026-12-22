/**
 * A CHANGE MADE AFTER THE FIRST IMAGE HOLDS NO IMAGE ON A PROGRAM (#1592): each kind of change, made
 * in a session at rest whose compiles all land `LATE` frames after they are asked. The image goes on
 * without the change until its programs land: no frame is held on one.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { particleSetOf } from '../../modules/particles/particleSet.fixture.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { DESKTOP, ledFrames, ledgerOf } from './programsAhead.fixture.ts'

/** Frames between a compile's ask and its landing, once the session is at rest. */
const LATE = 6
/** Frames drawn after the change: two rounds of compiles, one asked by what the other landed, end in them. */
const AFTER = 30

type Opened = { bounce?: boolean; dark?: boolean; plain?: boolean; toonSingleDiffuse?: boolean }
type Stage = Awaited<ReturnType<typeof stage>>

/** A cube over a floor under a shadowed sun (none where `dark`), drawn past its first image; the
 *  world's own effects, or none where `plain`. */
async function stage(t: test.TestContext, { dark, plain, ...settings }: Opened) {
  const camera = new Camera('perspective')
  camera.position.set(2.2, 1.8, 3.2)
  camera.lookAt(0, 0.4, 0)
  const effects = plain ? new EffectChain() : createWorldEffects()
  const { pools, set: particles } = particleSetOf()
  const display: Record<string, unknown> = {}
  const given = { effects, particles: pools, ...settings }
  const backend = { ...BACKEND, asyncPipelines: true, limits: DESKTOP }
  const world = engineWorld(t, undefined, backend, { given, camera, display })
  const paint = material.meshStandard({ color: '#3c8ce0' })
  const cube = object.mesh(geometry.box(1, 1, 1), paint)
  cube.position.set(0, 0.5, 0)
  const floor = object.mesh(geometry.box(6, 0.1, 6), material.meshStandard({ color: '#8a8f99' }))
  world.scene.add(cube, floor)
  if (!dark)
    world.scene.add(light.directional({ intensity: 3, position: [4, 5, -1], castShadow: true }))
  let late = false
  const due: { at: number; land: () => void }[] = []
  const { asked, at } = ledgerOf(t, world.gpu.device, () =>
    late ? new Promise<void>((land) => due.push({ at: at.frame + LATE, land })) : undefined,
  )
  const led = ledFrames(world, at, () => world.draws(cube))
  while (led.read.first < 0 && at.frame < 120) await led.frame()
  for (let i = 0; i < 12; i++) await led.frame()
  /** Makes `change` with every compile late, and draws `AFTER` frames: what held each frame held, and
   *  how many programs it asked. */
  const changed = async (change: () => void) => {
    late = true
    const held: string[] = [],
      before = asked.length
    change()
    for (let i = 0; i < AFTER; i++) {
      at.frame++
      for (let k = due.length - 1; k >= 0; k--)
        if (due[k].at <= at.frame) due.splice(k, 1)[0].land()
      const metrics = world.runtime.render()
      if (metrics?.frameVerdict === 'heldOnAnswer')
        held.push(`frame ${i}: ${heldCompiles(world.gpu.device).join(', ')}`)
      // Not awaited: it waits for compiles only the frames below land.
      void world.runtime.settled()
      await new Promise((resolve) => setTimeout(resolve, 8))
    }
    return { held, asked: asked.length - before }
  }
  return { world, camera, effects, particles, display, paint, cube, changed }
}

const near = [1, 2, 1] as [number, number, number]
const add = (s: Stage, lamp: Object3D) => void s.world.scene.add(lamp)
const picture = () =>
  new Texture({ width: 4, height: 4, data: new Uint8Array(64).fill(128) } as never)
const sun = () => light.directional({ intensity: 3, position: [4, 5, -1], castShadow: true })
/** A second cube of `paint` put in the world. */
function put(s: Stage, paint: Parameters<typeof object.mesh>[1]) {
  const mesh = object.mesh(geometry.box(1, 1, 1), paint)
  mesh.position.set(1, 1, 1)
  s.world.scene.add(mesh)
}

/** Each change, the world it is made in where not the plain one, and whether it asks programs: a row
 *  that asks none is one whose programs the session made ahead. */
type Row = [name: string, change: (s: Stage) => void, asks: boolean, opened?: Opened]
const ROWS: Row[] = [
  ['no change', () => {}, false],
  // Effects.
  ['a depth of field', (s) => void s.effects.add(effect.depthOfField({ focusDistance: 2 })), true],
  ['an outline', (s) => void s.effects.add(effect.outline({ objects: [s.cube] })), true],
  ['a motion blur', (s) => void s.effects.add(effect.motionBlur()), true, { plain: true }],
  [
    'a bloom through a dirt mask',
    (s) => {
      const image = { width: 4, height: 4, data: new Uint8Array(64).fill(128) }
      s.effects.add(effect.bloom({ dirtMask: { image, intensity: 1 } }))
    },
    true,
    { plain: true },
  ],
  [
    'a convolution bloom',
    (s) => {
      const kernel = { width: 4, height: 4, pixels: new Float32Array(64).fill(1) }
      s.effects.add(effect.bloom({ method: 'convolution', convolution: { kernel } }))
    },
    true,
    { plain: true },
  ],
  // Lights.
  ['a shadowed lamp', (s) => add(s, light.point({ position: near, castShadow: true })), true],
  ['a rectangle light', (s) => add(s, light.rectArea({ position: near })), true],
  ['a first sun', (s) => add(s, sun()), true, { dark: true, bounce: false }],
  [
    'a lamp that casts contact shadows',
    (s) => add(s, light.point({ position: near, castShadow: true, contactShadowLength: 0.1 })),
    true,
  ],
  [
    'a first lamp that casts contact shadows',
    (s) => add(s, light.point({ position: near, castShadow: true, contactShadowLength: 0.1 })),
    true,
    { dark: true },
  ],
  [
    'a lamp that wears a light pattern',
    (s) => {
      const lightPattern = material.lightPattern({ emissive: '#ff0000' })
      add(s, light.spot({ position: near, lightPattern }))
    },
    true,
  ],
  // Materials.
  [
    'a surface that comes to emit',
    (s) => {
      s.paint.emissive.set('#ff8800')
      s.paint.emissiveIntensity = 3
    },
    true,
  ],
  ['a surface cut out in place', (s) => void (s.paint.alphaTest = 0.5), true],
  [
    'a coat written in place',
    (s) => void ((s.paint as unknown as { clearcoat: number }).clearcoat = 1),
    true,
  ],
  ['a coated object', (s) => put(s, material.meshPhysical({ clearcoat: 1 })), true],
  ['a toon object', (s) => put(s, material.meshToon({ color: '#fff' })), true],
  [
    'a toon object lit once by all lights',
    (s) => put(s, material.meshToon({ color: '#fff' })),
    true,
    { toonSingleDiffuse: true },
  ],
  [
    'a hair surface put on',
    (s) => void (s.cube.material = material.meshStandard({ shadingModel: 'hair' } as never)),
    true,
  ],
  [
    'a scattering surface put on',
    (s) =>
      void (s.cube.material = material.meshStandard({
        shadingModel: 'subsurfaceProfile',
      } as never)),
    true,
  ],
  [
    'a displaced surface',
    (s) =>
      void (s.cube.material = material.meshStandard({
        displacementMap: picture(),
        displacementMagnitude: 0.1,
      })),
    true,
  ],
  ['a glass object', (s) => put(s, material.meshPhysical({ transmission: 1 })), true],
  [
    'an additive object',
    (s) => put(s, material.meshBasic({ transparent: true, blending: 'additive' })),
    true,
  ],
  [
    'a multiplying object',
    (s) => put(s, material.meshBasic({ transparent: true, blending: 'multiply' })),
    true,
  ],
  // Systems turned on, sizes.
  [
    'a pool of premultiplied particles',
    (s) => void s.particles.add({ capacity: 64, origin: [0, 1, 0], blend: 'premultiplied' }),
    true,
  ],
  ['a particle pool', (s) => void s.particles.add({ capacity: 64, origin: [0, 1, 0] }), true],
  ['the bounce', (s) => s.world.runtime.explorer!.setBounce(true), true, { bounce: false }],
  [
    'the fog',
    (s) => {
      s.display.fog = { density: 0.1, color: [0.5, 0.6, 0.7] }
      add(s, light.ambient({ intensity: 0.1 }))
    },
    false,
  ],
  [
    'the atmosphere',
    (s) => {
      s.display.atmosphere = true
      add(s, light.ambient({ intensity: 0.1 }))
    },
    true,
  ],
  [
    'the automatic exposure',
    (s) => {
      s.display.exposure = 'auto'
      add(s, light.ambient({ intensity: 0.1 }))
    },
    true,
  ],
  ['a resize', (s) => s.world.runtime.explorer!.resize(800, 450), false],
  [
    'a resize with a scale step',
    (s) => {
      s.world.runtime.explorer!.resize(1200, 700)
      s.world.runtime.explorer!.setRenderScale(0.6)
    },
    false,
  ],
  ['a scale step', (s) => s.world.runtime.explorer!.setRenderScale(0.5), false],
]

for (const [name, change, asks, opened = {}] of ROWS)
  test(`${name}, its programs late: no frame is held`, async (t) => {
    const s = await stage(t, opened)
    const { held, asked } = await s.changed(() => change(s))
    assert.deepEqual(held, [])
    assert.equal(asked > 0, asks, `${asked} programs asked`)
  })
