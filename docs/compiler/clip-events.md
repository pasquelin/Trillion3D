# Clip events

A clip's events — Unreal's notifies — ride in its glTF animation's `extras`, the format's own place
for what a reader may ignore, as a list under `events`, each a name and a time in seconds of the
clip, and, for a window (Unreal's notify state, its `Duration`), how long it lasts:

```json
{
  "animations": [{
    "name": "walk",
    "samplers": [...],
    "channels": [...],
    "extras": {
      "events": [
        { "name": "foot_left", "time": 0.25 },
        { "name": "swing", "time": 0.5, "duration": 0.25 },
        { "name": "foot_right", "time": 0.75 }
      ]
    }
  }]
}
```

The compiler reads them into the scene tables, on the animation, by time — those of one time in the
file's order — (`"events"`, [Prepared scene
tables](../format/prepared-scene-tables.md#prepared-scene-tables),
`rust/compiler/tables/motion/events.rs`); the loader gives them to the clip the model plays
(`model.animations[i].events`, `Clip.events`), whose actions tell each one their time passes
(`action.onEvent(name, action)`, [Animation
graph](../sdk/animation-graph.md#animation-graph-fades-montages-and-root-motion)). A window's
`duration` is kept on the event (`ClipEvent.duration`), opened as a move of the clock overlaps it
and closed once a move leaves the clock outside it (`action.onEventEnd`, Unreal's `NotifyBegin` and
`NotifyEnd`, its diff of a frame's notify states); a duration of 0 is an instant, written without
one. An event whose name is not a text of one character or more, whose
time is not a number of 0 or more, or whose duration is not a number of 0 or more is left out, and a
list that is not one: each is told as an `ANIMATION_EVENT_IGNORED` warning (T3D-W246) on the tables'
event, the clip, its other events and the job going on. A clip with none carries no list.

glTF gives a clip the length of its last key: an event at or past it is moved onto it, as Unreal's
`UAnimSequenceBase::ClampNotifiesAtEndOfSequence` moves a notify past its sequence's end, so it is
told as each lap ends rather than never; an action tells one a page's clip holds past its end the
same way, so a clip exported and compiled again tells it where it did.

The engine's glTF export writes the same layout (`scene.exportGlb(root, { animations: [clip] })`,
[glTF export](../engine/gltf-export.md#gltf-export)), and keeps the clip's `duration` as its length:
each track that ends earlier is held to it by a key of its last value, one with keys past it cut
there, and a clip none of whose tracks is written — a clip of events alone — keeps its length on a
translation channel of no node from 0 to its end (glTF's `target.node` undefined, which moves
nothing; three.js and Blender skip it). The compiler counts the last key of every channel of a
clip, one of no node included, as its length — glTF's length of an animation, all its samplers' —
and writes it as the clip's `"length"` in the tables where it outlasts the channels it plays; a
channel of no node it plays not, nor poses a node by it in its animation banks, so the clip moves
nothing: played beside a walk, it leaves the walk its whole travel. A clip written and compiled
again is as long as it was and tells the events it told; one the compiler would leave out is told
by the export instead (`animation-event` in `skipped`), never written.

Proof: `tests/scene/motion_tables.rs` (the tables' events, the clamp and the warnings, the length
a channel of no node keeps), `motion/sample.rs` (that channel posing nothing in a bank, its length
kept), `tests/formats/world/motion.rs` (a world it holds still),
`scene/host/prepared/motion.test.ts` (the loaded clip, told as it plays, its length kept with no
track), `world/animation/mixerEventWindows.test.ts`,
`mixerEventOverlap.test.ts` (the windows opened and closed, entered mid-way) and
`mixerEventMoves.test.ts` (all told once the update ended: a listener's stop or restart finding
the move whole, a pause, a seam, a page's close told at once, a late update told as it was),
`session/saved/gltf/gltfAnimations.test.ts` and `gltfAnimationBinding.test.ts` (the export's
layout, its bindings and the clip's length), and `tests/integration/clip-events-round-trip.test.ts`
(written, compiled by the native compiler, played past its last key, a clip of events alone
beside a walk; skipped where it is not built).
