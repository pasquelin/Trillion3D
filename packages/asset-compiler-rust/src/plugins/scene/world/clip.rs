//! The clip a node an actor pours chooses, its rank the actor's own copy's.
use super::*;
use crate::compiler::args::objects::ClipChoice;
use serde_json::Map;

/// The setting a node's clip choice lies under.
const SETTING: &str = crate::SKINNED_INSTANCE_SETTING;
/// The key of its clip under it.
const CLIP: &str = crate::SKINNED_INSTANCE_SETTINGS[0];

/// What a clip setting of a node an actor pours names of its model: a clip by its rank, a clip's
/// name, or no animation of it.
#[derive(Clone, Copy)]
enum Chosen {
    Rank(usize),
    Named,
    Missing,
}

impl Model {
    /// What the clip `extras` chooses (`skinnedInstance.clip`, read as `ClipChoice` reads it)
    /// names of the model (`Chosen`): none for no choice, or one that is neither a name nor a rank.
    fn chosen(&self, extras: &Map<String, Value>) -> Option<Chosen> {
        let count = array(&self.poured.gltf, "animations").len();
        Some(match ClipChoice::of(extras.get(SETTING)?.get(CLIP)?)? {
            ClipChoice::Rank(rank) if rank < count => Chosen::Rank(rank),
            ClipChoice::Name(name) if self.names.contains(&name) => Chosen::Named,
            _ => Chosen::Missing,
        })
    }

    /// Rewrites the clip rank `extras` chooses as the rank of the actor's own copy, the actor's
    /// clips starting at `base`: a rank names the model's clips, never the world's, and one naming
    /// no clip of the model is taken out, never sent to another actor's. A name stays: the bank
    /// plays the first clip of that name moving the node's skin (`named_clip`), the actor's own
    /// copy, as no other actor's clip moves its nodes. Nothing else is read: a node drawing no mesh
    /// through a skin plays no clip (`own_clip`).
    pub(super) fn own_rank(&self, extras: &mut Map<String, Value>, base: usize) {
        let chosen = self.chosen(extras);
        set_rank(extras, chosen, base);
    }

    /// `own_rank` for `node`, a node the actor pours; one drawing a mesh through a skin plays the
    /// clip its setting chooses, as compiling the model alone plays it. A rank or a name naming no
    /// animation of the model is not followed, its setting taken out: why, naming the actor's
    /// settings or its model's node.
    pub(super) fn own_clip(
        &self,
        actor: &Actor,
        (node, extras): (&Value, &mut Map<String, Value>),
        base: usize,
    ) -> Option<String> {
        let chosen = self.chosen(extras);
        let skinned = node["mesh"].is_u64() && node["skin"].is_u64();
        if !(skinned && matches!(chosen, Some(Chosen::Missing))) {
            set_rank(extras, chosen, base);
            return None;
        }
        let instance = extras.get_mut(SETTING).and_then(Value::as_object_mut);
        let clip = instance.and_then(|instance| instance.remove(CLIP));
        let why = format!(
            "{SETTING}.{CLIP} {} names no animation of its model: not followed",
            clip.unwrap_or_default()
        );
        Some(match actor.sets(SETTING) {
            true => format!("its {why}"),
            false => {
                let name = node["name"].as_str().unwrap_or_default();
                format!("its model's node {name:?}: extras.{why}")
            }
        })
    }
}

/// The clip rank `extras` chooses, `chosen`, written as the actor's copy's (`own_rank`).
fn set_rank(extras: &mut Map<String, Value>, chosen: Option<Chosen>, base: usize) {
    let Some(instance) = extras.get_mut(SETTING).and_then(Value::as_object_mut) else {
        return;
    };
    if !instance.get(CLIP).is_some_and(Value::is_u64) {
        return;
    }
    match chosen {
        Some(Chosen::Rank(rank)) => {
            instance.insert(CLIP.into(), json!(base + rank));
        }
        _ => {
            instance.remove(CLIP);
        }
    }
}
