# Physics

World option: [Jolt Physics](https://github.com/jrouwe/JoltPhysics) in a worker; a body = a mesh
with `physics` set. Module, worker, buffers: [ENGINE.md](engine/physics.md#physics);
cooked colliders: [COMPILER.md](COMPILER.md); SDK: [SDK.md](SDK.md).

```js
const world = createWorld('view', { physics: true }) // or world.physics.enabled = true
const floor = object.mesh(geometry.box(20, 1, 20), material.meshStandard({ physics: 'stone' }))
floor.physics = 'static'
const crate = object.mesh(geometry.box(1, 1, 1), material.meshStandard({ physics: 'wood' }))
crate.physics = 'dynamic'
crate.position.y = 5
world.scene.add(floor, crate)
crate.physics.on('contact', ({ other, impulse }) => console.log(other?.name, impulse))
```

Physics off: nothing fetched. First enable loads module and worker; earlier bodies are queued.
The physics is the `physics` module ([Modules](sdk/modules.md)): `enabled` is the page's word on it,
the same as `world.modules.set('physics', on)`, and `createWorld`'s `physics` writes it at creation.
A stronger word wins (the editor's: under its "off", `enabled = true` reads false and starts
nothing); `world.modules.clear('physics')` gives the word back to the weaker sources and the default,
off. Off, nothing runs; what was declared stays declared and is simulated again once it is back on.

Parts, one file per topic: read only the one you need.

- [World](physics/world.md): Switching physics on, the `world.physics` members and options, live options, the per-step callback, water. Read to configure or drive the simulation of a world.
- [Bodies, collision channels, overlap queries and joints](physics/bodies-channels-and-joints.md): A mesh's `physics` options and shapes, the 64 collision channels and their responses, overlap queries, the joint kinds and their options. Read to make a body collide, sense or hold another.
- [Vehicles](physics/vehicles.md): Cars, motorcycles and tracked bodies on wheels: wheels, engine, steering, suspension, controls. Read to build or tune a vehicle.
- [Ragdolls](physics/ragdolls-make-and-members.md): `ragdoll.make` with its first example, then the members `mode`, `strength`, `hold`, `parts[i]`, `part`, `below` and `hit`. Read first for ragdolls.
- [Ragdolls: members `shot`, `lookAt`, `weapon`, `aim`, `grab`, `release`, `gripping`](physics/ragdolls-members-shot-to-gripping.md): The members of a ragdoll that shoot, look, hold a weapon, aim, grab and release.
- [Ragdolls: members from `damping` to `demoted`](physics/ragdolls-members-damping-to-demoted.md): The members `damping`, `tuning`, the resets, `measures`, `fall`, `recover`, `reflexes`, `getUpClips`, `fallen`, `settled`, `on`, `demoted`.
- [Ragdolls: members `perform`, `show`, `act`, `acting`, `is`, `setAsset`, `dispose`](physics/ragdolls-members-behaviours-and-acts.md): The members that run a behaviour or an act, say what a ragdoll is doing, swap its asset and let it go.
- [Ragdolls: pose, drive and reflexes](physics/ragdolls-pose-drive-and-reflexes.md): How bones are posed, how kinematic parts follow the clip, and the controller's control laws (the reflexes). Read to understand or tune what keeps a ragdoll balanced.
- [Ragdolls: acts, landing, feet and hands](physics/ragdolls-acts-landing-feet-and-hands.md): A trained landing, on its feet, under its feet, by its hands. Read for the acts of standing, walking on, landing from and hanging by a ragdoll.
- [Ragdolls: acts with objects, walls, the ground and other bodies](physics/ragdolls-acts-objects-walls-ground-bodies.md): With an object in its hands, by a wall, on the ground, with another body.
- [Ragdolls: media, vehicles, tuning, joint limits and breaking](physics/ragdolls-media-vehicles-tuning-and-breaking.md): In a medium, in a vehicle, the tuning, objects on parts, a part's own pose, bodies that are no person, joint limits, fracture, torn-off limbs.
- [Ragdolls: collisions, bullets, level of detail and tools](physics/ragdolls-collisions-budget-and-tools.md): Collisions while it lives, bullets, bumps, a leg swept, level of detail, guides, `check`, `refit`, editor simulation, `RAGDOLL_SCHEMA`, the catalogue.
- [Soft bodies, budgets, compiled models, exact raycast and the character](physics/soft-bodies-budgets-models-and-character.md): Cloth, rope and volume bodies; stillness beyond the simulation range; `world.budget.physics`; how compiled models collide; the exact raycast; the character and its movement modes.
