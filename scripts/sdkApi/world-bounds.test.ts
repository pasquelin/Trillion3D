// Every bound the LLM kit publishes of a world's numbers (`OBJECT_DEFAULTS_SCHEMA.fields`) is one
// its members hold: the physics world's options and running fields (`WORLD_PHYSICS_RULES`, the
// physics budget's `PHYSICS_BUDGET_RULES`), the world's clock and listener, and the spring arm a pawn
// is possessed with or `world.controls` is written (`SPRING_ARM_RULES`, `ARM_CHECKS`), each taking a
// value at each bound, or just inside an open one, and refusing one just past it
// (`object-bounds.fixture.ts`). An object's bounds are `object-bounds.test.ts`'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import { physicsState } from '../../packages/sdk-browser/src/physics/worldPhysicsState.ts'
import { createWorldPhysics } from '../../packages/sdk-browser/src/physics/worldPhysics.ts'
import { Camera } from '../../packages/sdk-core/src/world/camera/camera.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../packages/sdk-core/src/physics/options.ts'
import { Object3D } from '../../packages/sdk-core/src/world/object/object3d.ts'
import { WorldClock } from '../../packages/sdk-browser/src/session/world/frames/worldClock.ts'
import { WorldListener } from '../../packages/sdk-browser/src/audio/listener.ts'
import { checkTarget } from '../../packages/sdk-browser/src/session/world/controls/armChecks.ts'
import { controlSettingAccessors } from '../../packages/sdk-browser/src/session/world/controls/controlsAccessors.ts'
import {
  bounded,
  passes,
  probes,
  switchTakes,
  wrongProbes,
  type Bounded,
} from './object-bounds.fixture.ts'

test('the physics world’s published bounds are the ones its options and its running fields are held to', () => {
  const made = (field: string) => (value: number) =>
    passes(() => physicsState(() => {}, new Object3D(), { [field]: value }))
  assert.deepEqual(
    bounded('WorldPhysicsOptions').map(([field]) => field),
    ['simulationRange', 'step', 'restitutionThreshold', 'penetrationSlop'],
  )
  assert.deepEqual(wrongProbes('WorldPhysicsOptions', made), [])
  // The running physics' fields by name, through the members of a fresh world's handle.
  const runtime = { invalidate() {}, explorer: null }
  const running = (field: string) => (value: number) =>
    passes(() => {
      const { handle } = createWorldPhysics(
        runtime,
        new Object3D(),
        () => new Camera('perspective'),
      )
      ;(handle as unknown as Record<string, unknown>)[field] = value
    })
  assert.deepEqual(
    bounded('PhysicsFields').map(([field]) => field),
    ['restitutionThreshold', 'penetrationSlop', 'timeScale', 'simulationRange', 'fixedStep'],
  )
  assert.deepEqual(wrongProbes('PhysicsFields', running), [])
})

test('the world clock’s and listener’s published bounds are the ones their members hold them to', () => {
  assert.deepEqual(
    bounded('WorldClock').map(([field]) => field),
    ['timeDilation'],
    'Unreal’s dilations',
  )
  assert.deepEqual(
    wrongProbes('WorldClock', (field) => switchTakes(() => new WorldClock(() => 0), field)),
    [],
  )
  assert.deepEqual(
    bounded('WorldListener').map(([field]) => field),
    ['volume', 'timeScale', 'maxVoices', 'occlusionTraces'],
  )
  assert.deepEqual(
    wrongProbes('WorldListener', (field) =>
      switchTakes(() => new WorldListener({} as never), field),
    ),
    [],
  )
})

test('the spring arm’s published bounds are the ones a possessed pawn’s arm and a write of the controls are held to', () => {
  assert.deepEqual(
    bounded('SpringArmSettings').map(([field]) => field),
    [
      'armLength',
      'armProbeRadius',
      'armLagSpeed',
      'armLagMaxDistance',
      'armRotationLagSpeed',
      'armLagMaxTimeStep',
    ],
    'Unreal’s ClampMin, and the sub-step’s floor',
  )
  const body = new Object3D()
  const possessed = (field: string) => (value: number) =>
    passes(() => checkTarget({ body, arm: { [field]: value } }))
  assert.deepEqual(wrongProbes('SpringArmSettings', possessed), [])
  // `world.controls.armLength = -3` and the like, through the handle's accessors.
  const controls = () =>
    controlSettingAccessors(
      () => undefined,
      () => {},
    )
  assert.deepEqual(
    wrongProbes('SpringArmSettings', (field) => switchTakes(controls, field)),
    [],
  )
})

test('the physics budget is published whole, each envelope its default and the bounds its writes hold', () => {
  const runtime = { invalidate() {}, explorer: null }
  const handle = () =>
    createWorldPhysics(runtime, new Object3D(), () => new Camera('perspective')).handle
  // An option the world is made with, and the live member a write by name reaches.
  const writes = {
    WorldPhysicsOptions: (budget: object) => physicsState(() => {}, new Object3D(), { budget }),
    PhysicsFields: (budget: object) => void (handle().budget = budget),
  }
  for (const [type, write] of Object.entries(writes)) {
    const { properties = {} } = OBJECT_DEFAULTS_SCHEMA.fields[type as Bounded].budget!
    const keys = Object.keys(DEFAULT_PHYSICS_BUDGET)
    assert.deepEqual(Object.keys(properties), keys, `${type}: every envelope, in its order`)
    for (const key of keys) {
      const schema = properties[key]!
      assert.equal(
        schema.default,
        DEFAULT_PHYSICS_BUDGET[key as keyof typeof DEFAULT_PHYSICS_BUDGET],
      )
      assert.equal(schema.type, 'integer', `${type}.budget.${key}: a whole number`)
      for (const [value, expected] of probes(schema))
        assert.equal(
          passes(() => write({ [key]: value })),
          expected,
          `${type}.${key} at ${value}`,
        )
    }
    assert.equal(properties.memoryBytes!.unit, 'bytes')
  }
})
