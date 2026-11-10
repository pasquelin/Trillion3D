# Particles

A pool is a ring of slots on the GPU; the processor counts births and time, never a particle. One
compute pass steps the pools (`particles/gpu/webgpuParticles.ts`): each pool's live window — its
workgroups the dispatch its last `bound` wrote, read by the GPU —, then each pool's births, then each
pool's `bound`, which folds both into the window the draw reads its indirect arguments from. A birth
is drawn on the GPU (`particles/gpu/spawnWgsl.ts`): the engine's integer hash (`mixWord`) of its
birth number and the pool's seed gives every draw — its place in the shape (a mesh's triangle picked
by area through an alias table, `meshShape.ts`), its cone and outward speed, its lifetime and look —,
and a moving emitter's births are spread along the way it went, each moving what is left of the
step. A live particle then moves exactly under its acceleration and, where its emitter has one, a
linear drag toward the wind's velocity (the exponential integrated in closed form), the curl of three
gradient noises, an attractor's pull, a vortex's turn and pull, its speed over life, and dies in a
kill volume (`particles/gpu/forcesWgsl.ts`).

The processor counts what the page asks of a pool — bursts, the world's time times the pool's
`timeScale`, time asked ahead (`advance`, `warmup`), restarts — and the renderer turns it into the
image's steps (`particles/gpu/poolStep.ts`): the rate's births counted at each, one step a frame, or
as many steps of a fifteenth as time asked ahead needs (64 an image at most, Niagara's seek spread
over images), the seconds that leave nothing alive skipped and their births numbered without a step.
The ring's slots, birth numbers and clock are the renderer's: a restart numbers the births from 0
again and empties the pool's window by the queue, so a restart and an advance replay the same
effect. Every step's words are a slot of one uniform buffer written once an image, read at dynamic
offsets (`stepSlots.ts`); the steps go round after round in the one pass (`stepEncode.ts`). A paused
pool is drawn as it stands and neither steps nor keeps the image from being held.

Before its steps a pool is culled against the image's main view, as Niagara's scalability culls a
system (`particles/gpu/poolCull.ts`): past its `cull.distance` from the eye, or its sphere of
`cull.radius` out of the frustum's planes for `cull.outsideView` seconds of the world's clock.
Culled, its rate spawns nothing (the ring's share), and its reaction clears it, lets its particles
live out, or holds its clock; else it spawns its share of the rate at the world's effects quality
(`particles/gpu/qualityShare.ts`, Niagara's spawn count scale by quality level), the level the world
writes on each pool at its frames (`ParticlePool.effects`), the shares checked at the image so the
core adds nothing for them. A pool the page counts (`handle.alive`) is counted after the image's
rounds, one dispatch over its live window adding into its word of one counts buffer
(`particles/gpu/poolCount.ts`), cleared ahead of the pass and copied after it into a staging buffer
of the engine's readback ring, mapped once the image is submitted: no image waits, and a count
taken before a restart is dropped.

A pool with a `collision` collides with the image's opaque depth as Unreal's GPU particles do
(`particles/gpu/collisionWgsl.ts`, `ParticleSimulationShader.usf`'s `CollideWithDepthBuffer`). The
step runs once the opaque scene is drawn, before the transparents; its program binds the depth in a
second group, and its words carry the view's clip matrix from the pool's frame and its inverse
(`poolClip`, the draw's). The depth is read one radius ahead along the move, compared along the view
within `depthBounds`, as are its right and lower neighbours (a silhouette's edge is no plane, the sky
lies past every bound); the plane through the three points, facing the view, is met by the sphere
within the step as Unreal solves it — times of the front and back of the sphere —, the velocity
reflected at the restitution and the friction, the particle moved to the contact then on, killed
there for `'kill'`; one crossing from behind dies. Until an image has a depth, the pool waits.

The step and the draw are compiled for the modules an emitter uses (`particles/gpu/moduleSet.ts`),
once a set of modules, every emitter of that set sharing them: a module no emitter uses is in no
program. A pool's modules are written once a change (`particles/gpu/poolModules.ts`): their words, the
curves baked into one table of 128 samples (`curveTable.ts`, as Niagara bakes its curves), a mesh's
triangles; an image writes the step's words alone, and makes nothing.

One instanced draw a pool puts its particles over the lit image after the transparents
(`particles/gpu/webgpuParticleDraw.ts`), or over the display colour of an image drawn without the
visibility buffer; it fades each disc on the opaque depth, never hard-edged: by the difference of the
two depths along the view, over the pool's `softness`. A disc lies across the view, its axes the
camera's right and up, and turns by its rotation and spin; its size and colour are its own at birth,
multiplied by their curves over its life, or its colour by the pool's `fade`. A flipbook's sprite
shows a frame of its picture's grid (`particles/gpu/flipbookWgsl.ts`, Niagara's sub-image index):
from its share of its life, its age times a rate, or a draw at birth — its birth number the last the
ring's slots took before the pool's next (`draw.born`), hashed with the seed as its newborn was —,
blended into the next frame where it says so; the texel's colour multiplies the particle's and its
opacity takes the disc's place. One texture a picture, its mip levels drawn by passes of their own
ahead of the draw's the first time, every pool of it binding it (`particles/gpu/pictures.ts`). The
pools draw by their sort priority, the lower first, then far to near by their origin, those alike
as they came (`particles/drawOrder.ts`, as Unreal orders its translucent primitives by their sort
priority then their distance): a merge sort through lists kept from image to image.

A sorted pool (`particles/gpu/poolSort.ts`, as Niagara's `NiagaraSortKeyGen.usf` keys a GPU
emitter) is sorted at every image it draws, stepped or not, after the image's steps, its words a slot
of the step slots — the eye and the view's axis turned into the pool's frame, its capacity: one
dispatch over its live window folds its keys' range — the depth along the view or the distance from
the eye, 0 behind it —, a workgroup's least and most through its memory, then the engine's pool sort
(`gpu/sort/sortWgsl.ts`, `particles/gpu/depthSortWgsl.ts`) ranks each live slot by its key's share
of the range in 1,024 steps and lists them, the farthest first, a rank's slots in slot order, the
dead never. The total is the draw's instances, the slots the particles it reads; the places empty the
range for the next image. A ribbon (`particles/gpu/ribbonWgsl.ts`, Niagara's ribbon renderer) is
ordered the same way by birth, no range taken: the slots from the ring's next on were born a turn
before those under it, so rank higher; its list's head is two vertices a particle and one instance.
Its vertex stage reads vertex `v` as side `v & 1` of the list's particle `v / 2`, the band across the
line from the particle before it to the one after and the view's axis, its half width the particle's
size; a picture's U runs along it by segment from the newest or by age, its V across. A mesh a
particle (`particles/gpu/meshDrawWgsl.ts`, `meshDraw.ts`, Niagara's mesh renderer) is one instanced
draw of the mesh's corners, three a triangle, read by the vertex index from a table uploaded once a
mesh: its window's head — and its sorted list's — holds those corners for a disc's four, so the draw
takes its window as instances with no dispatch of its own. Each corner is scaled by the particle's
size, its height by its aspect, and turned: about an axis its birth number draws by its rotation and
spin, or from x onto its velocity then about it; its triangles a list, the faces turned away culled.
A world-space pool is drawn from its anchor, a local-space pool from its emitter's place and turn
now, the view's axes and clip plane turned into its frame.
