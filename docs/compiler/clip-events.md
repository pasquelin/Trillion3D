# Clip events

A clip's events (Unreal's notifies) are written in its glTF animation's `extras`, the place glTF
keeps for data a reader may ignore, as a list named `events`. Each event has a `name` and a `time`
in seconds from the clip's start; a window (Unreal's notify state) also has a `duration` in
seconds:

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

The compiler gives these events to the clip the model plays (`model.animations[i].events`,
`Clip.events`), sorted by time; events at the same time keep the file's order. An action playing
the clip calls `action.onEvent(name, action)` as its clock passes an event or enters a window, and
`action.onEventEnd(name, action)` as it leaves a window it entered ([Animation
graph](../sdk/animation-graph.md#animation-graph-fades-montages-and-root-motion)). A `duration` of 0
makes an instant, as if none were written. A clip with no event has no list. The scene tables carry
the events on the clip ([Prepared scene
tables](../format/prepared-scene-tables.md#prepared-scene-tables)).

**What is left out.** An event is left out when its `name` is not a text of one character or more,
when its `time` is not a number of 0 or more, or when it has a `duration` that is not a number of 0
or more; `events` is ignored whole when it is not a list, and when its clip has no length (its
keys all at 0), which plays no clock and so would tell none. An `events` or a `duration` of `null`
counts as none written. Each is reported as an `ANIMATION_EVENT_IGNORED` warning (T3D-W246) on the
compile's `tables` step, naming the animation and the event's place in its list; the clip, its
other events and the job go on.

**Past the clip's end.** glTF makes a clip as long as its last key. A channel whose target
`KHR_animation_pointer` names (a material's or a light's value animated) is that extension's, which
the engine does not play: as glTF counts only the channels a reader does not ignore, its keys
lengthen no clip. Any other key of a channel's `target.extensions` names no target the engine
reads: a channel of no node carrying one holds the clip's length as the export's does. An event at
or after the clip's end is moved onto it, so it is told as each lap ends rather than never, as
Unreal moves a notify past its sequence's end. A clip made on the page with an event past its
`duration` is told at its end the same way, so a clip exported and compiled again tells its events
where it did.

**Writing them from the engine.** `scene.exportGlb(root, { animations: [clip] })` writes each
clip's events in this layout ([glTF export](../engine/gltf-export.md#gltf-export)), and keeps the
clip's `duration` as its length: a track that ends earlier is held to it, one with keys past it is
cut there. A clip none of whose tracks the export writes — a clip of events alone — keeps its
length on a channel that moves no node (glTF's `target.node` left out), which other glTF
readers skip. The compiler counts that channel's last key in the clip's length and plays nothing
on it: played beside a walk, such a clip leaves the walk its whole travel. A channel of no node
whose keys do not read is left out of the length and reported as an `ANIMATION_LENGTH_IGNORED`
warning (T3D-W247) naming the animation and the channel. An event the compiler would leave out is
not written; the export lists it in `skipped` (`animation-event`, its field `events[i]`), and the
events of a clip it writes with no length — a `duration` of 0 whose tracks' keys all stand at 0 —
once, by the field `events`.
