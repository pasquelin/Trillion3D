//! The layers a node names itself — its mark, its world actor's layer —, read against the job's:
//! one that names none of them is dropped and told, never refused, as loading at best leaves out
//! what does not read (`Hlod::dropped_layers`).
use super::super::parse::{extra, mark_of, node_of};
use super::*;
use crate::compiler::args::name_match::name_of;
use crate::plugins::scene::WORLD_SETTING_DROPPED;
use std::collections::BTreeSet;

/// A node's mark naming no layer of the job: dropped, the node assigned as one without
/// (`Hlod::assigned`).
const MARK_DROPPED: &str = "hlod-mark-dropped";

/// The rank of a layer a node names, or why it names none of the job's.
type Named = std::result::Result<usize, String>;

impl Hlod {
    /// The layer node `node`'s mark names (`HLOD_MARK`, `entry`), none without a mark: its rank,
    /// or why it names none (`layer_of`).
    pub(super) fn mark_layer(&self, entry: Option<&Value>, node: usize) -> Option<Named> {
        let at = || named_at(entry, node, HLOD_MARK);
        mark_of(entry).map(|mark| self.layer_of(mark, at, "marks"))
    }

    /// The layer the world actor that poured `entry`, node `node`, names (`ACTOR_LAYER_EXTRA`), as
    /// a mark names one, whatever decides the node: its rank, or why it names none (`layer_of`);
    /// none for a node no actor with a layer poured, or in a job naming no HLOD, where it names
    /// nothing.
    pub(super) fn actor_layer(&self, entry: Option<&Value>, node: usize) -> Option<Named> {
        let at = || named_at(entry, node, ACTOR_LAYER_EXTRA);
        let layer = extra(entry, ACTOR_LAYER_EXTRA).filter(|_| !self.layers.is_empty());
        layer.map(|layer| self.layer_of(layer, at, "names"))
    }

    /// The layers `g`'s nodes name that the job drops, each read as none (`assigned`): every mark
    /// and every world actor's layer that names no layer of the job — no text, a name none of its
    /// layers bears, a mark in a job naming no HLOD —, as the code it is told under, the actor's
    /// `world-actor-setting-dropped` or a mark's own, and why; each told once, an actor's layer
    /// once whatever the nodes it poured.
    pub fn dropped_layers(&self, g: &Value) -> Vec<(&'static str, String)> {
        let nodes = g.get("nodes").and_then(Value::as_array).map_or(0, Vec::len);
        let mut told = BTreeSet::new();
        let mut dropped = Vec::new();
        for node in 0..nodes {
            let entry = node_of(g, node);
            let named = [
                (MARK_DROPPED, self.mark_layer(entry, node)),
                (WORLD_SETTING_DROPPED, self.actor_layer(entry, node)),
            ];
            for (code, why) in named
                .into_iter()
                .filter_map(|(code, read)| Some((code, read?.err()?)))
            {
                if told.insert(why.clone()) {
                    dropped.push((code, format!("{why}: ignored")));
                }
            }
        }
        dropped
    }

    /// The rank of the layer `named` names (`does` it, a mark marking, an actor naming), or why it
    /// names none, as `at` names where it was read: no text, no layer of the job, or a mark in a
    /// job naming no HLOD. The label is built for a drop alone.
    fn layer_of(&self, named: &Value, at: impl Fn() -> String, does: &str) -> Named {
        let Some(word) = named.as_str() else {
            return Err(format!("{} {does} {named}, which is no text", at()));
        };
        if self.layers.is_empty() {
            return Err(format!(
                "{} {does} {word}, but the job names no {HLOD_FIELD}",
                at()
            ));
        }
        (self.layers.iter().position(|l| l.name == word)).ok_or_else(|| {
            let names: Vec<&str> = self.layers.iter().map(|l| l.name.as_str()).collect();
            format!(
                "{} {does} {word}, which is none of {}",
                at(),
                names.join(", ")
            )
        })
    }
}

/// Where node `node` (`entry`) names a layer under `key`, for a drop: its world actor's
/// `settings.hlod` for the actor's layer, else the node, its actor beside it, and its `extras` key.
fn named_at(entry: Option<&Value>, node: usize, key: &str) -> String {
    let actor = extra(entry, ACTOR_EXTRA).and_then(Value::as_str);
    match actor {
        Some(actor) if key == ACTOR_LAYER_EXTRA => {
            format!("world actor \"{actor}\": settings.{HLOD_MARK}")
        }
        _ => {
            let label = name_of(entry).map_or(format!("node {node}"), |n| format!("node {n}"));
            let actor = actor.map(|actor| format!(" (world actor \"{actor}\")"));
            format!("{label}{}: extras.{key}", actor.unwrap_or_default())
        }
    }
}
