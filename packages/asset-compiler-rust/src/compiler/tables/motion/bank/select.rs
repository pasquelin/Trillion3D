//! What an instanced skinned object may play, read from its node: whether its node can be banked
//! and the box of its mesh, the animation its settings choose, and the item's bounds scaled about
//! their centre.
use super::poses::ClipsByNode;
use super::*;
use crate::compiler::args::objects::{ClipChoice, SkinnedInstance};
use trillion3d_math::geometry::aabb::centre;

/// Index field `field` of node `declared`, none when it leaves it out.
pub(super) fn index(declared: &Value, field: &str) -> Result<Option<usize>> {
    (declared.get(field))
        .map(|value| required_index(Some(value), field))
        .transpose()
}

/// The box of mesh `mesh` that node `declared` draws, when the node can be banked; `Err` with why
/// not: it has children, which would follow a skeleton the bank leaves out, or its mesh morphs
/// (`morphing`, by mesh), or declares no box with its positions (`boxes`).
pub(super) fn bankable(
    declared: &Value,
    mesh: usize,
    (boxes, morphing): (&[Option<[f64; 6]>], &[bool]),
) -> std::result::Result<[f64; 6], &'static str> {
    let children = declared.get("children").and_then(Value::as_array);
    if children.is_some_and(|children| !children.is_empty()) {
        return Err("it has children");
    }
    if morphing.get(mesh).copied().unwrap_or(false) {
        return Err("its mesh has morph targets");
    }
    boxes
        .get(mesh)
        .copied()
        .flatten()
        .ok_or("its mesh declares no bounds")
}

/// The rank of the animation `instance` plays on `node`, whose skin's bake poses `posed` (its
/// chain: the joints and the nodes between them and its frame, `Chain::posed`): the one its clip
/// ranks, or the first it names (`named_clip`), when it moves one of `posed`; else the first that
/// moves one. None when the clip chosen, or every clip, moves none of them: it would play a frozen
/// pose, and the object stays a plain skinned one, told. Refused (`INVALID_OPTIONS`) when no
/// animation of `animations` is so ranked or named. The clips moving each node are `by_node`'s.
pub(super) fn chosen(
    node: usize,
    instance: &SkinnedInstance,
    (animations, by_node): (&[Value], &ClipsByNode),
    posed: &BTreeSet<usize>,
) -> Result<Option<usize>> {
    let what = format!("{OBJECT_SETTINGS_FIELD}: node {node}'s {SKINNED_INSTANCE_SETTING}.clip");
    match &instance.clip {
        Some(ClipChoice::Rank(rank)) if *rank < animations.len() => {
            Ok(Some(*rank).filter(|rank| by_node.moves(*rank, posed)))
        }
        Some(ClipChoice::Rank(rank)) => Err(OPTIONS.bad(format!(
            "{what} {rank} names no animation: the document has {}",
            animations.len()
        ))),
        Some(ClipChoice::Name(name)) => match named_clip((animations, by_node), posed, name) {
            Some(rank) => Ok(Some(rank)),
            None if (animations.iter()).any(|clip| clip["name"].as_str() == Some(name)) => Ok(None),
            None => Err(OPTIONS.bad(format!("{what} {name:?} names no animation"))),
        },
        None => Ok(by_node.first_moving(posed, |_| true)),
    }
}

/// The first clip named `name` that moves one of `joints`, a skin's nodes: two rigs, or a world's
/// two actors, each hold their own `Walk`.
fn named_clip(
    (animations, by_node): (&[Value], &ClipsByNode),
    joints: &BTreeSet<usize>,
    name: &str,
) -> Option<usize> {
    by_node.first_moving(joints, |rank| {
        animations[rank]["name"].as_str() == Some(name)
    })
}

/// `bounds` with its half extent times `scale` about its centre.
pub(super) fn scaled(bounds: &[f64; 6], scale: f64) -> [f64; 6] {
    let (low, high) = (
        [bounds[0], bounds[1], bounds[2]],
        [bounds[3], bounds[4], bounds[5]],
    );
    let middle = centre(low, high);
    let half: [f64; 3] = std::array::from_fn(|axis| (high[axis] - low[axis]) * 0.5 * scale);
    std::array::from_fn(|at| {
        if at < 3 {
            middle[at] - half[at]
        } else {
            middle[at - 3] + half[at - 3]
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A clip named `name` turning node `node`.
    fn clip(name: &str, node: usize) -> Value {
        json!({"name": name, "channels": [{"sampler": 0, "target": {"node": node, "path": "rotation"}}]})
    }

    fn named(name: &str) -> SkinnedInstance {
        SkinnedInstance {
            clip: Some(ClipChoice::Name(name.into())),
            ..SkinnedInstance::default()
        }
    }

    // Behaviour: a clip named is the first of that name that moves the skin — two rigs, or two
    // actors of a world, each hold their own `Walk` —; one that moves none of its joints plays
    // nothing, the object left plain, ranked or named; refused when none is so named.
    #[test]
    fn a_clip_named_is_the_first_moving_the_skin() {
        let clips = [
            clip("Walk", 0),
            clip("Walk", 1),
            clip("Idle", 1),
            clip("Idle", 0),
        ];
        let skin = |joint: usize| BTreeSet::from([joint]);
        let by_node = ClipsByNode::of(&clips, 2);
        let walk = |joint| chosen(5, &named("Walk"), (&clips, &by_node), &skin(joint)).ok();
        assert_eq!(
            (walk(0), walk(1), walk(2)),
            (Some(Some(0)), Some(Some(1)), Some(None))
        );
        let ranked = |rank, joint| {
            let instance = SkinnedInstance {
                clip: Some(ClipChoice::Rank(rank)),
                ..SkinnedInstance::default()
            };
            chosen(5, &instance, (&clips, &by_node), &skin(joint)).ok()
        };
        assert_eq!(
            (ranked(0, 0), ranked(0, 1)),
            (Some(Some(0)), Some(None)),
            "a rank moving nothing"
        );
        // A clip posing a node between the joints and the frame moves the skin too.
        let helper = SkinnedInstance {
            clip: Some(ClipChoice::Rank(0)),
            ..SkinnedInstance::default()
        };
        let chain = BTreeSet::from([0, 1]);
        let posed = chosen(5, &helper, (&clips, &by_node), &chain).ok();
        assert_eq!(posed, Some(Some(0)), "a helper's clip");
        let idle = |joint| chosen(5, &named("Idle"), (&clips, &by_node), &skin(joint)).ok();
        assert_eq!(
            (idle(0), idle(1)),
            (Some(Some(3)), Some(Some(2))),
            "each skin's own Idle"
        );
        // None named, the first clip moving one of the skin's chain: a helper's among them.
        let first = |posed: &BTreeSet<usize>| {
            chosen(5, &SkinnedInstance::default(), (&clips, &by_node), posed).ok()
        };
        assert_eq!(
            (first(&chain), first(&skin(1))),
            (Some(Some(0)), Some(Some(1)))
        );
        let none =
            chosen(5, &named("Run"), (&clips, &by_node), &skin(0)).expect_err("no such name");
        assert!(
            none.message.contains("names no animation"),
            "{}",
            none.message
        );
    }
}
