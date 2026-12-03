//! What the job's material graphs tell beyond the graph a material is drawn by
//! (`MaterialOptions::graph`): the graph each material of a scene wears, as the job wrote it, which
//! keeps a material a graph draws apart from an equivalent plain one and fingerprints it in an
//! HLOD cell's key (`graph_marks`), and the images every graph reads, which the job fingerprints
//! once beside the scene's (`graph_images`, `texture::source::ImageShas`); and the graph drawing
//! a material of a scene by its rank (`graph_of`).
use super::super::graphs::GraphBake;
use super::super::name_match::name_of;
use super::super::*;
use super::MaterialOptions;
use std::collections::BTreeSet;
use std::sync::Arc;

impl MaterialOptions {
    /// The graph the job draws material `id` of `g` by, by that material's name
    /// (`MaterialOptions::graph`); none for a material `g` does not define or no graph draws.
    pub(crate) fn graph_of(&self, g: &Value, id: u64) -> Option<&Arc<GraphBake>> {
        self.graph(name_of(g.pointer(&format!("/materials/{id}")))?)
    }

    /// The graph the job names for each material of `g`, by its rank, as the job wrote it —
    /// `Null` for a material no graph draws —: what keeps two materials of one definition apart
    /// when one of them is drawn by a graph (`merge::classes`), and what an HLOD cell's key reads
    /// of it.
    pub(crate) fn graph_marks(&self, g: &Value) -> Vec<Value> {
        let materials = g
            .get("materials")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        let named = self.identity.get(MATERIALS_FIELD);
        (materials.iter())
            .map(|material| {
                (name_of(Some(material)))
                    .filter(|name| self.graph(name).is_some())
                    .and_then(|name| named?.get(name)?.get(GRAPH_SETTING))
                    .cloned()
                    .unwrap_or(Value::Null)
            })
            .collect()
    }

    /// Every image the job's graphs read (`GraphBake::images`), each once.
    pub(crate) fn graph_images(&self) -> BTreeSet<&str> {
        (self.graphs().iter())
            .flat_map(|(_, graph)| graph.images())
            .collect()
    }
}
