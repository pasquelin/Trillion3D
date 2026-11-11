//! A clip's events, as its animation's `extras` lays them (`EVENTS_EXTRA`): Unreal's
//! `FAnimNotifyEvent` — a name, a time in seconds of the clip, and a `Duration` for a notify
//! state —, the layout the engine's glTF export writes (`session/saved/gltf/animations.ts`,
//! `docs/compiler/clip-events.md`). The scene tables carry them on the animation, by time
//! (`"events"`), only for a clip that has one; one at or past the clip's end is moved onto it, as
//! Unreal's `UAnimSequenceBase::ClampNotifiesAtEndOfSequence` does. An event laid out otherwise is
//! left out and told (`ANIMATION_EVENT_IGNORED`): the clip, its other events and the job go on.
//! A clip of events alone keeps its length on a channel marked as holding it (`holds_length`),
//! which drives no node (`driving`).
use super::*;

/// The key of an animation's `extras` its events lie under.
const EVENTS_EXTRA: &str = "events";

/// Where a channel marks itself as holding its clip's length alone, its `extras.clipLength` — a
/// clip of events the engine's glTF export wrote (`session/saved/gltf/animations.ts`): its last key
/// is the clip's length, and it drives nothing, neither a channel of the tables nor a pose of the
/// banks, which would pull its node to rest beside a clip that moves it, nor a node the scene moves.
const LENGTH_EXTRA: &str = "/extras/clipLength";

/// Whether animation channel `channel` holds its clip's length alone (`LENGTH_EXTRA` true): what
/// `driving` leaves out, and the tables read the clip's length off (`channels`).
pub(super) fn holds_length(channel: &Value) -> bool {
    channel.pointer(LENGTH_EXTRA).and_then(Value::as_bool) == Some(true)
}

/// The channels of `animation` that drive a node, in its order — none that holds the clip's length
/// alone (`holds_length`) —; `Err` when they are no array: the one walk of a clip's channels of
/// every reader of what moves — the banks' (`ClipsByNode::of`), the nodes a document moves
/// (`moved`), which the partition and the banks' HLOD hold still, and a world's walk (`walk.rs`).
pub(crate) fn driving(animation: &Value) -> Result<impl Iterator<Item = &Value> + '_> {
    let channels = values(animation, "channels")?;
    Ok(channels.iter().filter(|channel| !holds_length(channel)))
}

/// The events of `animation`, rank `rank` in its document, by time — those of one time in the
/// file's order —, each `{"name", "time"}` at the clip's `length` at most, with `"duration"` for a
/// window; each one the file lays out otherwise is left out, and told in `ignored`.
pub(super) fn clip_events(
    animation: &Value,
    rank: usize,
    length: f64,
    ignored: &mut Vec<Value>,
) -> Vec<Value> {
    let Some(listed) = animation.get("extras").and_then(|e| e.get(EVENTS_EXTRA)) else {
        return Vec::new();
    };
    let Some(listed) = listed.as_array() else {
        ignored.push(told(animation, rank, None, "is not a list"));
        return Vec::new();
    };
    let mut events: Vec<(f64, Value)> = Vec::with_capacity(listed.len());
    for (at, event) in listed.iter().enumerate() {
        match clip_event(event, length) {
            Ok(read) => events.push(read),
            Err(why) => ignored.push(told(animation, rank, Some(at), why)),
        }
    }
    // A stable sort: the events of one time are told in the file's order.
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    events.into_iter().map(|(_, event)| event).collect()
}

/// `event` read as one, with its time: a name of one character or more, a time of 0 s or more —
/// the clip's `length` at most, Unreal's clamp — and, where it has one, a duration of 0 s or more,
/// written only above 0 (a window); else why not.
fn clip_event(event: &Value, length: f64) -> std::result::Result<(f64, Value), &'static str> {
    let name = event.get("name").and_then(Value::as_str).unwrap_or("");
    if name.is_empty() {
        return Err("has no name");
    }
    let Some(time) = seconds(event.get("time")) else {
        return Err("has no time of 0 s or more");
    };
    let time = time.min(length);
    let mut read = json!({"name": name, "time": time});
    if let Some(duration) = event.get("duration") {
        let Some(duration) = seconds(Some(duration)) else {
            return Err("has a duration other than 0 s or more");
        };
        if duration > 0.0 {
            read["duration"] = json!(duration);
        }
    }
    Ok((time, read))
}

/// `value` as seconds: a number of 0 or more.
fn seconds(value: Option<&Value>) -> Option<f64> {
    value
        .and_then(Value::as_f64)
        .filter(|s| s.is_finite() && *s >= 0.0)
}

/// The warning of an event of `animation` (rank `rank`) left out: the one at `at` in its list, or
/// the list itself.
fn told(animation: &Value, rank: usize, at: Option<usize>, why: &str) -> Value {
    let place = at.map(|at| format!("[{at}]")).unwrap_or_default();
    let message = format!(
        "animation {rank} ({:?}): extras.{EVENTS_EXTRA}{place} {why}: left out",
        name_of(animation)
    );
    json!({"code": "ANIMATION_EVENT_IGNORED", "animation": rank, "message": message})
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use std::collections::BTreeSet;

    // Behaviour: a channel holding its clip's length alone moves no node — a clip of events on the
    // mixer's root leaves that root and the mesh under it still, so the partition places them and
    // a skin banked there keeps its HLOD (`still_nodes`, `bank.rs`) —; one marked otherwise moves
    // its node.
    #[test]
    fn a_channel_holding_the_length_alone_moves_no_node() {
        let target = |node: usize| json!({"node": node, "path": "translation"});
        let g = json!({"nodes": [{"children": [1]}, {"mesh": 0}, {}],
            "animations": [{"channels": [
                {"sampler": 0, "target": target(0), "extras": {"clipLength": true}},
                {"sampler": 0, "target": target(2), "extras": {"clipLength": 1}}]}]});
        assert_eq!(super::super::moved(&g), BTreeSet::from([2]));
    }
}
