# Particles: emitters spawning with the world's frames

`world.particles.add(spec)` makes an emitter over a particle pool, spawned, stepped and drawn
on the GPU with the translucent layers. Like an effect's emitter in Unreal's Niagara, it is a stack
of modules written as fields: it spawns `rate` particles a second plus any `burst` the page asks;
each newborn is drawn on the GPU — its place in the `shape`, its lifetime, speed and direction
inside a cone, its look — from a hash of its birth number and the `seed`, so one seed and one clock
give one effect and the processor never touches a particle. Every field can be changed while the
emitter lives, with no new pool: what a particle is born with, from the next particle on; the rest
at once. The pool's own follow Niagara, never a frame without the effect: another `capacity`
reallocates it in place at the next image, its newest live particles kept where they fit and the
ring going on where it stood; another `emitPerFrame` takes effect at once (one that was never set
follows the capacity); another `space` leaves every live particle where it stands, re-expressed in
the new frame by one dispatch. A capacity past what one of the device's storage bindings holds
refuses the pool by name (`PARTICLE_CAPACITY`), its particles kept, until one it binds is given. A
module left out costs no shader work: the GPU programs are compiled once per set of modules an
emitter uses, shared by the emitters of that set. The schema of every field, with its default and
bounds, is `PARTICLE_EMITTER_SCHEMA` (`trillion3d/llm`).

The particles are a module (`particles`, [Modules](../modules.md)), on by default: a page that
says nothing of it draws its emitters. `world.modules.set('particles', false)` switches them off:
an emitter added then is checked and returned, held declared — nothing steps, draws or is
fetched, `alive` reads 0 —, every emitter lets go of its particles and of all the GPU held for
them, and switched back on each starts again from its beginning, in the order added. A handle
counts the times it was emptied (`restarts`: its `restart`, its pool woken from a cull to clear,
the module started again); an effect a sequence drives by its desired age
(`ageUpdate: 'desiredAge'`) emptied so is stepped back to the playhead's age at the sequence's
next write, as after a jump.

```js
const fire = world.particles.add({
  capacity: 2000, // particles alive at most; a newer one replaces the oldest
  origin: [0, 0.2, 0], // the emitter's place in the world, metres
  rate: 120, // particles a second
  lifetime: [0.6, 1.2], // seconds, a number or [min, max]
  speed: [1, 2.5], // metres a second at birth, along the cone
  direction: [0, 1, 0], // the cone's axis
  spread: 0.35, // the cone's half angle, radians (0 to π)
  shape: { kind: 'disc', radius: 0.3 }, // born on a disc across the up axis
  acceleration: [0, 1.5, 0], // metres per second squared on every live particle
  blend: 'additive', // 'premultiplied' for smoke
  size: [0.1, 0.2], // half width, drawn from the range
  sizeOverLife: [{ at: 0, value: 0.5 }, { at: 1, value: 2 }], // grows
  colorOverLife: [
    { at: 0, color: [1, 0.8, 0.4, 1] },
    { at: 1, color: [0.3, 0.1, 0.05, 0] },
  ],
  curlNoise: { strength: 2, frequency: 1.5 }, // swirls
  seed: 3,
})
fire.update({ origin: actor.position }) // follows its actor, every image, no new pool
fire.update({ rate: 20, spread: 0.1 }) // from the next particle on
fire.update({ capacity: 4000, space: 'local' }) // its live particles kept, where they stand
fire.burst(200) // now, whatever the rate says
fire.update({ active: false }) // stops the rate; a burst still spawns
fire.dispose() // its particles go with it
```

A field is read when the emitter is made and at each `update`, a module's object and the arrays
in it as well — its `cull`, `wind`, `curlNoise`, `flipbook` or `qualityShare`, an `acceleration`
or a `fade`: one the page writes into after, with no `update`, changes nothing; `update` with it
again takes what it holds.

## The place and the frame

`origin` and `orientation` (a unit quaternion) are the emitter's place and turn — numbers in any
array, or an actor's `position` and `quaternion` as they are —; its shape, its cone and the places
of its forces turn with it. In `space: 'world'` (the default) particles stay
where they were born: a moving emitter's births of an image are spread along the way it went since
the world's previous frame, so a trail is continuous; `inheritVelocity` gives them a share of the
emitter's own velocity over that frame. A move made in a frame's hook (`world.beforeFrame`) is the
emitter's motion; one made between two frames — before the frame, or while the world idles — is a
jump, which spreads nothing and lends no velocity. In
`space: 'local'` they live in the emitter's frame and move and turn with it. A world-space pool's
positions are kept from where it was made, or last switched to world space, so a pool ten
kilometres out still moves by fractions of a millimetre. A switch of `space` while the emitter lives
keeps each live particle where it stands at the switch, in the world, and from then on in the new
space.

## Where and how a particle is born

| Field             | What it does                                                                    |
| ----------------- | ------------------------------------------------------------------------------- |
| `shape`           | `point`, `box` (`size`, `surface`), `sphere` (`radius`, `surface`), `cylinder` (`radius`, `height`, `surface`: its side), `disc` (`radius`, `innerRadius`: a ring), `mesh` (`positions`, `indices`: on its triangles, each by its area); `offset` moves any of them |
| `normalSpeed`     | metres a second along the shape's outward direction: a burst from a sphere, a shock ring from a disc |
| `inheritVelocity` | the share of the emitter's velocity a newborn takes                             |
| `size`, `aspect`  | half width, drawn from a range; half height over half width                    |
| `rotation`, `spin`| the turn at birth and the radians a second it turns by, each from a range      |
| `align`, `stretch`| `'camera'`: across the view; `'velocity'`: along its velocity as seen (Niagara's velocity-aligned sprite), lengthened by the way it goes across the view in `stretch` seconds — rain, sparks, tracers |
| `color`           | one colour, or two a newborn's is drawn between                                |

## Its picture

```js
const smoke = await createImageBitmap(blob, {
  premultiplyAlpha: 'none',
  colorSpaceConversion: 'none',
})
world.particles.add({
  capacity: 500,
  rate: 40,
  blend: 'premultiplied',
  flipbook: { image: smoke, grid: [8, 8], blend: true }, // 64 frames over each life
})
```

`flipbook` gives the sprites a picture cut into a `grid` of frames, read row after row from the top
left (Niagara's SubUV): the picture's colour multiplies the particle's, its opacity takes the round
disc's place. `mode: 'life'` (the default) plays its `frames` once over a particle's life, `'rate'`
at `rate` frames a second, round and round, `'random'` holds one drawn at birth; `startFrame`, a
range, starts each particle at another frame, drawn from its birth as the rest is; `blend` blends a
frame into the next. Pools of one picture share one texture and its mip levels; a pool is drawn once
its picture is on the device. A picture past the device's textures refuses its pool
(`PARTICLE_FLIPBOOK`).

## Its order

`sort: 'viewDepth'` draws a pool's particles the farthest first along the view, `'viewDistance'`
the farthest first from the eye (Niagara's sort mode): premultiplied smoke covers itself as it
should. Each image sorts the pool on the GPU, its live particles ranked in 1,024 steps between its
nearest and its farthest, for seven dispatches; `'none'`, the default, draws them as they lie in the
pool. Pools themselves are drawn far to near by their origin, unless their `sortPriority` says
otherwise (Unreal's translucency sort priority, as a fog sphere's): a pool of a lower priority
is drawn behind one of a higher wherever each stands — smoke of 0 under the fire of 1 it rises from
—, those of one priority far to near; 0 by default, any finite number. The pools of one effect — of
one place and one priority, which the distance cannot order — are drawn as Niagara draws a system's
renderers: by their `sortOrderHint`, the lower behind, then by their `emitterOrder`, their emitter's
rank in the effect, then in the order they were made; each 0 by default, any finite number, changed
live. A pool made again, or added while the effect plays, takes its place by them.

## A ribbon

```js
const trail = world.particles.add({
  capacity: 120,
  rate: 60,
  lifetime: 2,
  speed: 0,
  acceleration: [0, 0, 0],
  size: 0.15, // the band's half width
  ribbon: {}, // one band through the particles, the oldest to the newest
  colorOverLife: [
    { at: 0, color: [1, 0.6, 0.2, 1] },
    { at: 1, color: [1, 0.2, 0.1, 0] },
  ],
})
trail.update({ origin: sword.tip }) // its births spread along the way the tip went
```

`ribbon` draws the pool as one band through its live particles in birth order instead of sprites
(Niagara's ribbon renderer, facing the screen): each particle's size is the band's half width there,
its colour the band's, soft across. A flipbook's picture spans the band whole, V across it and U along
it: stretched once over its particles, the newest at U 0 (`uv: 'segments'`, the default), or each
particle at its share of its life (`'age'`), the picture then flowing with them. Each image orders the
ribbon on the GPU, six dispatches; its `sort` is not read.

## A mesh a particle

```js
world.particles.add({
  capacity: 200,
  speed: [3, 6],
  spread: 0.6,
  size: [0.05, 0.12], // metres a mesh unit
  rotation: [0, 6.28],
  spin: [-8, 8], // radians a second about an axis each one draws at its birth
  mesh: { positions: shard.positions, indices: shard.indices },
  collision: {},
}).burst(200)
```

`mesh` draws a mesh at each particle instead of a sprite (Niagara's mesh renderer): its triangles,
counterclockwise seen from outside, scaled by the particle's size — its height by its `aspect` —, in
the particle's colour, the faces turned away from the view not drawn. `facing: 'tumble'` (the
default) turns it by its rotation and spin about an axis its birth draws; `'velocity'` heads its x
axis along its velocity, turning it about that by them. A mesh takes no picture, and a `ribbon` draws
in its place. Refused by name: `PARTICLE_MESH`.

## Over its life

`colorOverLife`, `sizeOverLife`, `spinOverLife` and `speedOverLife` are curves: keys `{ at, value }`
(`{ at, color }` for the colour) at shares of the life from 0 at birth to 1 at death, linear between
them, held past the ends, each multiplying what the particle was born with. Without a colour curve,
`fade` is what the colour is multiplied by at death. The curves are baked into one table a change.

## Forces and ends

| Field        | What it does                                                                      |
| ------------ | --------------------------------------------------------------------------------- |
| `acceleration` | metres per second squared on every live particle, in the world; gravity by default |
| `drag`       | the share of its velocity a particle loses a second, exactly integrated          |
| `wind`       | air (`velocity`) the particles' velocity is pulled toward at its `resistance`     |
| `curlNoise`  | the curl of a noise (`strength`, `frequency`, `pan`, `seed`): eddies that never gather particles |
| `attractor`  | a point (`position`, in the emitter's frame) pulled toward at `strength` within `radius`, with a `falloff`; `killRadius` kills |
| `vortex`     | a whirl about an `axis` through `center` at `speed` radians a second, and a `pull` toward it |
| `killVolume` | a `box` or a `sphere` the particles die in, or outside of with `invert`          |

## Collisions

`collision` makes the particles meet the scene as Unreal's GPU particles do, against the depth of
the image: a particle heading into a surface the view sees — a sphere of its half width times
`radiusScale`, plus `radiusBias` metres — meets the plane the depth draws there. It `'bounce'`s off
it (the default), its speed across the plane times `restitution` (0.5), its speed along it less
`friction` (0); it `'stop'`s on it; or it dies, `'kill'`. A surface the view does not see — behind
another, past the image's edges, behind the eye — is not met, nor one more than `depthBounds` metres
(5) from the particle along the view, nor a silhouette's edge, nor the sky. A particle behind a surface
before its step and after it dies, as in Unreal's improved depth collision. An effect that collides waits for an image with a depth: one step an
image, the main view's.

```js
world.particles.add({
  capacity: 2000,
  rate: 300,
  speed: 6,
  collision: { restitution: 0.3, friction: 0.2 },
})
```

## Its clock

An effect runs on its own clock, as a Niagara component does. `paused: true` stops it — nothing is
born nor moves, its particles are drawn as they stand —; `timeScale` plays it slower or faster, its
births with it, and 0 stands it still as a pause does. `handle.advance(seconds)` steps it ahead at the next image, paused or not, in steps
of a fifteenth of a second (at most 64 an image, the rest at the next ones); time past what anything
lives is skipped, its births counted, so a long advance costs what the effect's last lifetime does.
`handle.restart()` empties it and starts its clock from 0, its births numbered from 0 again: with an
`advance`, a seek backward replays the same effect. `warmup` is stepped when the emitter is made and
at each restart: clouds and smoke formed from the first image. A sequence's `particles` track drives
the clock from its head (`docs/sdk/sequence-player.md`).

```js
const clouds = world.particles.add({ capacity: 4000, rate: 50, lifetime: 20, warmup: 20 })
clouds.update({ timeScale: 0.25 }) // slow motion
clouds.update({ paused: true }) // frozen, still drawn
clouds.restart() // from its beginning, warm-up again
clouds.advance(5) // five seconds on, at the next image
```

## Culled, and counted

`cull` is an effect's scalability, as Niagara's: past `distance` metres from the eye it is culled
at once; with a `radius` — the sphere its particles stay within, Niagara's fixed bounds — it is
culled once that sphere has been out of the view for `outsideView` seconds of the world (1 by
default; an effect made out of the view is culled at once). Culled, its rate spawns nothing, and it
reacts as `reaction` says: `'asleepAndClear'` (the default) clears its particles and gives its
pool's memory on the device back — a burst asked meanwhile spawns nothing —, and starts again,
warm-up included, once it passes (an effect culled from its first image takes none); `'asleep'` lets its particles live out; `'pause'` holds it as it
stands, drawn. A culled effect steps nothing and keeps no image from being held once its particles
are gone.

`qualityShare` is the share of its rate and bursts spawned at each level of the world's effects
quality (`world.quality`, its `effects` group), as Niagara's emitter scalability scales its spawn
count by quality level: `{ smooth: 0.25, balanced: 0.5 }` spawns a quarter of the rate on the
smoothest level, half on the next, all of it on `fine`, `max` and `cinematic`, which it leaves out.
A burst spawns its share too, rounded down, one particle at least, as Niagara's. The level is read
at each frame, so a quality the page or the benchmark changes takes from the next. A share that
names no level or is not a finite number of 0 or more refuses the pool at its next image
(`PARTICLE_QUALITY`, told to the diagnostic once).

`handle.alive` is its live particles at the GPU's last count, read back a few images late, never
waited for (Niagara's GPU instance count): 0 until the first count lands. Reading it once keeps its
pool counted as it steps; a pool nobody reads costs nothing.

```js
const smoke = world.particles.add({
  capacity: 3000,
  rate: 200,
  cull: { distance: 150, radius: 4, reaction: 'asleep' },
})
label.textContent = `${smoke.alive} particles`
```

## Refusals

A rate, spawn or module the contract refuses throws by name where the page wrote it, at `add` and
at `update`: `PARTICLE_RATE`, `PARTICLE_SPAWN`, `PARTICLE_DIRECTION`, `PARTICLE_SPREAD`,
`PARTICLE_BLEND`, `PARTICLE_SIZE`, `PARTICLE_COLOR`, `PARTICLE_PLACE`, `PARTICLE_LOOK`,
`PARTICLE_SHAPE`, `PARTICLE_FLIPBOOK`, `PARTICLE_MESH`, `PARTICLE_CURVE`, `PARTICLE_FORCE`, `PARTICLE_CULL`, `PARTICLE_COLLISION`,
`PARTICLE_TIME` (a time scale, a warm-up or an advance below 0 or not finite); a burst of anything
but a whole number of particles, 0 or more, `PARTICLE_BURST`; a pool out of bounds `PARTICLE_CAPACITY`,
`PARTICLE_EMISSION` or `PARTICLE_SPACE`; a pool the device cannot hold `PARTICLE_CAPACITY`; a
pool whose quality share is wrong `PARTICLE_QUALITY`, at its next image.
`capacity` below `rate * lifetime` makes the pool overwrite its oldest particles.
