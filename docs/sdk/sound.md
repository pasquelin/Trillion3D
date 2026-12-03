# Sound

A world hears its scene through its listener (`world.listener`): sounds placed on nodes
(`object.sound`), placed by the engine at each drawn frame round the listener's camera or node, faded
by their attenuation, muffled by what stands between them and the listener, mixed by their class and
the audio volumes they stand in, and held, paced and sought on the world's sound clock. It is an audio engine on the Web Audio API.

**Nothing of it runs before a world plays a sound.** The listener and the two node classes are all
the CDN core holds; the audio family (`modules/audio/audioCode.ts`) is a chunk of its own, fetched
by the first sound a world plays, asked at once with the page's audio (`api/pageAudioCode.ts`, one
round trip for both), a small chunk of its own too, which makes the page's one `AudioContext` and is all the first file `loader.sound`
decodes fetches. A browser holds that context until the page is first touched: the engine resumes
it at the first gesture the browser counts — a key, a mouse press, a touch's release —, listening
until it really runs, and the sounds asked before then start from where they were asked.
A world whose sounds do not play runs no hook at its frames.

**The `audio` module.** A world's sound is its `audio` module ([Modules](modules.md)), on by
default. `world.modules.set('audio', false)` silences the world as a headless world is silent:
each sound playing is kept as a start where it stands (`playing` stays true, `time` reads where
it stood), at its level, a fade under way going on to its level once back on, every voice
stops, the world lets go of its sound, and the page's `AudioContext` is closed once what stopped
faded out, where no other world's sound holds it and no file is being decoded on it; while off
nothing is fetched or made, the sounds,
volumes and listener's fields stay as written, and a sound asked to play holds its start
(`playing` reads true, `time` its offset). Back on, the scene's sounds are heard as if each
entered the world then: what played at the switch goes on from where it stood — an `autoplay`
sound too, not from its beginning —, one asked to play while off starts where it was asked, one
to autoplay that never played starts; what had ended stays ended. A sequence's audio section
playing across the switch is heard again where its head stands. The sound clock
(`world.listener.time`, `sound.clock`) reads where it stood while off and goes on from there,
never back to 0. A world disposed leaves the page's context open, and `loader.sound` makes one
where none is open. A context made when the audio comes back outside a person's gesture — a word
written from a timer, a network answer — may start suspended, as the page's first one does: it
is heard from the next gesture, the sounds asked meanwhile starting from where they were asked.

```js
const hum = await loader.sound('generator-hum.ogg');
const generator = object.sound(hum, { loop: true, attenuation: { radius: 2, falloffDistance: 30 } });
machine.add(generator); // plays as soon as `machine` is in the scene (`autoplay`)
world.listener.node = hero.getObjectByName('head'); // heard from the head, not the camera
```

## The listener

| Field | Default | What it does |
| - | - | - |
| `node` | `null`, the camera | the node whose place and turn the sounds are heard from; its `-z` ahead, `+y` up |
| `volume` | 1 | the level of everything the world plays |
| `paused` | `false` | holds every sound where it stands in its buffer (`ui` sounds play on): the sounds alone, the game's pause being `world.clock.paused` |
| `timeScale` | 1 | the pace and pitch of every sound but the `ui` ones; 0 stands still like `paused` |
| `maxVoices` | 32 | sounds played at once; the quietest of the lowest priority past it are held virtual |
| `occlusionTraces` | 8 | occlusion traces asked a frame at most |
| `hrtf` | `false` | places the sounds by the head's response (finer, dearer) instead of equal power |
| `time` | 0 | the world's sound clock, seconds (read only) |

`mixClass(name, { volume, pitch, fadeTime })` mixes every sound whose `soundClass` is `name`: its
level eased over `fadeTime` seconds, its pitch at once. A field of the listener or a number of a mix
written a value it does not take — a number not finite or below 0, a switch not `true` or `false` —
is refused with a `TypeError` naming it (`world.listener.volume must be a finite number of at least
0, not -1.`), written typed or by name (`fields()`, which publishes the same bounds). A breaking
change: a number was refused with a `RangeError` before the world's clock came (#1286), and a
switch was not checked. `trace(from, to)` is the line-of-sight query ([Occlusion](#occlusion)). Two worlds
of a page mix apart: each has its own master, buses and reverbs, and its own listener; they meet at
the speakers. A sound plays in the world it stands in: one moved to another before its start was
played plays there alone.

## Sounds

`object.sound(buffer, options)` makes a `Sound`, a node: added under any node it stands where that
node stands, and the engine places it at each drawn frame where its node or the listener moved, the
page copying nothing. Taken off the scene it stops — a start it held while its world played
nothing, its audio module off or the world headless, dropped too —; destroyed, it lets everything
go.

| Field | Default | What it does |
| - | - | - |
| `buffer` | the one given | the samples; set while playing, it starts again from the new ones' start |
| `autoplay` | `true` | starts as soon as it enters a world |
| `loop` | `false` | plays again from its start once at its end |
| `volume` | 1 | the level's multiplier |
| `pitch` | 1 | the speed's and pitch's multiplier, 0 or more, heard between 0.125 and 4 |
| `paused` | `false` | holds it where it stands, to go on from there |
| `ui` | `false` | plays through the world's pause, at the world's pace whatever its `timeScale` |
| `priority` | 1 | how much it matters when the voices run out, 0 to 100 |
| `doppler` | 0 | how strongly its pitch follows its speed and the listener's (1: the air's) |
| `soundClass` | `''` | the class it is mixed by (`listener.mixClass`) |
| `occlusionInterval` | 0.1 | seconds between two occlusion traces |
| `attenuation` | `{}`, every default | `SoundAttenuation`; `null` hears it in the middle of the head, at its level |
| `concurrency` | `null` | `SoundConcurrency`: the group it plays in |

A number that is not finite, or out of its field's range (`volume`, `pitch`, `doppler` and
`occlusionInterval` 0 or more, `priority` 0 to 100), is refused by its name, at the write or in the
options: the voice never reads it. So is the `level` `fadeIn` and `adjustVolume` take (0 or more,
`sound.level`), at the call, a start held for later included.

`play(offset = 0)`, `stop()`, `seek(offset)`, `fadeIn(seconds, level = 1, offset = 0)`,
`fadeOut(seconds, level = 0)` (then stopped), `adjustVolume(seconds, level)` (playing on);
`playing` and `time` (seconds into the buffer, a loop's wrapped) are read only. A start asked out of
every world waits for one: the sound plays once it enters. A start held — out of a world, or while
the world's audio module is off — takes `adjustVolume`: it starts at the level its own fade starts
from, brought to the new level over the seconds asked. A field written — `volume`, `pitch`,
`paused`, `loop`, `soundClass`, `attenuation` — is heard at once, with no frame drawn; a field of the
attenuation object written in place is heard at the next frame that moves the sound or the
listener: write a whole object to hear it now.

`loader.sound(url)` fetches and decodes an audio file (WAV, Ogg, MP3: what the browser reads) on the
page's one context.

## Attenuation

`SoundAttenuation` holds the attenuation settings in metres, degrees, seconds and
hertz, every field optional:

- **Volume**: `attenuate`, `shape` (`sphere`, `capsule` along the node's `+y`, `box` along its axes,
  `cone` toward its `-z`, with `coneAngle`, `coneFalloffAngle`, `coneOffset`, `coneSphereRadius`,
  `coneSphereFalloff`), `radius`, `halfHeight`, `extent`, `falloffDistance` and `curve` (`linear`,
  `logarithmic`, `inverse`, `logReverse`, `naturalSound` with `dbAtMax` and `falloffMode`,
  `pointSource` — the inverse distance law from the edge, `radius / (radius + d)`, full inside the
  shape, faded to silence over the falloff's last tenth, a straight line along a cone's angle —, `custom` with `customCurve`); a box is silent past its falloff
  whatever its curve.
- **Spatialization**: `spatialize`; a Web Audio panner places the sound in the listener's frame, its
  own distance model off (the level is worked out above). A sound not spatialized stands in the
  listener's zone: no audio volume's walls muffle it.
- **Air absorption**: `airAbsorption`, a low-pass closing from `lpfFrequencyAtMin` to
  `lpfFrequencyAtMax` between `lpfDistanceMin` and `lpfDistanceMax` past the shape's first extent, in
  a line or on the log scale (`logFrequencyScaling`).
- **Occlusion**: `occlusion`, `occlusionVolume`, `occlusionLowPass`, `occlusionInterpolation`.
- **Reverb send**: `reverbSend`, from `reverbWetLevelMin` to `reverbWetLevelMax` between
  `reverbDistanceMin` and `reverbDistanceMax`.
- **Listener focus**: `focus`, in focus within `focusAzimuth` of the listener's forward, out of it
  past `nonFocusAzimuth`: `focusVolume`/`nonFocusVolume`, `focusDistanceScale`/`nonFocusDistanceScale`,
  `focusPriorityScale`/`nonFocusPriorityScale`, each pair mixed by how far out of focus the sound
  stands, a sound in focus included.

A sound with a Doppler intensity (`doppler`) takes a Doppler shift: its pitch times
`1 / (1 - v / 330)`, `v` its speed toward the listener less the listener's away, both read from where
they stood at the frame before — a field written between two frames leaves them to the next —; back
at its own pitch once neither moves.

## The clock, the pause and a sequence

A sound's time is kept on the audio clock — its offset into the buffer, moving at its rate while it
plays —, never on the frames: a pause, a seek, a voice given back resume it on the sample it left.
No stop, pause, steal or seek steps the wave: a source let go is eased out over a few milliseconds
before it stops (a stop fade of 512 frames), one started inside its buffer eased in, a
seek crossing from the one to the other. A fade asked during another starts where that one stands;
a sound whose buffer or placing changes is made again in place, keeping its group's slot and its
fade, and a loop switched off goes on from where it stands to its end.
The world's clock (`world.clock`, [Loop](loop.md)) holds every sound of the world but the `ui` ones
while `paused`, and paces them and their pitch by its `timeDilation` (0.5: slow motion, an octave
down). `world.listener.paused` and `timeScale` do the same for the sounds alone, the listener's pace
multiplying the clock's; `time` is the world's sound clock, the audio hardware's seconds since the
world's first sound, times both paces, still while either is paused — a pause or a pace set before
that first sound included.

**A sequence player track drives a `Sound` as its voice**, made with `autoplay: false` on the node the track
binds (or on the scene with `attenuation: null` for a 2D sound):

| Track does | Call | What the engine does |
| - | - | - |
| the head enters the section | `sound.play(offset)` | starts `offset` seconds into the buffer now |
| the head jumps (a seek, a loop) | `sound.seek(offset)` | restarts its source exactly at `offset`, now |
| the head leaves the section | `sound.stop()` | stops it |
| each frame | `sound.volume = v`, `sound.pitch = p` | written to its nodes only where they changed; no allocation |
| desync check | `sound.clock` | the world's sound clock now: the head's seconds since the last play or seek against the clock's, re-sought past half a second |
| the game pauses or slows | `world.clock.paused`, `world.clock.timeDilation` | every sound held or paced, the track's included, its head with them |

A `Sound` thus satisfies `{ play(offset): void; stop(): void; seek(offset): void; volume: number; pitch: number; readonly clock: number }`
with no adapter. Its `time` runs at its pitch — the track's pitch curve, its class's, the pace and
the Doppler shift all counted —, so the track measures the drift on the clock instead: a pitch never reads as a drift, a stalled clock does.

## Occlusion

A sound whose attenuation asks `occlusion` is traced every `occlusionInterval` seconds from its place
to the listener's, ignoring the node it hangs on (its owner) — on the
physics, the nearest body at that node or above it, a sound on a part of a car passing through the
car's body —: at most
`listener.occlusionTraces` traces a frame, the sounds due taken in turn from where the last frame
stopped, and only those audible or occluded. A trace answers a frame or so later: its first answer is
heard at once, a change after it eased over `occlusionInterpolation`.

`world.listener.trace(from, to)` is the query the sounds ask, open to the page: what first blocks the
line, `{ object, distance }`, or `null` when clear. It fetches nothing of the sound — no audio family,
no context —, and a line its world was disposed before answering, or asked after, is refused by name
(`listener.trace: the world was disposed…`). Every line asked in one tick goes in one batch:

- **the physics running**: one scene query of the physics' worker for all of them, on the visibility
  channel, every channel blocked — a body that overlaps or ignores visibility (a pane of glass, a
  hedge set so) lets the line through, a body that blocks it stops it;
- **otherwise**: the engine's ray query on what the world draws (`Engine.castRay`, every ray of a tick
  in one dispatch), where a blended, transmissive or cut-out surface lets the line through (the next
  cast starts past it, four surfaces at most) and any other stops it.

## Concurrency and voices

Sounds carrying one `SoundConcurrency` object form a group: `maxCount` (16) play at once, `rule`
(`stopFarthestThenOldest`; `preventNew`, `stopOldest`, `stopFarthestThenPreventNew`,
`stopLowestPriority`, `stopQuietest`, `stopLowestPriorityThenPreventNew`) names who gives way,
`limitToOwner` counts per node the sounds hang on, `retriggerTime` refuses a start too soon after the
group's last start on the page's context — one made again as the audio module starts again counts
none of the closed one's starts, and a sound that played across the module's stop goes on, no new
start of its group (it still counts in `maxCount`). Past `listener.maxVoices`, and whenever a sound is out of earshot,
the sounds of lowest priority times loudness are held virtual: their source stops, their time runs on, and they come back
where they would be once they rank again.

## Audio volumes

`object.audioVolume(reverb, zone)` makes an `AudioVolume`: a unit cube centred on its node, stretched
by its scale. Where volumes overlap, the enabled one of highest `priority` holds a point.

- **Its walls** (`SoundAmbientZone`): the listener inside hears the sounds
  outside at `exteriorVolume` through `exteriorLPF`; outside, it hears the sounds inside at
  `interiorVolume` (times its own volume's exterior) through `interiorLPF`; each eased over its time.
- **Its reverb** (`SoundReverb`), heard while the listener stands in it, brought in and out over its
  `fadeTime`: early reflections — a feedback delay network of four lines whose lengths the engine
  takes from the volume's own box (its three sizes and their mean over the speed of sound), mixed by a
  Householder matrix, each through a low-pass of `gainHF`, `reflectionsDelay` after the direct sound,
  at `reflectionsGain` — then the late tail, a convolution with an impulse response drawn from
  `decayTime`, `decayHFRatio`, `density`, `diffusion` and `airAbsorptionGainHF`, `lateDelay` later, at
  `lateGain`; all at `gain`, mixed at `volume`. A resized volume's early lines follow its size. The
  tail is drawn off the frame, a millisecond of a task at a time — the early reflections play
  meanwhile —, and shared by every volume of equal settings; a field edited in place draws another.

## Vehicle sounds

A vehicle of the physics (`vehicle.car`, `vehicle.motorcycle`, `vehicle.tracked`) is heard without a
file or a line of the page: the vehicle sounds module (`vehicleSounds`, on by default) hangs its
sounds under its body at its first tick and writes them after each — its engine by its
revolutions and its load (its firing note `rpm / 60 × cylinders × 2 / strokes`), its limiter's cut,
its tyres' squeal from the slide its marks are laid from, their roll by its speed and its ground,
its body's knocks by how much a blow changed its speed. They play as any sound: placed on the
vehicle, faded by the inverse distance law, shifted by the Doppler effect, held while the audio
module is off ([engine/vehicle-sounds.md](../engine/vehicle-sounds.md)).

```js
const car = vehicle.car(body, { wheels, sound: { cylinders: 6, timbre: 0.7 } })
world.vehicleSounds = { vehicleSoundsEngineVolume: 0.8, vehicleSoundsDistance: 300 }
world.listener.mixClass('vehicle', { volume: 0.2, fadeTime: 0.5 }) // a menu over the race
car.set({ sound: { enabled: false } }) // this one silent
world.modules.set('vehicleSounds', false) // every vehicle silent
```

- `VehicleSoundOptions` (`vehicle.set({ sound })`, live): `enabled` (true), `cylinders` (`null`:
  the car's V8, 8; the motorcycle's four, 4; the tank's gas turbine, 0), `strokes` (4), `timbre`
  (0.5, a muffled exhaust at 0, an open one at 1), `volume` (1).
- `world.vehicleSounds`: `vehicleSoundsEngineVolume`, `vehicleSoundsTyreVolume`,
  `vehicleSoundsImpactVolume` (1 each; their overall level is the class `vehicle`'s,
  `world.listener.mixClass`), `vehicleSoundsImpactMinSpeed`
  (0.15 m/s), `vehicleSoundsImpactFullSpeed` (15.6 m/s), `vehicleSoundsDistance` (240 m),
  `vehicleSoundsDoppler` (1).
- Its sounds are nodes named `vehicle-engine`, `vehicle-engine-off-load`, `vehicle-tyre-squeal`,
  `vehicle-tyre-roll`, `vehicle-tyre-roll-loose` and `vehicle-knock`, of the class `vehicle`.

## Costs

The audio pass runs after each drawn frame and allocates nothing but its occlusion traces: one world
version read per playing sound; a sound heard again only where its node, the listener or a volume
moved; the voices ranked only where one was heard. A world that draws no frame runs nothing; a still
frame writes no parameter. Measured in Node on a fake context whose clock runs with the frames
(`bench/perf/browser/audio-frame.perf.ts`, 64 sounds, the median over the same frame of a twin world
with none, four runs): a still frame 7 µs (6.7 to 7.8), every sound moved 47 µs (46 to 50), the
listener moved 46 µs (45 to 46), the listener moved with every sound occluded and 8 traces a frame
47 µs (46 to 54) — under 0.8 µs a sound heard again. A browser's audio
parameters cost more to write than the fake's: the writes are made only where a value changed.
The Web Audio graph is a source and its gain, three gains, a filter and a panner a playing sound,
made at its start; a sound held (paused, or virtual past `maxVoices` or out of earshot) runs no source. A reverb
is made the first time the listener stands in its volume, and cut off the sends once it faded out:
the audio thread runs the reverb of the volume the listener stands in, and the one fading out.

## Left out

Sound cues and procedural sound graphs, submixes and effect chains, sound mixes beyond a
class's level and pitch, the non-spatialized radius and stereo spread, the high-pass of the air
absorption and its custom curves, the priority attenuation, the concurrency's volume scaling, a
listener attenuation override, an occlusion amount from several hits, an ambience of its own (a
bed drawn or zoned, one-shots scattered about the listener), and sources other than buffers —
decoded, or drawn by the engine for the vehicles — (an oscillator, a media element) are not built. A buffer is decoded whole: a long music file
takes its full size in memory.
