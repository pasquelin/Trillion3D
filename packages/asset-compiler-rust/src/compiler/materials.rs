use crate::compiler::cache::format::SOURCE_FORMAT_VERSION;
use crate::*;

/// The oracle's albedo palette: only the oracle reads it.
#[cfg(any(test, feature = "oracle"))]
pub mod albedo;
mod factors;
pub(crate) mod textures;
pub(crate) use factors::{triple, AlphaMode, MaterialFactors, ALPHA_CUTOFF_DEFAULT};

pub(crate) fn transmissive_material(material: Option<&Value>) -> bool {
    material.is_some_and(|m| MaterialFactors::of(m).transmission > 0.0)
}

/// The cutoff of a material the engine draws with a coverage test, or `None` when it draws it
/// opaque. A `MASK` cutoff at or under 0 cuts nothing: the engine draws it opaque
/// (`alphaTest > 0`, `collectWebgpuMaterialTextures`), and so does a mode glTF does not name,
/// which the material table writes `OPAQUE` (`tables/materials.rs`). A transmissive
/// `BLEND` tints what crosses it by its base colour whatever its alpha
/// (`webgpu/water/compositeWgsl.ts`): it draws the RGB under alpha 0 too. Any other `BLEND` takes
/// coverage, at no cutoff of its own (`None` inside). The traced surfaces (`trace/surface/material.rs`)
/// and the volumetric lightmap's bake (`volumetric_lightmap/bake/world.rs`) judge by it.
pub(crate) fn coverage_cutoff(material: &Value) -> Option<Option<f32>> {
    match AlphaMode::of(material) {
        AlphaMode::Mask(cutoff) => (cutoff as f32 > 0.0).then_some(Some(cutoff as f32)),
        AlphaMode::Blend => (!transmissive_material(Some(material))).then_some(None),
        AlphaMode::Opaque => None,
    }
}

/// The coordinate set a `textureInfo` samples: its `KHR_texture_transform`'s `texCoord` when that
/// names one, else its own `texCoord`, else 0.
pub(crate) fn sampled_set(info: &Value) -> u64 {
    let named = |t: Option<&Value>| t.and_then(Value::as_u64);
    let transform = info
        .get("extensions")
        .and_then(|e| e.get("KHR_texture_transform"));
    named(transform.and_then(|t| t.get("texCoord")))
        .or_else(|| named(info.get("texCoord")))
        .unwrap_or(0)
}

pub(crate) fn relative_image_uri(uri: &str) -> bool {
    !uri.is_empty() && !uri.starts_with("data:") && !uri.starts_with('/') && !uri.contains("://")
}
pub(crate) fn rewrite_images(
    source: &mut Value,
    resource_base: &str,
    view_map: &BTreeMap<usize, usize>,
) -> Result<()> {
    let Some(images) = source.get_mut("images").and_then(Value::as_array_mut) else {
        return Ok(());
    };
    let base = resource_base.trim_end_matches('/');
    for image in images {
        if let Some(uri) = image.get("uri").and_then(Value::as_str) {
            image["uri"] = served_uri(uri, base).map_or(Value::Null, Value::String);
        }
        remap_view_refs(image, "image.bufferView", view_map)?;
    }
    Ok(())
}

/// The address a viewer reads a published image at: a `data:` URI as written, a relative one
/// under the resource base. Any other — absolute, remote, climbing out of the source, or carrying
/// a control character the browser would drop before resolving it — names no file of the source:
/// the compiler never read it (`support::uri::resolve_under`), and a viewer must not fetch it, so
/// its address is published `null`: the image reads as a missing one.
fn served_uri(uri: &str, base: &str) -> Option<String> {
    if uri.starts_with("data:") {
        return Some(uri.to_string());
    }
    let confined = crate::support::uri::relative_path(uri).is_ok();
    (confined && !uri.contains(char::is_control)).then(|| format!("{base}/{uri}"))
}
pub(crate) fn validate_manifest(manifest: &Value) -> Result<()> {
    if manifest.get("status").and_then(Value::as_str) != Some("ready") {
        return Err(CompilerError::new(
            "SOURCE_NOT_READY",
            "Source manifest is not ready",
        ));
    }
    if let Some(version) = manifest.get("formatVersion").and_then(Value::as_u64) {
        if version != SOURCE_FORMAT_VERSION as u64 {
            return Err(CompilerError::new(
                "UNSUPPORTED_FORMAT",
                format!("Expected {SOURCE_FORMAT_VERSION}, received {version}"),
            ));
        }
    }
    Ok(())
}
pub(crate) fn verify_sidecar(declared: Option<&Value>, uri: &str, actual: &str) -> Result<()> {
    let Some(manifest) = declared else {
        return Ok(());
    };
    let Some(sidecars) = manifest
        .get("runtime")
        .and_then(|r| r.get("sidecars"))
        .and_then(Value::as_array)
    else {
        return Ok(());
    };
    let sidecar = sidecars
        .iter()
        .find(|v| v.get("file").and_then(Value::as_str) == Some(uri))
        .ok_or_else(|| invalid("buffer sidecar hash is required"))?;
    if actual
        != sidecar
            .get("sha256")
            .and_then(Value::as_str)
            .ok_or_else(|| invalid("sidecar.sha256 is required"))?
    {
        return Err(CompilerError::new(
            "SOURCE_HASH_MISMATCH",
            "Binary hash differs from manifest",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Behaviour: the published scene names an image only under the resource base, or inline;
    // an address that is absolute, remote or outside the source is published `null`.
    #[test]
    fn only_images_of_the_source_keep_an_address() {
        let uris = [
            "textures/wall.png",
            "a%20b.png",
            "data:image/png;base64,AAAA",
            "https://example.com/x.png",
            "//example.com/x.png",
            "/x.png",
            "../x.png",
            "%2e%2e/x.png",
            "a/../../x.png",
            "a\tb.png",
        ];
        let images: Vec<Value> = uris.iter().map(|uri| json!({ "uri": uri })).collect();
        let mut source = json!({ "images": images });
        rewrite_images(&mut source, "/assets/", &BTreeMap::new()).expect("rewritten");
        let published: Vec<Value> = source["images"]
            .as_array()
            .expect("images")
            .iter()
            .map(|image| image["uri"].clone())
            .collect();
        let mut expected = vec![
            json!("/assets/textures/wall.png"),
            json!("/assets/a%20b.png"),
            json!("data:image/png;base64,AAAA"),
        ];
        expected.resize(uris.len(), Value::Null);
        assert_eq!(published, expected);
    }
}
