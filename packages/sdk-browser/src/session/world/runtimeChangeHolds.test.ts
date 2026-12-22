/**
 * A CHANGE MADE AFTER THE FIRST IMAGE HOLDS NO IMAGE ON A PROGRAM (#1592): each kind of change, made
 * in a session at rest whose compiles all land `LATE` frames after they are asked. The image goes on
 * without the change until its programs land: no frame is held on one.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light, type Light } from '../../../../sdk-core/src/world/light/light.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import {
  LATE,
  type Opened,
  type Change,
  type Seen,
  opened,
  near,
  add,
  rayed,
  pattern,
  particles,
  picture,
  sun,
  put,
} from './runtimeChange.fixture.ts'

/** The lamp a row lights before its change. */
let lamp: Light
/** Whether the image binds, for the first time since the change, a program named so. */
const binds =
  (name: RegExp) =>
  ({ bound }: Seen) =>
    bound.some((program) => name.test(program))
/** Whether the image draws the mesh the change made. */
const drawn = ({ made, world }: Seen) => world.draws(made as Mesh)
/** The resolve classes, and the lit program with the lobes' code or with the contact rays. */
const CLASS = /shade_cs/,
  LOBED = /^(DIRECT|BOUNCE)_(?!.*LOBELESS)/,
  RAYS = /^(DIRECT|BOUNCE)_(?!.*CONTACTLESS)/,
  WIDE = /^(DIRECT|BOUNCE)_(?!NARROW)/

/**
 * A change, and what tells it is in the image: not before its programs landed, and there at the end.
 * `ahead`: the session made its programs before, the image shows it at once. `first`: a change made
 * before, its programs landed.
 */
type Row = { change: Change; shows: (seen: Seen) => boolean; ahead?: true; first?: Change } & Opened
const ROWS: Record<string, Row> = {
  // Effects.
  'a depth of field': {
    change: (s) => s.effects.add(effect.depthOfField({ focusDistance: 2 })),
    shows: binds(/depth of field/),
  },
  'an outline': {
    change: (s) => s.effects.add(effect.outline({ objects: [s.cube] })),
    shows: binds(/outline selection/),
  },
  'a motion blur': {
    change: (s) => {
      s.moving.step = () => void (s.camera.position.x += 0.02)
      s.effects.add(effect.motionBlur())
    },
    shows: binds(/motion blur/),
    plain: true,
  },
  'a motion blur whose projection changes': {
    first: (s) => {
      s.moving.step = () => void (s.camera.position.x += 0.02)
      s.effects.add(effect.motionBlur())
    },
    change: (s) => void (s.camera.projection = 'orthographic'),
    shows: binds(/motion blur/),
    plain: true,
  },
  'a bloom through a dirt mask': {
    change: (s) => {
      const image = { width: 4, height: 4, data: new Uint8Array(64).fill(128) }
      s.effects.add(effect.bloom({ dirtMask: { image, intensity: 1 } }))
    },
    shows: binds(/bloomSetup/),
    plain: true,
  },
  'a convolution bloom': {
    change: (s) => {
      const kernel = { width: 4, height: 4, pixels: new Float32Array(64).fill(1) }
      s.effects.add(effect.bloom({ method: 'convolution', convolution: { kernel } }))
    },
    shows: binds(/convolveColumns/),
    plain: true,
  },
  // Lights.
  'a shadowed lamp': {
    change: (s) => add(s, light.point({ position: near, castShadow: true })),
    shows: binds(WIDE),
    ahead: true,
  },
  'a rectangle light': {
    change: (s) => add(s, light.rectArea({ position: near })),
    shows: binds(WIDE),
    ahead: true,
  },
  'a first sun': {
    change: (s) => add(s, sun()),
    shows: binds(WIDE),
    ahead: true,
    dark: true,
    settings: { bounce: false },
  },
  'a lamp that casts contact shadows': { change: (s) => add(s, rayed()), shows: binds(RAYS) },
  'a first lamp that casts contact shadows': {
    change: (s) => add(s, rayed()),
    shows: binds(RAYS),
    dark: true,
  },
  'a lamp that wears a light pattern': {
    change: (s) => add(s, light.spot({ position: near, lightPattern: pattern() })),
    shows: binds(/light pattern/),
  },
  'a lit lamp given a contact shadow': {
    first: (s) => add(s, (lamp = light.point({ position: near, castShadow: true }))),
    change: () => void (lamp.contactShadowLength = 0.1),
    shows: binds(RAYS),
  },
  'a lit lamp given a light pattern': {
    first: (s) => add(s, (lamp = light.spot({ position: near }))),
    change: () => void (lamp.lightPattern = pattern()),
    shows: binds(/light pattern/),
  },
  'a shadowed lamp under a contact shadow length of the view': {
    change: (s) => add(s, light.point({ position: near, castShadow: true })),
    shows: binds(RAYS),
    dark: true,
    settings: { contactShadowOverrideLength: 0.1 },
  },
  'the contact shadow length of the view set over a lit lamp': {
    first: (s) => add(s, light.point({ position: near, castShadow: true })),
    change: (s) => s.world.runtime.explorer!.setShadows('contactShadowOverrideLength', 0.1),
    shows: binds(RAYS),
  },
  // Materials.
  'a surface that comes to emit': {
    change: (s) => {
      s.paint.emissive.set('#ff8800')
      s.paint.emissiveIntensity = 3
    },
    shows: binds(CLASS),
  },
  'a surface cut out in place': {
    change: (s) => void (s.paint.alphaTest = 0.5),
    shows: binds(CLASS),
  },
  'a coat written in place': {
    change: (s) => void ((s.paint as unknown as { clearcoat: number }).clearcoat = 1),
    shows: binds(LOBED),
  },
  'a coated object': {
    change: (s) => put(s, material.meshPhysical({ clearcoat: 1 })),
    shows: binds(LOBED),
  },
  'a toon object': {
    change: (s) => put(s, material.meshToon({ color: '#fff' })),
    shows: drawn,
  },
  'a toon object lit once by all lights': {
    change: (s) => put(s, material.meshToon({ color: '#fff' })),
    shows: drawn,
    settings: { toonSingleDiffuse: true },
  },
  'a coated object beside a toon one lit once by all lights': {
    first: (s) => put(s, material.meshToon({ color: '#fff' })),
    change: (s) => put(s, material.meshPhysical({ clearcoat: 1 })),
    shows: binds(LOBED),
    settings: { toonSingleDiffuse: true },
  },
  'a hair surface put on': {
    change: (s) => (s.cube.material = material.meshStandard({ shadingModel: 'hair' } as never)),
    shows: binds(RAYS),
  },
  'a scattering surface put on': {
    change: (s) =>
      (s.cube.material = material.meshStandard({ shadingModel: 'subsurfaceProfile' } as never)),
    shows: binds(/subsurface/i),
  },
  'a displaced surface': {
    change: (s) =>
      (s.cube.material = material.meshStandard({
        displacementMap: picture(),
        displacementMagnitude: 0.1,
      })),
    shows: binds(CLASS),
  },
  'a glass object': {
    change: (s) => put(s, material.meshPhysical({ transmission: 1 })),
    // Its front stage bound with it.
    shows: (seen) => drawn(seen) && binds(/fsFront/)(seen),
  },
  'an additive object': {
    change: (s) => put(s, material.meshBasic({ transparent: true, blending: 'additive' })),
    shows: drawn,
  },
  'a multiplying object': {
    change: (s) => put(s, material.meshBasic({ transparent: true, blending: 'multiply' })),
    shows: drawn,
  },
  'an object whose translucent surfaces cast': {
    change: (s) => {
      const paint = material.meshStandard({ transparent: true, opacity: 0.5 })
      return Object.assign(put(s, paint), {
        castShadow: true,
        castVolumetricTranslucentShadow: true,
      })
    },
    // The mock device cuts no subject of the stage: read as the object that joins once it landed.
    shows: (seen) => drawn(seen) && seen.landed.some((name) => /fsObjectShadow/.test(name)),
    settings: { shadowVirtualEnable: false, translucentObjectShadows: true },
  },
  // Systems turned on, sizes.
  'a pool of premultiplied particles': {
    change: (s) => particles(s, { blend: 'premultiplied' }),
    shows: binds(/particle/i),
  },
  'a particle pool': { change: (s) => particles(s), shows: binds(/particle/i) },
  'the bounce and its screen probes': {
    change: (s) => s.world.runtime.explorer!.setBounce(true),
    shows: binds(/placeUniform/),
    settings: { bounce: false },
  },
  'the fog': {
    change: (s) => {
      s.display.fog = { density: 0.1, color: [0.5, 0.6, 0.7] }
      add(s, light.ambient({ intensity: 0.1 }))
    },
    shows: binds(/height fog/),
    ahead: true,
  },
  'the atmosphere': {
    change: (s) => {
      s.display.atmosphere = true
      add(s, light.ambient({ intensity: 0.1 }))
    },
    shows: binds(/skyMain/),
  },
  'the automatic exposure': {
    change: (s) => {
      s.display.exposure = 'auto'
      add(s, light.ambient({ intensity: 0.1 }))
    },
    shows: binds(/exposure adapt/),
  },
  'a guide': {
    change: (s) => s.guides.add(object.mesh(geometry.box(2, 2, 2)), { faces: true }),
    shows: binds(/guide/i),
  },
  'a resize': {
    change: (s) => s.world.runtime.explorer!.resize(800, 450),
    shows: ({ metrics }) => metrics?.renderWidth === 800,
    ahead: true,
  },
  'a scale step': {
    change: (s) => s.world.runtime.explorer!.setRenderScale(0.5),
    shows: ({ metrics }) => (metrics?.renderWidth ?? Infinity) < 500,
    ahead: true,
  },
}

test('no change: no program asked, no frame held', async (t) => {
  const { held, asked } = await (await opened(t, {})).changed(() => {})
  assert.deepEqual({ held, asked }, { held: [], asked: 0 })
})

for (const [name, { change, shows, ahead, first, ...world }] of Object.entries(ROWS))
  test(`${name}, its programs late: no frame is held`, async (t) => {
    const s = await opened(t, world)
    if (first) await s.changed(first)
    const { held, arrived, bound } = await s.changed(change, shows)
    assert.deepEqual(held, [])
    assert.ok(arrived >= 0, `the change never came; bound since: ${bound.join(', ')}`)
    assert.equal(arrived < LATE, !!ahead, `the change came at frame ${arrived}`)
  })

for (const name of [
  'a surface that comes to emit',
  'a surface cut out in place',
  'a coat written in place',
])
  test(`${name}: a page's read waits for its programs, never taking the former surface`, async (t) => {
    const { change, shows } = ROWS[name]
    const { awaited } = await (await opened(t, {})).changed(change, shows)
    assert.ok(awaited)
  })
