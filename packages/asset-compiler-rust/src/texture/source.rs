use super::*;

/// `inspect` over the source bytes of an image, borrowed, and where they come from, the named
/// view as `source.gltf` publishes it.
pub(super) fn image_bytes<T>(
    inputs: &PreviewInputs<'_>,
    image: &Value,
    inspect: impl FnOnce(&[u8], PreviewSource) -> std::result::Result<T, &'static str>,
) -> std::result::Result<T, &'static str> {
    with_image_bytes(
        inputs.g,
        inputs.bin,
        inputs.image_root,
        image,
        |bytes, view| {
            let Some(view) = view else {
                return inspect(bytes, PreviewSource::Uri);
            };
            // Provenance names the view as `source.gltf` publishes it, not the input one.
            let mapped = *inputs
                .view_map
                .get(&view)
                .ok_or("image-buffer-view-not-copied")?;
            let mapped = u32::try_from(mapped).map_err(|_| "image-buffer-view-invalid")?;
            inspect(bytes, PreviewSource::BufferView(mapped))
        },
    )
}

/// Inspect mapped or already resident bytes without allocating the encoded file again.
/// Like every mapped compiler input, the source must stay unchanged during its cook.
pub(crate) fn with_image_bytes<T>(
    g: &Value,
    bin: &[u8],
    image_root: &Path,
    image: &Value,
    inspect: impl FnOnce(&[u8], Option<usize>) -> std::result::Result<T, &'static str>,
) -> std::result::Result<T, &'static str> {
    if let Some(view) = image.get("bufferView").and_then(Value::as_u64) {
        let view = view as usize;
        let descriptor = g
            .get("bufferViews")
            .and_then(Value::as_array)
            .and_then(|views| views.get(view))
            .ok_or("image-buffer-view-out-of-bounds")?;
        let offset = descriptor
            .get("byteOffset")
            .and_then(Value::as_u64)
            .unwrap_or(0) as usize;
        let length = descriptor
            .get("byteLength")
            .and_then(Value::as_u64)
            .ok_or("image-buffer-view-invalid")? as usize;
        let end = offset
            .checked_add(length)
            .ok_or("image-buffer-view-invalid")?;
        let bytes = bin
            .get(offset..end)
            .ok_or("image-buffer-view-out-of-bounds")?;
        return inspect(bytes, Some(view));
    }
    let uri = image
        .get("uri")
        .and_then(Value::as_str)
        .ok_or("image-without-source")?;
    let path = crate::support::uri::resolve_under(image_root, uri)?;
    let bytes = match crate::map_source(&path) {
        Ok(bytes) => bytes,
        Err(_) if fs::metadata(&path).is_ok_and(|m| m.len() == 0) => return inspect(&[], None),
        Err(_) => return Err("image-missing"),
    };
    inspect(&bytes, None)
}

/// The fingerprint of each image the compilation reads, by image index, taken once before any
/// step reads it: the cache key names the linked ones (`compiler::cache::identity`), the bake
/// addresses its files by it. Every image the scene cites by URI is in —
/// identity covers an unused one too, absent or not —, and every image an atlas texture of a used
/// material reads. `None` is an image whose bytes do not read, or one no step reads. Beside them,
/// by the path the job names them by, the images the job's material graphs read
/// (`with_graph_images`).
pub(crate) struct ImageShas(Vec<Option<String>>, BTreeMap<String, Option<String>>);

/// The fingerprint of each of `uris`, an image a material graph of the job reads
/// (`GraphBake::images`), by its path under `image_root`, side by side on the caller's pool;
/// `None` for one whose bytes do not read: what the job's key and an HLOD cell's read of it.
pub(crate) fn graph_image_shas(
    uris: &BTreeSet<&str>,
    image_root: &Path,
) -> BTreeMap<String, Option<String>> {
    (uris.par_iter())
        .map(|&uri| {
            let image = serde_json::json!({ "uri": uri });
            let sha = with_image_bytes(&Value::Null, &[], image_root, &image, |b, _| Ok(hash(b)));
            (uri.to_owned(), sha.ok())
        })
        .collect()
}

impl ImageShas {
    /// The table of a scene no step reads an image of.
    #[cfg(test)]
    pub(crate) const EMPTY: &'static Self = &Self(Vec::new(), BTreeMap::new());

    /// Hashes the images side by side on the caller's pool, each from its borrowed bytes — a
    /// slice of the mapped binary or file —, never copied.
    pub(crate) fn of(
        g: &Value,
        bin: &[u8],
        image_root: &Path,
        used_materials: &BTreeSet<usize>,
    ) -> Self {
        let Some(images) = g.get("images").and_then(Value::as_array) else {
            return Self(Vec::new(), BTreeMap::new());
        };
        let textures = g.get("textures").and_then(Value::as_array);
        let read: BTreeSet<usize> = super::collect::atlas_textures(g, used_materials)
            .iter()
            .filter_map(|entry| super::binding::texture_image(textures?.get(entry.texture)?))
            .map(|image| image as usize)
            .collect();
        let _t = crate::support::perf::Timer::new(crate::support::perf::Phase::ImageHash);
        Self(
            images
                .par_iter()
                .enumerate()
                .map(|(index, image)| {
                    (image.get("uri").is_some() || read.contains(&index))
                        .then(|| with_image_bytes(g, bin, image_root, image, |b, _| Ok(hash(b))))?
                        .ok()
                })
                .collect(),
            BTreeMap::new(),
        )
    }

    /// The table with the fingerprint of each of `uris`, an image a material graph of the job
    /// reads (`GraphBake::images`), by its path under `image_root`, side by side on the caller's
    /// pool; `None` for one whose bytes do not read.
    pub(crate) fn with_graph_images(mut self, uris: &BTreeSet<&str>, image_root: &Path) -> Self {
        self.1 = graph_image_shas(uris, image_root);
        self
    }

    /// The fingerprint of the image a material graph reads at `uri`, when it was read.
    pub(crate) fn graph_image(&self, uri: &str) -> Option<&str> {
        self.1.get(uri)?.as_deref()
    }

    /// The fingerprint of image `index`, when it was read.
    pub(crate) fn get(&self, index: usize) -> Option<&str> {
        self.0.get(index)?.as_deref()
    }
}
