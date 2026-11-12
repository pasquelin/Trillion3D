//! The skin at rest: each joint of the skeleton fitted (`skeleton.rs`) as a bone — its frame at
//! rest and the vertices that count for it, in the model's space —, parents first. A vertex is
//! skinned by the joints' rest poses, `Σ wᵢ · world(jointᵢ) · inverseBindᵢ · v` over its weights
//! brought to a sum of one, so a bind pose that is not the rest pose still gives the skin as the
//! model stands. A bone's frame is the one the runtime builds (`frames.rs`), so a capsule written
//! in it stands where the runtime puts it, a mirrored bone's too.
use super::super::motion::{f32s, inverse_binds, joints};
use super::frames::rest_frames;
use super::skeleton::{choose, published};
use super::*;
use crate::compiler::accessor::types::reserve_more;
use crate::compiler::source::node_transform::Mat4;
use trillion3d_math::matrix::{multiply_matrix4_from_zero, transform_point};
use trillion3d_math::vector::vecn::{dot, sub};

/// The weight sets a vertex may carry, `JOINTS_k` and `WEIGHTS_k`, read until one is missing.
const MAX_WEIGHT_SETS: usize = 8;
/// The fewest points a bone's vertices grow by.
const MIN_GROWTH: usize = 64;

/// One joint of the skin: its node, its name, its parent bone, its frame at rest and the
/// vertices that count for it.
pub(super) struct Bone {
    pub node: usize,
    pub name: String,
    /// The nearest bone above it, by its rank among the bones, always before it.
    pub parent: Option<usize>,
    /// Its origin at rest, in the model.
    pub origin: [f64; 3],
    /// Its axes at rest in the model, unit and right-handed: its turn as the runtime composes it,
    /// no scale in it (`frames.rs`).
    pub axes: [[f64; 3]; 3],
    /// The vertices that count for it, at rest, in the model.
    pub points: Vec<[f64; 3]>,
}

impl Bone {
    /// The model's direction `v` in this bone's frame.
    pub(super) fn turned(&self, v: [f64; 3]) -> [f64; 3] {
        self.axes.map(|axis| dot(axis, v))
    }

    /// The model's point `p` in this bone's frame, in metres.
    pub(super) fn local(&self, p: [f64; 3]) -> [f64; 3] {
        self.turned(sub(p, self.origin))
    }

    /// This bone's direction `v` in the model.
    pub(super) fn in_model(&self, v: [f64; 3]) -> [f64; 3] {
        let [x, y, z] = self.axes;
        std::array::from_fn(|e| x[e] * v[0] + y[e] * v[1] + z[e] * v[2])
    }
}

/// The skinning matrix of each of `joints`, `skin`'s: its world at rest times its inverse bind.
fn skinning(
    (g, bin): (&Value, &[u8]),
    skin: &Value,
    joints: &[usize],
    world: &[Mat4],
) -> Result<Vec<Mat4>> {
    let binds = inverse_binds(g, bin, skin, joints.len())?;
    let matrices = (joints.iter().enumerate())
        .map(|(k, &joint)| match &binds {
            Some(binds) => {
                let bind: Mat4 = std::array::from_fn(|e| f64::from(binds[16 * k + e]));
                multiply_matrix4_from_zero(&world[joint], &bind)
            }
            None => world[joint],
        })
        .collect();
    Ok(matrices)
}

/// A skin as the gathering reads it: each of its joints' bone, by its rank among the bones, none
/// for a joint off the skeleton, and the matrix each joint skins by.
struct Skin<'a> {
    bones: &'a [Option<usize>],
    matrices: &'a [Mat4],
}

/// `p` added to `points`, grown through `reserve_more`: the job's memory refusing it is the
/// job's refusal (`OVER_BUDGET`), never an abort.
fn hold(points: &mut Vec<[f64; 3]>, p: [f64; 3]) -> Result<()> {
    if points.len() == points.capacity() {
        let more = points.len().max(MIN_GROWTH);
        reserve_more(
            points,
            more,
            "The ragdoll's skinned vertices could not be held",
        )?;
    }
    points.push(p);
    Ok(())
}

/// Every vertex of `primitive`, skinned at rest, into the points of the bones it counts for: its
/// dominant joint's, or `any` every joint's weighting it, a joint off the skeleton counting for
/// none.
fn gather(
    (g, bin): (&Value, &[u8]),
    primitive: &Value,
    skin: &Skin<'_>,
    any: bool,
    into: &mut [Vec<[f64; 3]>],
) -> Result<()> {
    let attributes = &primitive["attributes"];
    let Some(position) = attributes.get("POSITION") else {
        return Ok(());
    };
    let positions = f32s(g, bin, position, "POSITION")?;
    let mut sets = Vec::new();
    for k in 0..MAX_WEIGHT_SETS {
        let (Some(j), Some(w)) = (
            attributes.get(format!("JOINTS_{k}")),
            attributes.get(format!("WEIGHTS_{k}")),
        ) else {
            break;
        };
        sets.push((f32s(g, bin, j, "JOINTS")?, f32s(g, bin, w, "WEIGHTS")?));
    }
    let mut influences: Vec<(usize, f64)> = Vec::with_capacity(4 * sets.len());
    for (v, at) in positions.as_chunks::<3>().0.iter().enumerate() {
        influences.clear();
        for (js, ws) in &sets {
            for c in 4 * v..4 * v + 4 {
                let (Some(&j), Some(&w)) = (js.get(c), ws.get(c)) else {
                    continue;
                };
                // A weight naming no joint of its skin is left out, as a weight of zero.
                if w > 0.0 && (j as usize) < skin.bones.len() {
                    influences.push((j as usize, f64::from(w)));
                }
            }
        }
        let total: f64 = influences.iter().map(|(_, w)| w).sum();
        if total <= 0.0 {
            continue;
        }
        let rest = at.map(f64::from);
        let mut p = [0.0; 3];
        for &(j, w) in &influences {
            let moved = transform_point(&skin.matrices[j], rest);
            p = std::array::from_fn(|e| p[e] + moved[e] * w / total);
        }
        let dominant = influences.iter().max_by(|a, b| a.1.total_cmp(&b.1));
        let counted = influences
            .iter()
            .filter(|_| any)
            .chain(dominant.filter(|_| !any));
        for bone in counted.filter_map(|&(j, _)| skin.bones[j]) {
            hold(&mut into[bone], p)?;
        }
    }
    Ok(())
}

/// The joints of the skeleton the published skinned meshes (`mesh_map`) bend, as bones, parents
/// first — by depth, then by node —, each with the vertices that count for it (`gather`), `world`
/// giving each node's world at rest; none, and no hierarchy walked, when no published node is
/// skinned. Only the skeleton's nodes and those above them are composed (`frames.rs`).
pub(super) fn read(
    (g, bin): (&Value, &[u8]),
    (mesh_map, world): (&BTreeMap<usize, usize>, &[Mat4]),
    any: bool,
) -> Result<Vec<Bone>> {
    let nodes = values(g, "nodes")?;
    let pairs = published(nodes, mesh_map);
    // Nothing skinned published: no skin read, no hierarchy walked.
    if pairs.is_empty() {
        return Ok(Vec::new());
    }
    let skins = values(g, "skins")?;
    let joints_of = (pairs.iter())
        .map(|&(_, skin)| Ok((skin, joints(item(skins, skin, "skin")?, nodes.len())?)))
        .collect::<Result<BTreeMap<_, _>>>()?;
    let skeleton = choose(g, &joints_of, &pairs)?;
    let mut points = vec![Vec::new(); skeleton.nodes.len()];
    for &(mesh, skin) in &skeleton.pairs {
        let joints = &joints_of[&skin];
        let matrices = skinning((g, bin), item(skins, skin, "skin")?, joints, world)?;
        let bones: Vec<Option<usize>> = (joints.iter())
            .map(|joint| skeleton.rank.get(joint).copied())
            .collect();
        let skin = Skin {
            bones: &bones,
            matrices: &matrices,
        };
        for primitive in values(item(values(g, "meshes")?, mesh, "mesh")?, "primitives")? {
            gather((g, bin), primitive, &skin, any, &mut points)?;
        }
    }
    let frames = rest_frames(nodes, &skeleton.above, &skeleton.nodes)?;
    let placed = skeleton.nodes.iter().zip(&skeleton.parents).zip(frames);
    let bones = placed
        .zip(points)
        .map(|(((&node, &parent), (origin, axes)), points)| Bone {
            node,
            name: nodes[node]["name"].as_str().unwrap_or_default().to_string(),
            parent,
            origin,
            axes,
            points,
        });
    Ok(bones.collect())
}
