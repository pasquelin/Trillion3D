//! A clip's channels as every reader takes them, the tables' and the banks': each that moves a node
//! read once from its sampler, and the clip's length. glTF makes an animation as long as the last
//! key of the samplers of the channels a reader does not ignore, and ignores a channel of no node
//! unless an extension names its target. The engine reads one such channel of no node nor extension
//! all the same, for the clip's length alone — what its export writes for a clip of events alone
//! (`events.rs`, `docs/compiler/clip-events.md`) —, and leaves a channel an extension targets
//! (`KHR_animation_pointer`'s) to that extension, which it does not play: counted in no length, as
//! before it read any channel of no node.
use super::*;

/// The channels of `animation` that move a node of the document's `nodes`, in its order, each
/// read once from its sampler (`clip_channel`), their last key, and the last key of all its
/// channels, one of no node nor extension included (`last_key`) — one whose keys do not read left
/// out of it, kept to be told (`Channels::unread`, `tell_unread`).
pub(super) fn channels(g: &Value, bin: &[u8], animation: &Value, nodes: usize) -> Result<Channels> {
    let samplers = values(animation, "samplers")?;
    let mut read = Channels::default();
    for (at, channel) in values(animation, "channels")?.iter().enumerate() {
        let Some(target) = channel.pointer("/target/node") else {
            if channel.pointer("/target/extensions").is_some() {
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
    let sampler = item(
        samplers,
        required_index(channel.get("sampler"), "channel.sampler")?,
        "sampler",
    )?;
    let times = f32s(g, bin, required(sampler, "input")?, "sampler.input")?;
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
        let message = format!(
            "animation {rank} ({:?}): channels[{at}] of no node does not read ({why}): left out of \
             its length",
            name_of(animation)
        );
        let code = "ANIMATION_LENGTH_IGNORED";
        ignored.push(json!({"code": code, "animation": rank, "message": message}));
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
    let sampler = item(
        samplers,
        required_index(channel.get("sampler"), "channel.sampler")?,
        "sampler",
    )?;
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
    let times = f32s(g, bin, required(sampler, "input")?, "sampler.input")?;
    let values = f32s(g, bin, required(sampler, "output")?, "sampler.output")?;
    Ok(Channel {
        node: bounded(target, "channel.target.node", nodes)?,
        path,
        interpolation,
        times,
        values,
    })
}

fn required<'a>(owner: &'a Value, field: &str) -> Result<&'a Value> {
    owner
        .get(field)
        .ok_or_else(|| invalid(format!("sampler.{field} is required")))
}
