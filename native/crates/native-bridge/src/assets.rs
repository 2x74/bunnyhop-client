//! Existing Source render/content builders exposed without a browser-owned renderer.
use super::*;
use bunnyhop_core::{props, studio};
use crate::light_switches::LightSwitches;
/// An overlay or infodecal group (core dressing.rs DressGroup), its material an index into bh_materials.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhDressingGroup {
    pub material: u32,
    pub first_index: u32,
    pub index_count: u32,
    /// 0 = overlay, 1 = decal; drawn in this order, overlays by `order`.
    pub kind: u32,
    pub order: u32,
    pub sky3d: u32,
}
/// What the world shader needs beyond BhMaterial (parallel to it): Source's DecalModulate blend, and `$selfillum`
/// with its tint (the base texture's alpha is the mask).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhMaterialLook {
    pub decal_modulate: u32,
    pub selfillum: u32,
    pub selfillum_tint: [f32; 3],
    /// `$spriteorientation`: 0 vp_parallel (the default), 1 parallel_upright, 2 oriented.
    pub sprite_orientation: u32,
}
/// A sprite, light glow or spotlight (core dressing.rs Glow), its material an index into bh_materials.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhDressingGlow {
    /// 0 sprite (env_sprite / env_glow), 1 light glow (env_lightglow), 2 spotlight (point_spotlight).
    pub kind: u32,
    pub material: u32,
    pub origin: [f32; 3],
    pub color: [f32; 3],
    pub alpha: f32,
    pub render_mode: u32,
    pub render_fx: u32,
    pub size: f32,
    pub size2: f32,
    pub dir: [f32; 3],
    pub dist: [f32; 4],
    pub spawnflags: u32,
    pub parent_model: i32,
    pub parent_origin: [f32; 3],
    pub parent_angles: [f32; 3],
}
/// The world fog as the website draws it (depth-fog.ts): colours 0..255, view-depth start and end, max density.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhWorldFog {
    pub blend: u32,
    pub color: [f32; 3],
    pub color2: [f32; 3],
    pub dir: [f32; 3],
    pub start: f32,
    pub end: f32,
    pub max_density: f32,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhSkyInfo {
    pub origin: [f32; 3],
    pub scale: f32,
    pub area: u32,
    pub fog_enable: u32,
    pub fog_blend: u32,
    pub fog_color: [f32; 3],
    pub fog_color2: [f32; 3],
    pub fog_dir: [f32; 3],
    pub fog_start: f32,
    pub fog_end: f32,
    pub fog_max_density: f32,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhMaterialExtra {
    pub texture2: i32,
    pub detail: i32,
    pub detail_scale: f32,
    pub detail_blend: f32,
    pub fog_start: f32,
    pub fog_end: f32,
    pub above_water: u32,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhLandingPiece {
    pub start: [f32; 3],
    pub velocity: [f32; 3],
    pub acceleration: [f32; 3],
    pub seconds: f32,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhLandingPrediction {
    pub kind: u32,
    pub traces: u32,
    pub piece_count: u32,
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub seconds: f32,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhPropGroup {
    pub material: u32,
    pub first_index: u32,
    pub index_count: u32,
    pub sky3d: u32,
    pub entity: i32,
}
pub struct Assets {
    pub surfaces: surfaces::Grid,
    pub sky_groups: Vec<BhGroup>,
    pub sky_materials: Vec<i32>,
    pub sky_name: CString,
    pub extras: Vec<BhMaterialExtra>,
    pub material_names: CString,
    pub texinfo_drawn: Vec<bool>,
    pub overlay: CString,
    pub overlay_states: Vec<u32>,
    pub effect_states: Vec<u32>,
    pub light_styles: Option<bunnyhop_core::lightmap::StyleAtlas>,
    pub light_switches: Option<LightSwitches>,
    pub floor: Vec<BhFloorWeapon>,
    pub props: props::PropMesh,
    /// The map's light on each prop vertex (core prop_light.rs), linear RGB; -1 where there is none. Empty on maps
    /// drawn fullbright.
    pub prop_light: Vec<f32>,
    pub dressing_groups: Vec<BhDressingGroup>,
    pub dressing_glows: Vec<BhDressingGlow>,
    pub material_looks: Vec<BhMaterialLook>,
    pub prop_groups: Vec<BhPropGroup>,
    pub water: CString,
    pub bytes: Vec<u8>,
    pub models: Vec<studio::StudioModel>,
    pub model_info: Vec<CString>,
    pub anim: Vec<f32>,
}
pub(super) const CRASH_BSP_SHA: &str =
    "c2b3bc1e5a3f2507df4b7aa6ed71af7c2ac38edb12c41939547d25268ec9613e";

pub(super) fn crash_particle_materials(sha: &str) -> Vec<String> {
    if sha != CRASH_BSP_SHA {
        return Vec::new();
    }
    let data: serde_json::Value = serde_json::from_str(include_str!(
        "../../../apps/web/src/map-effects/crash-particles.json"
    ))
    .expect("synced Crash particle definitions");
    let mut names: Vec<_> = data
        .as_object()
        .unwrap()
        .values()
        .filter_map(|d| d["material"].as_str())
        .map(|name| {
            let name = vfs::normalize(name);
            let name = name.strip_prefix("materials/").unwrap_or(&name);
            name.strip_suffix(".vmt").unwrap_or(name).to_string()
        })
        .collect();
    names.sort();
    names.dedup();
    names
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_map_sha256(ctx: *const BhContext, out: *mut c_char) -> c_int {
    unsafe {
        read(ctx, 0, |c| {
            let Some(m) = &c.map else { return 0 };
            if out.is_null() {
                return 0;
            }
            ptr::copy_nonoverlapping(m.map_sha256.as_ptr().cast::<c_char>(), out, 64);
            out.add(64).write(0);
            1
        })
    }
}

// A wildcard remote listing claims nonexistent $cdmaterials candidates and masks valid later paths in the pakfile.
pub(super) fn loose_listing(
    root: &Path,
    check: &dyn Fn() -> Result<(), String>,
) -> Result<vfs::Listing, String> {
    let mut directories = vec![root.to_path_buf()];
    let mut paths = Vec::new();
    while let Some(directory) = directories.pop() {
        check()?;
        for entry in
            std::fs::read_dir(&directory).map_err(|e| format!("{}: {e}", directory.display()))?
        {
            check()?;
            let entry = entry.map_err(|e| e.to_string())?;
            let kind = entry.file_type().map_err(|e| e.to_string())?;
            if kind.is_dir() {
                directories.push(entry.path());
            } else if kind.is_file() {
                let path = entry.path();
                if let Some(relative) = path.strip_prefix(root).ok().and_then(Path::to_str) {
                    paths.push(relative.to_string());
                }
            }
        }
    }
    Ok(vfs::Listing::new("disk", paths))
}

pub fn fetch_pending(
    fs: &mut vfs::Vfs,
    root: Option<&Path>,
    loose: &mut HashMap<String, Rc<[u8]>>,
    attempted: &mut HashSet<String>,
) -> bool {
    let pending = fs.take_pending();
    let Some(root) = root else {
        return false;
    };
    let mut changed = false;
    for req in pending {
        if attempted.insert(req.path.clone()) {
            if let Some(bytes) = read_loose(root, &req.path) {
                loose.insert(req.path, bytes.into());
                changed = true;
            }
        }
    }
    if changed {
        remount(fs, loose);
    }
    changed
}
impl Map {
    pub fn content(&mut self, path: &str) -> Result<Vec<u8>, String> {
        let path = vfs::normalize(path);
        if self.vfs.read(&path).is_none() {
            if let Some(root) = &self.root {
                if let Some(bytes) = read_loose(root, &path) {
                    self.loose.insert(path.clone(), bytes.into());
                    remount(&mut self.vfs, &self.loose);
                }
            }
        }
        self.vfs
            .read(&path)
            .map(<[u8]>::to_vec)
            .ok_or_else(|| format!("content unavailable: {path}"))
    }
    pub fn texture_path(&mut self, path: &str) -> Result<BhImage, String> {
        if let Some(image) = self.take_prepared_texture(path) { return Ok(image); }
        self.texture.clear();
        let bytes = self.content(path)?;
        let payload = materials::texture_payload(&bytes, false, true)?;
        let l = payload.levels.first().ok_or("texture missing mip0")?;
        let width = l.width;
        let height = l.height;
        self.texture = payload
            .bytes
            .get(l.offset as usize..l.offset as usize + l.len as usize)
            .ok_or("invalid texture payload")?
            .to_vec();
        Ok(BhImage {
            rgba: self.texture.as_ptr(),
            byte_count: self.texture.len(),
            width,
            height,
        })
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhWeaponReport {
    pub flags: u32,
    pub active: u32,
    pub primary: u32,
    pub secondary: u32,
    pub knife: u32,
    pub clip: u32,
    pub clip_size: u32,
    pub reload_ticks: u32,
    pub burst: u32,
    pub floor_changed: u32,
    pub silencer: u32,
    pub silencer_ticks: u32,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhAttackReport {
    pub weapon: u32,
    pub mode: u32,
    pub hit: u32,
    pub start: [f32; 3],
    pub end: [f32; 3],
    pub normal: [f32; 3],
    pub entity: i32,
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_weapon_report(ctx: *mut BhContext, out: *mut BhWeaponReport) -> c_int {
    unsafe {
        call(ctx, |c| {
            let r = c.map()?.game.weapon_report();
            output(
                out,
                BhWeaponReport {
                    flags: r[0] as u32,
                    active: r[1] as u32,
                    primary: r[2] as u32,
                    secondary: r[3] as u32,
                    knife: r[4] as u32,
                    clip: r[5] as u32,
                    clip_size: r[6] as u32,
                    reload_ticks: r[7] as u32,
                    burst: r[8] as u32,
                    floor_changed: r[9] as u32,
                    silencer: r[10] as u32,
                    silencer_ticks: r[11] as u32,
                },
            )
        })
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_attack_report(ctx: *mut BhContext, out: *mut BhAttackReport) -> c_int {
    // Most ticks have no attack: that is an answer, not an error, so it doesn't build an error message every frame.
    let mut attacked = false;
    let status = unsafe {
        call(ctx, |c| {
            output(out, BhAttackReport::default())?;
            let Some(a) = c.map()?.game.attack else { return Ok(()) };
            attacked = true;
            output(
                out,
                BhAttackReport {
                    weapon: u32::from(a.weapon),
                    mode: u32::from(a.mode),
                    hit: u32::from(a.hit),
                    start: a.start,
                    end: a.end,
                    normal: a.normal,
                    entity: a.entity,
                },
            )
        })
    };
    c_int::from(status != 0 && attacked)
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_studio_load(ctx: *mut BhContext, path: *const c_char) -> u32 {
    let mut handle = 0;
    unsafe {
        call(ctx, |c| {
            let path = string(path)?;
            handle = c.map()?.load_studio(path)?;
            Ok(())
        })
    };
    handle
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_studio_info(
    ctx: *mut BhContext,
    handle: u32,
    count: *mut usize,
) -> *const c_char {
    let mut p = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let s = c
                .map()?
                .assets
                .model_info
                .get(handle.wrapping_sub(1) as usize)
                .ok_or("invalid studio handle")?;
            if !count.is_null() {
                output(count, s.as_bytes().len())?;
            }
            p = s.as_ptr();
            Ok(())
        })
    };
    p
}
macro_rules! studio_buffer {
    ($name:ident,$ty:ty,$field:ident) => {
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn $name(
            ctx: *mut BhContext,
            handle: u32,
            count: *mut usize,
        ) -> *const $ty {
            let mut p = ptr::null();
            let _ = unsafe { output(count, 0) };
            unsafe {
                call(ctx, |c| {
                    let s = &c
                        .map()?
                        .assets
                        .models
                        .get(handle.wrapping_sub(1) as usize)
                        .ok_or("invalid studio handle")?
                        .mesh
                        .$field;
                    if !count.is_null() {
                        output(count, s.len())?;
                    }
                    if !s.is_empty() {
                        p = s.as_ptr();
                    }
                    Ok(())
                })
            };
            p
        }
    };
}
studio_buffer!(bh_studio_vertices, f32, vertices);
studio_buffer!(bh_studio_indices, u32, indices);
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_studio_animation(
    ctx: *mut BhContext,
    handle: u32,
    animation: u32,
    count: *mut usize,
) -> *const f32 {
    let mut p = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let m = c.map()?;
            m.assets.anim = m
                .assets
                .models
                .get(handle.wrapping_sub(1) as usize)
                .ok_or("invalid studio handle")?
                .decode_anim(animation as usize)
                .ok_or("invalid studio animation")?;
            if !count.is_null() {
                output(count, m.assets.anim.len())?;
            }
            p = m.assets.anim.as_ptr();
            Ok(())
        })
    };
    p
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhFloorWeapon {
    pub entity: u32,
    pub weapon: u32,
    pub flags: u32,
    pub position: [f32; 3],
    pub angles: [f32; 3],
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_material_names_json(
    ctx: *mut BhContext,
    count: *mut usize,
) -> *const c_char {
    let mut p = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let s = &c.map()?.assets.material_names;
            if !count.is_null() {
                output(count, s.as_bytes().len())?;
            }
            p = s.as_ptr();
            Ok(())
        })
    };
    p
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_floor_weapons(
    ctx: *mut BhContext,
    count: *mut usize,
) -> *const BhFloorWeapon {
    let mut p = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let m = c.map()?;
            let out = &mut m.assets.floor;
            out.clear();
            m.game.floor_report(|it| {
                out.push(BhFloorWeapon {
                    entity: it.ent as u32,
                    weapon: u32::from(it.weapon),
                    flags: u32::from(it.flags),
                    position: it.position,
                    angles: it.angles,
                })
            });
            if !count.is_null() {
                output(count, out.len())?;
            }
            if !out.is_empty() {
                p = out.as_ptr();
            }
            Ok(())
        })
    };
    p
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_overlay_json(ctx: *mut BhContext, count: *mut usize) -> *const c_char {
    let mut result = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let m = c.map()?;
            let data=m.game.overlay_brushes(&m.assets.texinfo_drawn).into_iter().map(|b|serde_json::json!({"kind":b.kind,"entity":b.entity,"model":b.model,"flags":b.flags,"planes":b.planes.into_iter().map(|(n,d)|[n[0],n[1],n[2],d]).collect::<Vec<_>>()})).collect::<Vec<_>>();
            m.assets.overlay =
                CString::new(serde_json::to_string(&data).map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?;
            if !count.is_null() {
                output(count, m.assets.overlay.as_bytes().len())?;
            }
            result = m.assets.overlay.as_ptr();
            Ok(())
        })
    };
    result
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_overlay_states(ctx: *mut BhContext, count: *mut usize) -> *const u32 {
    let mut result = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let m = c.map()?;
            m.assets.overlay_states.clear();
            m.assets.overlay_states.extend(m.game.overlay_states());
            if !count.is_null() {
                output(count, m.assets.overlay_states.len())?;
            }
            result = m.assets.overlay_states.as_ptr();
            Ok(())
        })
    };
    result
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_predict_landing(
    ctx: *mut BhContext,
    position: *const f32,
    velocity: *const f32,
    crouched: u32,
    max_seconds: f32,
    out: *mut BhLandingPrediction,
    pieces: *mut BhLandingPiece,
    capacity: usize,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            let position = input(position.cast::<[f32; 3]>())?;
            let velocity = input(velocity.cast::<[f32; 3]>())?;
            finite(&position)?;
            finite(&velocity)?;
            finite(&[max_seconds])?;
            let game = &c.map()?.game;
            let prediction = game.predict_landing(position, velocity, crouched != 0, max_seconds);
            if prediction.pieces.len() > capacity || (!prediction.pieces.is_empty() && pieces.is_null()) {
                return Err("landing prediction buffer too small".into());
            }
            if !prediction.pieces.is_empty() {
                let target = std::slice::from_raw_parts_mut(pieces, capacity);
                for (out, piece) in target.iter_mut().zip(&prediction.pieces) {
                    *out = BhLandingPiece {
                        start: piece.start,
                        velocity: piece.velocity,
                        acceleration: piece.acceleration,
                        seconds: piece.seconds,
                    };
                }
            }
            output(
                out,
                BhLandingPrediction {
                    kind: prediction.kind,
                    traces: prediction.traces,
                    piece_count: prediction.pieces.len() as u32,
                    position: prediction.position,
                    normal: prediction.normal,
                    seconds: prediction.seconds,
                },
            )?;
            Ok(())
        })
    }
}

/// Pairs of entity index and enabled flag. Valid until the next call on this context.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_effect_states(ctx: *mut BhContext, count: *mut usize) -> *const u32 {
    let mut result = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe { call(ctx, |c| {
        let m = c.map()?;
        m.assets.effect_states.clear();
        for (entity, enabled) in m.game.effect_states() {
            m.assets.effect_states.extend([entity as u32, u32::from(enabled)]);
        }
        if !count.is_null() { output(count, m.assets.effect_states.len())?; }
        result = m.assets.effect_states.as_ptr();
        Ok(())
    }) };
    result
}

impl Map {
    /// Recomposes the atlas when a switchable light's style changed value; true when the atlas changed.
    pub(super) fn refresh_light_styles(&mut self) -> bool {
        let Some(styles) = self.assets.light_styles.as_mut() else { return false };
        let first = self.assets.light_switches.is_none();
        let switches = self.assets.light_switches.get_or_insert_with(|| LightSwitches::new(&self.game));
        let now = switches.read(&self.game);
        if first {
            let on = now.levels.map(|level| level.map(|v| v.on));
            styles.prepare_switches(&now.values, &on, self.mesh.lightmap.hdr);
        }
        if !switches.take(&now.values) {
            return false;
        }
        // Models take the switched lights too (core lighting.rs style_light / style_full): how far each style is above
        // its spawn value now, and with its lights on.
        if let Some(lighting) = self.mesh.lighting.as_mut() {
            for (style, level) in now.levels.iter().enumerate() {
                if let Some(level) = level {
                    lighting.style_light[style] = (level.now - level.spawn).max(0.);
                    lighting.style_full[style] = (level.on - level.spawn).max(0.);
                }
            }
        }
        styles.apply(&mut self.mesh.lightmap, &now.values)
    }

    /// Where the last recompose rewrote the atlas, as (x, y, width, height) rectangles.
    fn changed_lightmap_rects(&self) -> &[u32] {
        match self.assets.light_styles.as_ref() {
            Some(styles) => styles.changed_rects().as_flattened(),
            None => &[],
        }
    }
}
/// Read after the first bh_lightmap call. Only maps with precomputed light changes need a warm spare.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_lightmap_has_switch_cache(ctx: *mut BhContext) -> c_int {
    let mut prepared = false;
    let success = unsafe {
        call(ctx, |c| {
            let styles = c.map()?.assets.light_styles.as_ref();
            prepared = styles.is_some_and(|s| s.has_switch_cache());
            Ok(())
        })
    };
    c_int::from(success == 1 && prepared)
}

/// Returns an updated atlas only when a switchable light changed. Zero means the caller keeps its texture.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_lightmap_update(ctx:*mut BhContext,out:*mut BhImage)->c_int {
    unsafe { bh_lightmap_update_rects(ctx, out, ptr::null_mut(), ptr::null_mut()) }
}
/// bh_lightmap_update, plus the rectangles that changed since bh_lightmap or the previous update, as (x, y, width,
/// height) texels, valid until the next call. A change can have none (a style that lights only models).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_lightmap_update_rects(
    ctx: *mut BhContext,
    out: *mut BhImage,
    rects: *mut *const u32,
    rect_count: *mut usize,
) -> c_int {
    unsafe { lightmap_rects(ctx, out, rects, rect_count, true) }
}

/// Borrow the last completed atlas and its rectangles again, without reading newer switch states.
/// The view ends at the next bridge call, just like bh_lightmap_update_rects.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_lightmap_last_rects(
    ctx: *mut BhContext,
    out: *mut BhImage,
    rects: *mut *const u32,
    rect_count: *mut usize,
) -> c_int {
    unsafe { lightmap_rects(ctx, out, rects, rect_count, false) }
}

unsafe fn lightmap_rects(
    ctx: *mut BhContext,
    out: *mut BhImage,
    rects: *mut *const u32,
    rect_count: *mut usize,
    refresh: bool,
) -> c_int {
    let mut changed = 0;
    let status = unsafe {
        call(ctx, |c| {
            let m = c.map()?;
            if refresh && !m.refresh_light_styles() {
                return Ok(());
            }
            let changed_rects = m.changed_lightmap_rects();
            let (first, count) = (changed_rects.as_ptr(), changed_rects.len() / 4);
            if !rects.is_null() {
                output(rects, first)?;
            }
            if !rect_count.is_null() {
                output(rect_count, count)?;
            }
            let a = &m.mesh.lightmap;
            let image = BhImage { rgba: a.rgba.as_ptr(), byte_count: a.rgba.len(), width: a.width, height: a.height };
            output(out, image)?;
            changed = 1;
            Ok(())
        })
    };
    if status == 0 { -1 } else { changed }
}
