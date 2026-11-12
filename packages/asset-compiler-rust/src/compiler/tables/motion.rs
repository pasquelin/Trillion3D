//! What moves in the prepared scene: the skins its meshes bend by — the joints, in node
//! ranks, and each joint's inverse bind matrix — and the animation clips it plays, each channel's
//! key times and values written out as numbers. The runtime builds its skeletons and clips from
//! these without reading the scene's binary, which stays on the server until a vertex is needed.
//!
//! Its folder holds what the scene's instanced skinned objects play instead: a clip sampled at a
//! time (`sample.rs`), a skin's frame and the nodes from it down to each joint (`frame.rs`), and
//! the animation banks baked from them (`bank.rs`).
use super::*;

pub(crate) mod bank;
mod channels;
mod events;
mod frame;
mod rate;
mod sample;
use channels::channels;

/// The paths an animation channel may drive, as glTF names them: the first `POSE_PATHS` a node's
/// pose — its translation, rotation and scale, in the order glTF composes them —, then its mesh's
/// morph weights.
const PATHS: [&str; 4] = ["translation", "rotation", "scale", "weights"];
/// How many paths of `PATHS`, from the first, pose a node.
const POSE_PATHS: usize = 3;
/// The rank in `PATHS` of a node's rotation, whose keys hold four numbers where a translation's
/// and a scale's hold three.
const ROTATION_PATH: usize = 1;

/// How a sampler goes from one key to the next, glTF's `interpolation`: a straight line, the
/// earlier key held, or a cubic spline through each key's value and tangents.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Interpolation {
    Linear,
    Step,
    CubicSpline,
}

/// Each interpolation and the name glTF gives it, in the order `Interpolation` declares them, the
/// default first.
const INTERPOLATIONS: [(&str, Interpolation); 3] = [
    ("LINEAR", Interpolation::Linear),
    ("STEP", Interpolation::Step),
    ("CUBICSPLINE", Interpolation::CubicSpline),
];

impl Interpolation {
    /// The name glTF gives it, at its rank in `INTERPOLATIONS`.
    fn name(self) -> &'static str {
        INTERPOLATIONS[self as usize].0
    }
}

/// One channel of a clip as its sampler declares it: the node it moves, the rank in `PATHS` of
/// what it drives, its interpolation, its key times in seconds and its values — `CUBICSPLINE` ones
/// as the specification lays them, in-tangent, value, out-tangent per key —, read once from the
/// sampler's accessors.
struct Channel {
    node: usize,
    path: usize,
    interpolation: Interpolation,
    times: Vec<f32>,
    values: Vec<f32>,
}

/// A clip as every reader takes it (`channels`): its channels that move a node, their last key
/// (`played`), its length — glTF's, the last key of those and of each channel of no node but an
/// animation pointer's (a clip of events alone) —, and each such channel of no node whose keys did
/// not read, by its rank and why (`channels::tell_unread`).
#[derive(Default)]
struct Channels {
    moving: Vec<Channel>,
    played: f32,
    last: f32,
    unread: Vec<(usize, String)>,
}

/// A float as the shortest decimal that reads back to the same `f32`.
pub(super) fn short(value: f32) -> Value {
    let text = value.to_string();
    json!(text.parse::<f64>().unwrap_or(f64::from(value)))
}

/// The floats accessor `id` holds, `name` naming it in a refusal, one of a value not finite too.
pub(super) fn f32s(g: &Value, bin: &[u8], id: &Value, name: &str) -> Result<Vec<f32>> {
    accessor(g, bin, required_index(Some(id), name)?, None)?.collect_f32_of(name)
}

/// `values` written out as numbers, each its shortest decimal (`short`).
fn shorts(values: &[f32]) -> Vec<Value> {
    values.iter().copied().map(short).collect()
}

/// The joints of `skin`, as ranks among the document's `nodes` nodes.
pub(super) fn joints(skin: &Value, nodes: usize) -> Result<Vec<usize>> {
    (values(skin, "joints")?.iter())
        .map(|joint| bounded(joint, "skin.joints", nodes))
        .collect()
}

/// The inverse bind matrices of `skin`, whose joints are `joints` — sixteen floats a joint,
/// column-major —, none for identities; refused when their count is not its joints'.
pub(super) fn inverse_binds(
    g: &Value,
    bin: &[u8],
    skin: &Value,
    joints: usize,
) -> Result<Option<Vec<f32>>> {
    let matrices = match skin.get("inverseBindMatrices") {
        Some(id) => Some(f32s(g, bin, id, "skin.inverseBindMatrices")?),
        None => None,
    };
    if matrices.as_ref().is_some_and(|m| m.len() != joints * 16) {
        return Err(invalid(
            "skin.inverseBindMatrices count differs from its joints",
        ));
    }
    Ok(matrices)
}

/// Every skin of the document: its name, its joints and skeleton root as node ranks, and its
/// inverse bind matrices — sixteen numbers a joint, column-major — or `null` for identities.
pub(super) fn skin_table(g: &Value, bin: &[u8]) -> Result<Vec<Value>> {
    let nodes = values(g, "nodes")?.len();
    let skins = g
        .get("skins")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();
    skins
        .map(|skin| {
            let joints = joints(skin, nodes)?;
            let skeleton = match skin.get("skeleton") {
                Some(root) => Some(bounded(root, "skin.skeleton", nodes)?),
                None => None,
            };
            let matrices = inverse_binds(g, bin, skin, joints.len())?.map(|m| shorts(&m));
            Ok(json!({"name": name_of(skin),
                "joints": joints, "skeleton": skeleton, "inverseBindMatrices": matrices}))
        })
        .collect()
}

/// Every animation of the document, each channel with the node it moves, the path it drives, its
/// interpolation and its keys: times in seconds, then the values, `CUBICSPLINE` ones as the
/// specification lays them — in-tangent, value, out-tangent per key —, and its `"length"` where a
/// channel of no node outlasts them (`channels.rs`, one whose keys do not read told in `ignored`);
/// and its events by time, for one that has any (`events.rs`), each at its length at most, each
/// its file lays out otherwise told in `ignored`.
pub(super) fn animation_table(
    g: &Value,
    bin: &[u8],
    ignored: &mut Vec<Value>,
) -> Result<Vec<Value>> {
    let nodes = values(g, "nodes")?.len();
    let animations = g
        .get("animations")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();
    animations
        .enumerate()
        .map(|(rank, animation)| {
            let read = channels(g, bin, animation, nodes)?;
            channels::tell_unread(animation, rank, &read, ignored);
            let tabled: Vec<Value> = (read.moving.iter())
                .map(|channel| {
                    json!({"node": channel.node, "path": PATHS[channel.path],
                    "interpolation": channel.interpolation.name(),
                    "times": shorts(&channel.times), "values": shorts(&channel.values)})
                })
                .collect();
            let mut clip = json!({"name": name_of(animation), "channels": tabled});
            // The clip's length as the table writes a key (`short`) and the loader reads it
            // (`clipsOf`), written as `"length"` where a channel of no node outlasts the rest.
            let length = short(read.last).as_f64().unwrap_or(0.0);
            if read.last > read.played {
                clip["length"] = json!(length);
            }
            let events = events::clip_events(animation, rank, length, ignored);
            if !events.is_empty() {
                clip["events"] = Value::Array(events);
            }
            Ok(clip)
        })
        .collect()
}

/// A warning of the tables about `animation`, rank `rank` in its document: its `code`, the rank,
/// and words naming the animation then telling `what` was left out (`events.rs`, `channels.rs`).
fn animation_told(code: &str, animation: &Value, rank: usize, what: &str) -> Value {
    let message = format!("animation {rank} ({:?}): {what}", name_of(animation));
    json!({"code": code, "animation": rank, "message": message})
}

/// The nodes a channel of an animation targets, whatever it drives: their pose, or what hangs
/// under them, is not the one the table declares.
pub(crate) fn moved(g: &Value) -> BTreeSet<usize> {
    let animations = g["animations"].as_array().into_iter().flatten();
    let channels = animations.flat_map(|a| a["channels"].as_array().into_iter().flatten());
    channels.filter_map(channel_node).collect()
}

/// The node animation channel `channel` targets, none for one that targets no node.
pub(crate) fn channel_node(channel: &Value) -> Option<usize> {
    crate::support::json::as_usize(channel.pointer("/target/node")?)
}

/// The node ranks a skin or an animation names, renumbered through `rank` — the node table's
/// renumbering once the partition took the placed nodes out, which never takes one of these.
pub(super) fn renumber(skins: &mut [Value], animations: &mut [Value], rank: &[Option<usize>]) {
    let map = |value: &mut Value| {
        if let Some(id) = value.as_u64() {
            *value = json!(rank[id as usize]);
        }
    };
    for skin in skins.iter_mut() {
        skin["joints"]
            .as_array_mut()
            .into_iter()
            .flatten()
            .for_each(map);
        map(&mut skin["skeleton"]);
    }
    let channels = animations
        .iter_mut()
        .flat_map(|a| a["channels"].as_array_mut());
    for channel in channels.flatten() {
        map(&mut channel["node"]);
    }
}
