//! A clip's channels as every reader takes them, the tables' and the banks': each that moves a node
//! read once from its sampler, and the clip's length. glTF makes an animation as long as the last
//! key of the samplers of the channels a reader does not ignore, and ignores a channel of no node
//! unless an extension names its target. The engine reads a channel of no node all the same, for
//! the clip's length alone — what its export writes for a clip of events alone (`events.rs`,
//! `docs/compiler/clip-events.md`) —, but for one `KHR_animation_pointer` targets, the extension
//! glTF has for a channel's target, whose keys animate a value the engine does not play: counted in
//! no length. Another key of a target's `extensions` — none, a vendor's — names no target the
//! engine reads: its channel holds the length as the export's does.
use super::*;

/// Where a channel's target names what `KHR_animation_pointer` animates.
const POINTER_TARGET: &str = "/target/extensions/KHR_animation_pointer";

/// The channels of `animation` that move a node of the document's `nodes`, in its order, each
/// read once from its sampler (`clip_channel`), their last key, and the clip's length: the last key
/// of those and of each channel of no node but an animation pointer's (`last_key`) — one whose
/// keys do not read left out of it, kept to be told (`Channels::unread`, `tell_unread`).
pub(super) fn channels(g: &Value, bin: &[u8], animation: &Value, nodes: usize) -> Result<Channels> {
    let samplers = values(animation, "samplers")?;
    let mut read = Channels::default();
    for (at, channel) in values(animation, "channels")?.iter().enumerate() {
        let Some(target) = channel.pointer("/target/node") else {
            if channel.pointer(POINTER_TARGET).is_some() {
                continue;
            }
            match last_key(g, bin, samplers, channel) {
                Ok(last) => read.last = read.last.max(last.unwrap_or(0.0)),
                Err(why) => read.unread.push((at, why.message)),
            }
            continue;
        };
        let one = clip_channel(g, bin, samplers, channel, target, nodes)?;
        if let Some(&last) = one.times.last() {
            read.played = read.played.max(last);
            read.last = read.last.max(last);
        }
        read.moving.push(one);
    }
    Ok(read)
}

/// The last key time of the sampler `channel` reads, as a channel's are read (`clip_channel`); none
/// for no key; why not where its sampler or its keys do not read.
fn last_key(g: &Value, bin: &[u8], samplers: &[Value], channel: &Value) -> Result<Option<f32>> {
    let times = key_times(g, bin, sampler_of(samplers, channel)?)?;
    Ok(times.last().copied())
}

/// Tells in `ignored` each channel of no node of `animation` (rank `rank`) whose keys did not read
/// (`ANIMATION_LENGTH_IGNORED`): left out of the clip's length, as glTF ignores the channel; the
/// clip and the job go on.
pub(super) fn tell_unread(
    animation: &Value,
    rank: usize,
    read: &Channels,
    ignored: &mut Vec<Value>,
) {
    for (at, why) in &read.unread {
        let what =
            format!("channels[{at}] of no node does not read ({why}): left out of its length");
        let code = "ANIMATION_LENGTH_IGNORED";
        ignored.push(animation_told(code, animation, rank, &what));
    }
}

fn clip_channel(
    g: &Value,
    bin: &[u8],
    samplers: &[Value],
    channel: &Value,
    target: &Value,
    nodes: usize,
) -> Result<Channel> {
    let path = channel
        .pointer("/target/path")
        .and_then(Value::as_str)
        .unwrap_or("");
    let Some(path) = PATHS.iter().position(|named| *named == path) else {
        return Err(invalid(format!("animation path {path:?} is not a node's")));
    };
    let sampler = sampler_of(samplers, channel)?;
    let interpolation = sampler
        .get("interpolation")
        .and_then(Value::as_str)
        .unwrap_or(INTERPOLATIONS[0].0);
    let named = INTERPOLATIONS
        .iter()
        .find(|(name, _)| *name == interpolation);
    let Some(&(_, interpolation)) = named else {
        return Err(invalid(format!(
            "interpolation {interpolation:?} is not glTF's"
        )));
    };
    let times = key_times(g, bin, sampler)?;
    let values = f32s(g, bin, required(sampler, "output")?, "sampler.output")?;
    Ok(Channel {
        node: bounded(target, "channel.target.node", nodes)?,
        path,
        interpolation,
        times,
        values,
    })
}

/// The sampler `channel` reads (`channel.sampler`), refused where it names none of `samplers`.
fn sampler_of<'a>(samplers: &'a [Value], channel: &Value) -> Result<&'a Value> {
    let rank = required_index(channel.get("sampler"), "channel.sampler")?;
    item(samplers, rank, "sampler")
}

/// The key times of `sampler`, in seconds: its `input` accessor's floats.
fn key_times(g: &Value, bin: &[u8], sampler: &Value) -> Result<Vec<f32>> {
    f32s(g, bin, required(sampler, "input")?, "sampler.input")
}

fn required<'a>(owner: &'a Value, field: &str) -> Result<&'a Value> {
    owner
        .get(field)
        .ok_or_else(|| invalid(format!("sampler.{field} is required")))
}
