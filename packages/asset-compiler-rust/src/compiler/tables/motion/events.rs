//! A clip's events, as its animation's `extras` lays them (`EVENTS_EXTRA`): Unreal's
//! `FAnimNotifyEvent` — a name, a time in seconds of the clip, and a `Duration` for a notify
//! state —, the layout the engine's glTF export writes (`session/saved/gltf/animations.ts`,
//! `docs/compiler/clip-events.md`). The scene tables carry them on the animation, by time
//! (`"events"`), only for a clip that has one; one at or past the clip's end is moved onto it, as
//! Unreal's `UAnimSequenceBase::ClampNotifiesAtEndOfSequence` does. An event laid out otherwise is
//! left out and told (`ANIMATION_EVENT_IGNORED`): the clip, its other events and the job go on.
//! A clip of events alone keeps its length on a channel of no node, which the tables read its
//! length off and play not (`super::channels`).
use super::*;

/// The key of an animation's `extras` its events lie under.
const EVENTS_EXTRA: &str = "events";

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

/// `value` as seconds: a number of 0 or more (`finite`, the compiler's reading of a number).
fn seconds(value: Option<&Value>) -> Option<f64> {
    finite(value).filter(|s| *s >= 0.0)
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
