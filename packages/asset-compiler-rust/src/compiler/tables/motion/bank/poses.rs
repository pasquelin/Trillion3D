//! A skin's joints posed through a clip, frame by frame, and the bounds a plain skinned node sweeps
//! through the clips that move its skin.
//!
//! At each frame of a clip (`Clip::frames`), every node from the skin's frame down to each joint
//! (`Chain`) takes its local pose — the sampled one where the clip moves it (`sample.rs`), its
//! declared one otherwise —, and a joint's transform in the frame's space is the product of those
//! from the frame down (`each_frame`). A clip moves a skin when one of its channels drives the
//! translation, rotation or scale of one of the skin's joints (`moves`).
//!
//! A bake keeps each of those transforms as a key (`bakes.rs`). A plain skinned node, one the
//! banks do not hold, keeps only its mesh's box grown by every joint translation of every clip
//! moving its skin (`animated_bounds`): the box the world partition places it by, at its skin
//! frame's world.
use super::*;
use crate::compiler::source::node_transform::{local_matrix, Mat4};
use crate::compiler::source::nodes::node_parents;
use crate::compiler::tables::motion::frame::Chain;
use crate::compiler::tables::motion::sample::{local, rest, Clip, Posed, Trs};
use trillion3d_math::geometry::aabb::extend_flat;
use trillion3d_math::matrix::{multiply_matrix4_from_zero, IDENTITY};

/// How a node of a chain is posed through a clip: at its declared pose throughout, or at its rest
/// pose with the parts the clip drives sampled.
enum Pose<'c> {
    Still(Mat4),
    Moved(Trs, Posed<'c>),
}

/// The translation of `m`.
pub(super) fn translation(m: &Mat4) -> [f64; 3] {
    [m[12], m[13], m[14]]
}

/// The clips driving each node's pose, by node, in rank order (`of`): read once a document, so a
/// skin asks only the clips its joints name — a world's thousands of actors each hold their own.
/// Node `n`'s ranks are `ranks[starts[n]..starts[n + 1]]`.
#[derive(Default)]
pub(crate) struct ClipsByNode {
    starts: Vec<usize>,
    ranks: Vec<usize>,
}

impl ClipsByNode {
    /// The clips of `animations` a channel of which drives the pose of one of `nodes` nodes.
    pub(super) fn of(animations: &[Value], nodes: usize) -> Self {
        let mut driven: Vec<(usize, usize)> = Vec::new();
        for (rank, animation) in animations.iter().enumerate() {
            for channel in crate::support::json::array(animation, "channels") {
                let path = channel.pointer("/target/path").and_then(Value::as_str);
                let poses = path.is_some_and(|path| PATHS[..POSE_PATHS].contains(&path));
                if let Some(node) =
                    super::super::channel_node(channel).filter(|n| poses && *n < nodes)
                {
                    driven.push((node, rank));
                }
            }
        }
        driven.sort_unstable();
        driven.dedup();
        let mut starts = vec![0; nodes + 1];
        for (node, _) in &driven {
            starts[node + 1] += 1;
        }
        for node in 0..nodes {
            starts[node + 1] += starts[node];
        }
        let ranks = driven.into_iter().map(|(_, rank)| rank).collect();
        Self { starts, ranks }
    }

    /// The clips driving node `node`'s pose, in rank order.
    fn driving(&self, node: usize) -> &[usize] {
        match (self.starts.get(node), self.starts.get(node + 1)) {
            (Some(start), Some(end)) => &self.ranks[*start..*end],
            _ => &[],
        }
    }

    /// The first clip `keep` keeps driving the pose of one of `joints`, if any.
    pub(super) fn first_moving(
        &self,
        joints: &BTreeSet<usize>,
        keep: impl Fn(usize) -> bool,
    ) -> Option<usize> {
        let first = |joint: &usize| {
            self.driving(*joint)
                .iter()
                .copied()
                .find(|rank| keep(*rank))
        };
        joints.iter().filter_map(first).min()
    }

    /// Whether clip `rank` drives the pose of one of `nodes`.
    pub(super) fn moves(&self, rank: usize, nodes: &BTreeSet<usize>) -> bool {
        (nodes.iter()).any(|node| self.driving(*node).binary_search(&rank).is_ok())
    }

    /// The clips driving the pose of one of `joints`, in rank order, each once.
    pub(super) fn moving(&self, joints: &BTreeSet<usize>) -> Vec<usize> {
        let mut ranks: Vec<usize> = joints
            .iter()
            .flat_map(|joint| self.driving(*joint))
            .copied()
            .collect();
        ranks.sort_unstable();
        ranks.dedup();
        ranks
    }
}

/// Each frame of `clip` over `chain`, in order: `visit` sees each joint's transform in the frame's
/// space, in the skin's joint order. A node the clip moves takes its sampled pose, any other its
/// declared one.
pub(super) fn each_frame(
    nodes: &[Value],
    chain: &Chain,
    clip: &Clip,
    mut visit: impl FnMut(&[Mat4]),
) -> Result<()> {
    let poses = (chain.nodes.iter())
        .map(|&(node, _)| {
            let declared = &nodes[node];
            Ok(match clip.posed(node) {
                Some(posed) => Pose::Moved(rest(declared, node)?, posed),
                None => Pose::Still(local_matrix(declared)?),
            })
        })
        .collect::<Result<Vec<_>>>()?;
    let mut framed = vec![IDENTITY; chain.nodes.len()];
    let mut joints = vec![IDENTITY; chain.joints.len()];
    for frame in 0..clip.frames() {
        let t = frame as f64 / clip.rate;
        for (at, (&(_, parent), pose)) in chain.nodes.iter().zip(&poses).enumerate() {
            let matrix = match pose {
                Pose::Still(still) => *still,
                Pose::Moved(at_rest, driven) => local(at_rest, driven, t),
            };
            framed[at] = match parent {
                Some(parent) => multiply_matrix4_from_zero(&framed[parent], &matrix),
                None => matrix,
            };
        }
        for (joint, &at) in joints.iter_mut().zip(&chain.joints) {
            *joint = framed[at];
        }
        visit(&joints);
    }
    Ok(())
}

/// Each node's parent in the input scene, none until a call that needs them reads them.
type Parents = Option<Vec<Option<usize>>>;

/// A plain skinned node's animated bounds in its skin frame's space: the mesh box grown by every
/// joint translation of every clip moving its skin's chain (`Chain::posed`, boundsScale 1), and its
/// frame.
///
/// None when `node` of `g` — the input scene, `bin` its binary — draws no mesh through a skin, or
/// draws one with no box (`boxes`, each input mesh's, its morph targets' offsets included: none
/// when one of its primitives declares no bounds); the mesh's box alone when no animation moves a
/// node of its skin's chain (`clips`, the document's by node). The scene's hierarchy is read once,
/// into `parents` the first call that needs it (none until then); each call samples the clips of
/// its skin anew.
pub(crate) fn animated_bounds(
    g: &Value,
    bin: &[u8],
    node: usize,
    (boxes, parents, clips): (&[Option<[f64; 6]>], &mut Parents, &ClipsByNode),
) -> Result<Option<(Option<usize>, [f64; 6])>> {
    let nodes = values(g, "nodes")?;
    let declared = item(nodes, node, "node")?;
    let (Some(mesh), Some(skin)) = (index(declared, "mesh")?, index(declared, "skin")?) else {
        return Ok(None);
    };
    let Some(mut bounds) = boxes.get(mesh).copied().flatten() else {
        return Ok(None);
    };
    let joints = super::joints(item(values(g, "skins")?, skin, "skin")?, nodes.len())?;
    if parents.is_none() {
        *parents = Some(node_parents(nodes)?);
    }
    let chain = Chain::of(parents.get_or_insert_with(Vec::new), &joints);
    for rank in clips.moving(&chain.posed()) {
        let clip = Clip::read(g, bin, rank)?;
        each_frame(nodes, &chain, &clip, |posed| {
            posed
                .iter()
                .for_each(|m| extend_flat(&mut bounds, translation(m)))
        })?;
    }
    Ok(Some((chain.frame, bounds)))
}
