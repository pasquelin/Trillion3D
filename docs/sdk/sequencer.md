# Sequencer and cine camera

Unreal's Level Sequence, its player and its Cine Camera, fetched with the `cinematics` family on
first use: a page that plays no sequence downloads none of it, and the CDN core holds only the hook
a world's frame moves a playing sequence by. A world moves its sequences while its `animation`
module and that module's part `cinematics` run ([Modules](modules.md)):
`world.modules.set('animation', { cinematics: false })` holds each where its head stands, and
switched back on it goes on from there. `animation.sequence`, `animation.curve` and `camera.cine`
name no world, so they are made and fetched whatever a world says.

```ts
const sequence = await animation.sequence(world.scene, {
  end: 6,
  tracks: [
    { kind: 'transform', target: door, rotation: { y: { keys: [{ time: 0, value: 0 }, { time: 2, value: 90 }] } } },
    { kind: 'bool', target: lamp, property: 'visible', channel: { keys: [{ time: 3, value: false }] } },
    { kind: 'number', target: lens, property: 'focusDistance', channel: { keys: [{ time: 0, value: 8 }, { time: 6, value: 2 }] } },
    { kind: 'event', keys: [{ time: 4, name: 'explode', payload: { power: 3 } }] },
    { kind: 'cameraCut', view: world, sections: [{ start: 0, end: 6, camera: lens }] },
  ],
})
sequence.onEvent((name, payload) => name === 'explode' && boom(payload))
sequence.play()
```

## Curves

A number track's `channel` is Unreal's `FMovieSceneDoubleChannel`, in seconds where Unreal counts
ticks. Each key (`CurveKey`) has its own `interpolation` — `'cubic'` (the default), `'linear'` or
`'constant'` — and a cubic key its tangents, in units per second: `tangentMode` `'auto'` (the
default: computed through its neighbours, flat at peaks, never overshooting, Unreal's
`Sequencer.AutoTangentNew` 2), `'smartAuto'`, `'user'` or `'break'`, with `arriveTangent` and
`leaveTangent`. `weightMode` (`'arrive'`, `'leave'`, `'both'`) gives a tangent's handle the length
`arriveWeight` or `leaveWeight`, as Unreal's weighted tangents, solved the way Unreal solves them
(Cardano's formula). A linear key before a cubic key is a cubic segment of its slope, as Unreal's
`Sequencer.LinearCubicInterpolation`. `preInfinity` and `postInfinity` (`'constant'` by default)
give the keys again a lap away (`'cycle'`), shifted by their rise each lap (`'cycleWithOffset'`),
run backwards every other lap (`'oscillate'`), the line through the end (`'linear'`), or nothing
(`'none'`); `defaultValue` is the value of a channel with no key.

`animation.curve(spec)` makes a curve on its own: `curve.evaluate(time)` is its value (`null` where
it gives none) and `curve.keys` its keys with the tangents its auto keys computed, what an editor
draws.

## Tracks

| `kind` | Writes | Unreal |
| - | - | - |
| `number` | `target` at the dotted `property` (`'intensity'`, `'material.opacity'`), from `channel` | Float, Double |
| `bool`, `enum` | a value held from key to key (`StepSpec`); an enum only its `values` | Bool, Byte, Enum |
| `color` | a colour's `r`, `g`, `b` curves, a component without one kept | Color |
| `transform` | a node's `position`, `rotation` (degrees) and `scale`, three curves each | 3D Transform |
| `event` | `keys` told once each time the head sweeps over them, `repeaters` at every frame within them; `fireForwards`, `fireBackwards` | Event |
| `audio` | `sections`, each a `voice` (an engine `Sound`, `autoplay: false`) started where the head stands in it, sought after a jump or past half a second of drift, silent outside it, paused or backwards; `volume` and `pitch` curves, `easeIn`, `easeOut` | Audio |
| `animation` | `sections` of clips on a model's `mixer`, each an action held still on `layer` (100) over the model's own animation: `startOffset`, `endOffset`, `firstLoopStartOffset`, `playRate`, `reverse`, `loop`, `easeIn`, `easeOut`, `weight` | Skeletal Animation |
| `cameraCut` | the shot under the head lent to `view` (`world.camera`), its own camera between shots | Camera Cut |
| `particles` | an `effect` (`world.particles.add`) cleared before `start`, started from its beginning there, past `end` stopped (`endBehavior` `'inactive'`), cleared (`'clear'`) or left (`'none'`); its age on the world's time (`ageUpdate` `'tick'`) or set by the head (`'desiredAge'`: paused, stepped to the head, restarted on a jump back, so a scrub replays it; emptied under it — the page's `restart`, its pool woken, the particles module started again —, stepped back to the head's age) | Niagara System |

A property track writes only a value that changed. `completion` is what a track leaves once the
sequence stops or ends: `'restore'` (the default, Unreal's project default) gives back what it found
before its first write — an animation track gives the model its own animation, a camera cut the
view its own camera —, `'keep'` the last frame. A track whose target, path, key or section the
engine cannot play — a number track on a property holding no number, a boolean track on one holding
no boolean, a transform of no node, keys or sections missing — is refused when the sequence is made
(`INVALID_SEQUENCE`, naming it).

## Playing

The world under whose scene `root` hangs moves a playing sequence by its own frame's seconds, on its
fixed step where it has one, before its clips advance, so an animation track's pose is drawn in the
same frame; a page leading its own loop calls `sequence.update(seconds)`. `play()`, `playReverse()`,
`pause()` and `stop()` (the head back at its start, every track completed, the last first) drive
it; `seek(time)` writes a frame and tells no event, `playTo(time)` tells each event it passes. Each
of them but a pause asks its world a frame, which draws on demand. An event on the head where
playing starts is told when the head is new there — the first play, after a seek, a stop or a
rewind from an end, as Unreal's position reset by a jump —, not on from a pause or a `playTo`,
which told it already. `playRate`, `loopCount` (−1 forever) and `pauseAtEnd` are Unreal's playback
settings; `onEvent`, `onLoop` and `onFinished` hear it. A paused sequence evaluates nothing.

A frame reads each channel from the key it last stood at and allocates nothing of its own (what a
write reaches — a node's transform tree, an `Euler`'s angles — costs what it costs any page write):
200 tracks (120 curves, 30 transforms of nine curves, 20 booleans, 10 enums, 10 colours, 10 event
tracks) cost 33 µs a frame on the engine's nodes, 22 µs on nodes heard by nobody, 43 µs for a jump
(`bench/perf/core/sequence.perf.ts`).

## Cine camera

`await camera.cine(options)` is a perspective camera with a lens and a film, Unreal's Cine Camera:
`focalLength` (35 mm), `aperture` (f/2.8), `focusDistance` (1000 m), `sensorWidth` and
`sensorHeight` (23.76 × 13.365 mm, Unreal's 16:9 Digital Film), the lens' `minFocalLength`,
`maxFocalLength`, `minFStop`, `maxFStop` and `minimumFocusDistance` (mm), `squeezeFactor`,
`bladeCount` and `cropAspectRatio`. Every field is a property a number track animates; a write holds
the current values within the lens' limits and sets `fov` to the cropped film's height through the
lens (a `fov` written sets the focal length that gives it). Its `depthOfField` pass, when it has one,
takes the lens as Unreal's `UpdateCameraLens` hands it: aperture, widest aperture, blades, focus,
sensor width and squeeze; `focusMethod` `'disable'` turns the pass off, `'doNotOverride'` leaves it.
Its `aspect` is the film's shape, as Unreal's `RecalcDerivedData` sets it: `cropAspectRatio` where
above 0, else the film's width, desqueezed, over its height (`croppedAspectRatio`); and the picture
keeps that shape by default (`constrainAspectRatio`, on, as Unreal's cine camera has it), black bars
around it. `{ constrainAspectRatio: false }` lets the picture take the canvas's shape, its height the
film's: a wider canvas shows more at the sides.

`SEQUENCE_SCHEMA` and `CINE_CAMERA_SCHEMA` (`trillion3d/llm`) list every field with its kind, default,
bounds and meaning, read from the tables the runtime plays by.
