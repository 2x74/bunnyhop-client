//! Bounded native decoder/playback of the existing BHR format; independent contexts and immutable
//! ghost frames share the same Rust Game and native style/timer pipeline as live play.
use super::*;
use serde_json::json;
use std::io::Read;
/// A 24-hour replay (recording::MAX_COMMANDS) at up to 15 bytes a tick, decompressed. Real runs use about 11.
const MAX_BYTES: usize = 256 << 20;
/// A 24-hour replay as stored: real runs compress to about 3 bytes a tick, 26 MiB at the cap.
const MAX_FILE_BYTES: usize = 64 << 20;
/// Every recording the native recorder can write (recording::MAX_COMMANDS, 24 hours at 100 tick).
const MAX_COMMANDS: usize = recording::MAX_COMMANDS as usize;
#[derive(Clone)]
pub struct Spawn {
    position: [f32; 3],
    yaw: f32,
    targetname: String,
    classname: String,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CosmeticEvent {
    pub tick: u32,
    pub kind: u8,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct BhReplayEvents {
    pub cosmetic: u32,
    pub inspect_signal: u32,
    pub inspect_held: u32,
}

pub struct Decoded {
    pub settings: BhSettings,
    pub style: String,
    pub options: BhRunOptions,
    pub zones: Vec<BhZone>,
    pub spawn: Option<Spawn>,
    pub commands: Vec<BhCmd>,
    pub checkpoints: Vec<(u32, [f32; 3], [f32; 3])>,
    pub segments: Vec<segments::Load>,
    pub map_sha: String,
    pub info: CString,
    pub cosmetic: Vec<CosmeticEvent>,
    pub inspect: Vec<CosmeticEvent>,
}
pub struct Playback {
    pub data: Decoded,
    pub index: usize,
    pub error: Option<String>,
    /// Loaded for watching from another build of this map (bh_replay_load_watch): re-simulated on this one, stopped
    /// with a plain line at the first desync, and never continued as practice.
    pub other_build: bool,
    pub(crate) keyframes: replay_keyframes::Keyframes,
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhGhostFrame {
    pub position: [f32; 3],
    pub velocity: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub view_offset_z: f32,
    pub tick: u32,
    pub flags: u32,
    pub weapon: u32,
}
pub struct Ghost {
    pub info: CString,
    pub frames: Vec<BhGhostFrame>,
    pub cosmetic: Vec<CosmeticEvent>,
    pub inspect: Vec<CosmeticEvent>,
    pub commands: Vec<BhCmd>,
}
struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self.at.checked_add(n).ok_or("replay size overflow")?;
        let b = self.bytes.get(self.at..end).ok_or("truncated replay")?;
        self.at = end;
        Ok(b)
    }
    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, String> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn f32(&mut self) -> Result<f32, String> {
        Ok(f32::from_bits(self.u32()?))
    }
    fn f64(&mut self) -> Result<f64, String> {
        Ok(f64::from_le_bytes(self.take(8)?.try_into().unwrap()))
    }
    fn str8(&mut self) -> Result<String, String> {
        let n = self.u8()? as usize;
        Ok(String::from_utf8_lossy(self.take(n)?).into_owned())
    }
    fn varint(&mut self) -> Result<u32, String> {
        let mut v = 0u32;
        for shift in (0..=28).step_by(7) {
            let b = self.u8()?;
            if shift == 28 && b & 0xf0 != 0 {
                return Err("bad replay varint".into());
            }
            v |= u32::from(b & 127) << shift;
            if b & 128 == 0 {
                return Ok(v);
            }
        }
        Err("bad replay varint".into())
    }
    fn signed(&mut self) -> Result<i32, String> {
        let v = self.varint()?;
        Ok(((v >> 1) as i32) ^ -((v & 1) as i32))
    }
    fn vec3(&mut self) -> Result<[f32; 3], String> {
        Ok([self.f32()?, self.f32()?, self.f32()?])
    }
}
impl Reader<'_> {
    fn cosmetics(&mut self, magic: u32) -> Vec<CosmeticEvent> {
        let at = self.at;
        let result = (|| {
            if self.u32()? != magic {
                return Err("absent trailer".to_string());
            }
            let n = self.varint()? as usize;
            if n > 20_000 || n.saturating_mul(2) > self.bytes.len().saturating_sub(self.at) {
                return Err("bad cosmetic count".to_string());
            }
            let mut out = Vec::with_capacity(n);
            let mut tick = 0u32;
            for _ in 0..n {
                tick = tick
                    .checked_add(self.varint()?)
                    .ok_or("cosmetic tick overflow")?;
                out.push(CosmeticEvent {
                    tick,
                    kind: self.u8()?,
                });
            }
            Ok(out)
        })();
        match result {
            Ok(out) => out,
            Err(_) => {
                self.at = at;
                Vec::new()
            }
        }
    }
    fn loadout(&mut self) -> Option<String> {
        let at = self.at;
        let result = (|| {
            if self.u32()? != 0x4f4c4842 {
                return Err("absent loadout".to_string());
            }
            self.str8()
        })();
        match result {
            Ok(out) => Some(out),
            Err(_) => {
                self.at = at;
                None
            }
        }
    }
}
impl Reader<'_> {
    /// The loadout's continuation (replay.ts readLoadoutExt): its text, or None when absent or malformed.
    fn loadout_ext(&mut self) -> Option<String> {
        let at = self.at;
        let result = (|| {
            if self.u32()? != crate::recording::LOADOUT_EXT_MAGIC {
                return Err("absent continuation".to_string());
            }
            self.str8()
        })();
        match result {
            Ok(out) => Some(out),
            Err(_) => {
                self.at = at;
                None
            }
        }
    }
}
impl Decoded {
    pub fn load(path: &Path) -> Result<Self, String> {
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .map_err(|e| format!("{}: {e}", path.display()))?
            .take(MAX_FILE_BYTES as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > MAX_FILE_BYTES {
            return Err(format!("compressed replay exceeds {} MiB", MAX_FILE_BYTES >> 20));
        }
        let raw = if bytes.starts_with(&[0x1f, 0x8b]) {
            let mut raw = Vec::new();
            flate2::read::GzDecoder::new(bytes.as_slice())
                .take(MAX_BYTES as u64 + 1)
                .read_to_end(&mut raw)
                .map_err(|e| format!("replay gzip: {e}"))?;
            raw
        } else {
            bytes
        };
        if raw.len() > MAX_BYTES {
            return Err(format!("decoded replay exceeds {} MiB", MAX_BYTES >> 20));
        }
        Self::parse(&raw)
    }
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        let mut r = Reader { bytes, at: 0 };
        if r.take(4)? != b"BHRP" {
            return Err("bad replay magic".into());
        }
        let version = r.u16()?;
        if !(1..=10).contains(&version) {
            return Err("unsupported replay version: it needs a newer version of the game".into());
        }
        let flags = r.u16()?;
        let fractional = version == 10;
        let counted = version == 8 || (version >= 9 && flags & 4 != 0);
        if fractional && !counted {
            return Err("fractional counts require counted yaw".into());
        }
        let map = r.str8()?;
        let map_sha = r
            .take(32)?
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        let mut settings = BhSettings {
            tick_interval: r.f32()?,
            air_accelerate: r.f32()?,
            accelerate: r.f32()?,
            friction: r.f32()?,
            stop_speed: r.f32()?,
            gravity: r.f32()?,
            max_speed: r.f32()?,
            autohop: u32::from(flags & 1 != 0),
            stamina: u32::from(version >= 9 && flags & 2 != 0),
            // Set from the header's style below: the midair jump is a property of Infinite, not a recorded flag.
            air_jump: 0,
            physics: 1,
        };
        let cap = r.f32()?;
        finite(&[cap])?;
        let start = r.u32()?;
        let end = r.u32()?;
        let n = r.u32()? as usize;
        if n > MAX_COMMANDS {
            return Err("replay command limit exceeded".into());
        }
        let mut track = 0u32;
        let mut spawn = None;
        let mut style = if settings.autohop != 0 {
            "autohop"
        } else {
            "legit"
        }
        .to_string();
        let mut rules = 1;
        let mut zones = Vec::new();
        let zone_count = if version == 1 {
            r.u8()? as usize
        } else {
            track = u32::from(r.u8()?);
            if version >= 3 && r.u8()? == 1 {
                let position = r.vec3()?;
                let yaw = r.f32()?;
                finite(&position)?;
                finite(&[yaw])?;
                let targetname = if version >= 5 {
                    r.str8()?
                } else {
                    String::new()
                };
                let classname = if version >= 5 {
                    r.str8()?
                } else {
                    String::new()
                };
                spawn = Some(Spawn {
                    position,
                    yaw,
                    targetname,
                    classname,
                });
            }
            if version >= 4 {
                style = r.str8()?;
            }
            if version >= 6 {
                settings.physics = u32::from(r.u8()?);
            }
            if version >= 7 {
                rules = u32::from(r.u8()?);
            }
            r.varint()? as usize
        };
        // Infinite's midair jump follows its style string, so replays recorded before it existed decode unchanged.
        settings.air_jump = u32::from(style == "infinite");
        if zone_count > 16384 {
            return Err("replay zone limit exceeded".into());
        }
        for _ in 0..zone_count {
            let kind = u32::from(r.u8()?);
            let kind = if version == 1 {
                u32::from(kind != 0)
            } else {
                kind
            };
            if kind > 4 {
                return Err("bad replay zone kind".into());
            }
            let track = if version == 1 { 0 } else { u32::from(r.u8()?) };
            let index = if version == 1 { 0 } else { u32::from(r.u8()?) };
            let mins = r.vec3()?;
            let maxs = r.vec3()?;
            finite(&mins)?;
            finite(&maxs)?;
            if (0..3).any(|i| mins[i] > maxs[i]) {
                return Err("inverted replay zone".into());
            }
            zones.push(BhZone {
                kind,
                track,
                index,
                mins,
                maxs,
            });
        }
        let client = r.str8()?;
        let player = r.str8()?;
        let recorded = r.f64()?;
        let interval = r.varint()?;
        let cp_count = r.varint()? as usize;
        if cp_count > n + 1 {
            return Err("replay checkpoint limit exceeded".into());
        }
        settings.checked()?;
        if !styles::IDS.contains(&style.as_str()) {
            return Err(format!("This replay's style ({style}) needs a newer version of the game"));
        }
        if !crate::run::is_timer_rules(rules) {
            return Err("This replay needs a newer version of the game".into());
        }
        // Every command needs at least one byte per varint column (v10 has four and
        // an absolute f64 count). Reject impossible lengths before allocating commands.
        if n * if fractional { 12 } else { 5 } > bytes.len().saturating_sub(r.at) {
            return Err("truncated replay commands".into());
        }
        let mut commands = vec![BhCmd::default(); n];
        for side in [false, true] {
            let mut prev = 0i64;
            for c in &mut commands {
                prev += i64::from(r.signed()?);
                let v = prev as i16 as f32;
                if side {
                    c.side = v
                } else {
                    c.forward = v
                }
            }
        }
        let mut prev = 0u32;
        for c in &mut commands {
            prev ^= r.varint()?;
            c.buttons = prev
                & if settings.physics >= 7 {
                    u32::MAX
                } else {
                    0xffff
                };
        }
        for pitch in if counted {
            &[true][..]
        } else {
            &[false, true][..]
        } {
            let mut prev = 0i32;
            for c in &mut commands {
                prev = prev.wrapping_add(r.signed()?);
                let f = f32::from_bits(prev as u32);
                if *pitch {
                    c.pitch = f
                } else {
                    c.yaw = f
                }
            }
        }
        if counted {
            let mut raw = Vec::with_capacity(n);
            for _ in 0..n {
                // v8/v9 store integer deltas, reset at each rebase. v10 instead
                // stores exact absolute counts, including across manual turn rebases.
                let count = if fractional {
                    let count = r.f64()?;
                    if !count.is_finite() || count.abs() > 0x3fffffff as f64 {
                        return Err("bad fractional mouse count".into());
                    }
                    count
                } else {
                    f64::from(r.signed()?)
                };
                raw.push(count);
            }
            let n_rebase = r.varint()? as usize;
            if n_rebase > n.saturating_mul(2) + 1 {
                return Err("replay rebase limit exceeded".into());
            }
            let mut rebases = Vec::new();
            let mut tick = 0u32;
            for _ in 0..n_rebase {
                tick = tick
                    .checked_add(r.varint()?)
                    .ok_or("rebase tick overflow")?;
                let kind = r.u8()?;
                let base = r.f64()?;
                let k = r.f64()?;
                if tick as usize >= n || !base.is_finite() || !k.is_finite() {
                    return Err("bad replay rebase".into());
                }
                rebases.push((tick, kind, base, k));
            }
            if n > 0 && rebases.first().is_none_or(|b| b.0 != 0) {
                return Err("counted replay has no initial base".into());
            }
            let (mut rb, mut base, mut k, mut count) = (0, 0.0, 0.0, 0i32);
            for (i, c) in commands.iter_mut().enumerate() {
                let mut rebase = false;
                while rb < rebases.len() && rebases[rb].0 == i as u32 {
                    base = rebases[rb].2;
                    k = rebases[rb].3;
                    rb += 1;
                    rebase = true;
                }
                let yaw_count = if fractional {
                    raw[i]
                } else {
                    count = if rebase {
                        raw[i] as i32
                    } else {
                        count.wrapping_add(raw[i] as i32)
                    };
                    f64::from(count)
                };
                // Match JS norm360 and round only the final yaw to f32. Rebase kinds
                // describe provenance; their base already contains any manual turn.
                c.yaw = (((base - yaw_count * k) % 360.0 + 360.0) % 360.0) as f32;
            }
            for _ in 0..n * 3 {
                r.varint()?;
            }
        }
        for c in &commands {
            finite(&[c.forward, c.side, c.yaw, c.pitch])?;
        }
        let mut checkpoints = Vec::new();
        let mut tick = 0u32;
        for _ in 0..cp_count {
            tick = tick
                .checked_add(r.varint()?)
                .ok_or("checkpoint tick overflow")?;
            if tick as usize > n {
                return Err("checkpoint outside replay".into());
            }
            let p = r.vec3()?;
            let v = r.vec3()?;
            finite(&p)?;
            finite(&v)?;
            checkpoints.push((tick, p, v));
        }
        let cosmetic = r.cosmetics(0x58434842);
        let packed_loadout = r.loadout();
        let inspect = r.cosmetics(0x49434842);
        let mut turn_speed = None;
        if r.bytes.get(r.at..r.at + 4) == Some(&crate::v29::TURN_SPEED_MAGIC.to_le_bytes()) {
            r.u32()?;
            let options = BhRecordOptionsV29 {
                yaw_speed: r.f32()?,
                angle_speed_key: r.f32()?,
                ..BhRecordOptionsV29::default()
            }
            .checked()?;
            turn_speed = Some(json!({
                "yawSpeed": options.yaw_speed,
                "angleSpeedKey": options.angle_speed_key
            }));
        }
        let mut segments = Vec::new();
        if r.bytes.get(r.at..r.at + 4) == Some(&segments::MAGIC.to_le_bytes()) {
            let parse = (|| -> Result<(), String> {
                r.u32()?;
                let count = r.varint()? as usize;
                if count == 0 || count > segments::MAX_LOADS { return Err("bad count".into()); }
                let mut tick = 0u32;
                for _ in 0..count {
                    tick = tick.checked_add(r.varint()?).ok_or("tick overflow")?;
                    let position = r.vec3()?;
                    let velocity = r.vec3()?;
                    finite(&position)?;
                    finite(&velocity)?;
                    if tick as usize > n { return Err("load after replay".into()); }
                    segments.push(segments::Load { tick, position, velocity });
                }
                Ok(())
            })();
            parse.map_err(|e| format!("bad segment loads: {e}"))?;
        }
        // Read only beside a loadout trailer (replay.ts decodeRaw: withLoadoutExt on a loadout).
        let packed_loadout_ext = r.loadout_ext().filter(|_| packed_loadout.is_some());
        if !segments.is_empty() && !styles::has_segments(&style) {
            return Err("only Segmented and TAS runs load checkpoints".into());
        }
        if style == "segmented" && (version < 7 || settings.physics < 19 || rules < 2) {
            return Err("Segmented needs replay v7, physics v19 and timer rules 2".into());
        }
        // replay.ts styleReplayProblem: A/D-Only needs the timer's run state, recorded from physics 25 and rules 4.
        if style == "adonly" && (version < 7 || settings.physics < 25 || rules < 4) {
            return Err("A/D-Only needs replay v7, physics v25 and timer rules 4".into());
        }
        // Mobile, Slow-Mo and TAS came with physics 32 and timer rules 6 (replay.ts MOBILE_*_FROM, FUN_*_FROM).
        if ["mobile", "slowmo", "tas"].contains(&style.as_str()) && (version < 7 || settings.physics < 32 || rules < 6) {
            return Err(format!("{style} needs replay v7, physics v32 and timer rules 6"));
        }
        let spawn_json=spawn.as_ref().map(|s|json!({"position":s.position,"yaw":s.yaw,"targetname":s.targetname,"classname":s.classname}));
        let info=CString::new(json!({"version":version,"map":map,"mapSha256":map_sha,"settings":recording::settings_json(settings),"prespeedCap":if cap>0.0{Some(cap)}else{None},"startTick":start,"endTick":end,"totalTicks":n,"track":track,"spawn":spawn_json,"style":style,"timerRules":rules,"zones":zones.iter().map(|z|z.json()).collect::<Vec<_>>(),"clientBuild":client,"player":player,"recordedAt":recorded,"checkpointInterval":interval,"checkpoints":cp_count,"counted":counted,"packedLoadout":packed_loadout,"cosmeticEvents":cosmetic.len(),"inspectEvents":inspect.len()}).to_string()).map_err(|e|e.to_string())?;
        let mut metadata: serde_json::Value =
            serde_json::from_slice(info.as_bytes()).map_err(|e| e.to_string())?;
        metadata["segmentLoads"] = segments.len().into();
        if let Some(ext) = packed_loadout_ext {
            metadata["packedLoadoutExt"] = ext.into();
        }
        metadata["segmentTicks"] = json!(segments.iter().map(|load| load.tick).collect::<Vec<_>>());
        if let Some(rates) = turn_speed {
            metadata["turnSpeed"] = rates;
        }
        if flags & crate::v29::FLAG_TIMED_INPUT != 0 {
            metadata["timedInput"] = true.into();
        }
        if flags & crate::v29::FLAG_TIMED_PRESSES != 0 {
            metadata["timedPresses"] = true.into();
        }
        if flags & crate::v29::FLAG_NULL_BINDS != 0 {
            metadata["nullBinds"] = true.into();
        }
        if flags & crate::v29::FLAG_W_RELEASE != 0 {
            metadata["wRelease"] = true.into();
        }
        let info = CString::new(metadata.to_string()).map_err(|e| e.to_string())?;
        let options = BhRunOptions {
            prespeed_cap: cap.max(0.0),
            cap_enabled: u32::from(cap > 0.0),
            rules,
            block_prehops: u32::from(crate::run::blocks_prehops(&style, &map, rules)),
            strafe_keys: styles::strafe_keys(&style),
            start_reentry_cap: styles::start_reentry_cap(&style),
        };
        Ok(Self {
            settings,
            style,
            options,
            zones,
            spawn,
            commands,
            checkpoints,
            map_sha,
            segments,
            info,
            cosmetic,
            inspect,
        })
    }
}
impl Map {
    /// `other_build`: a replay recorded on another build of this map may play here (the viewer and ghosts only, as on
    /// the website): it is re-simulated on this build and its checkpoints decide. Everything else stays strict.
    fn prepare_replay(&mut self, d: &Decoded, other_build: bool) -> Result<(), String> {
        if d.map_sha != self.map_sha256 && !other_build {
            return Err("replay BSP digest mismatch".into());
        }
        self.invalidate_jump_observation();
        self.game.set_settings(d.settings.checked()?);
        self.game.reset();
        self.clear_items();
        self.filter = styles::Filter::new(&d.style, d.settings.physics);
        self.timer = Some(run::Timer::new(
            d.zones.clone(),
            d.options,
            d.settings.tick_interval,
        ));
        self.transforms_dirty = true;
        if let Some(s) = &d.spawn {
            finite(&s.position)?;
            finite(&[s.yaw])?;
            self.game.set_position(s.position, s.yaw);
            if !s.targetname.is_empty() || !s.classname.is_empty() {
                self.game.set_restart_names(&s.targetname, &s.classname);
            }
        }
        self.last_command = BhCmd {
            yaw: self.game.teleport_angles[1],
            pitch: self.game.teleport_angles[0],
            ..BhCmd::default()
        };
        self.check_replay(d)
    }
    // Checkpoints and loads are in tick order (the format stores tick deltas): find this tick's by binary search, as
    // a scan of every checkpoint on every tick made long replays play and seek several times slower.
    fn check_replay(&self, d: &Decoded) -> Result<(), String> {
        let tick = self.game.tick;
        let loads = &d.segments[d.segments.partition_point(|load| load.tick < tick)..];
        for load in loads.iter().take_while(|load| load.tick == tick) {
            if load.position.iter().zip(self.game.state.position)
                .chain(load.velocity.iter().zip(self.game.state.velocity))
                .any(|(a, b)| a.to_bits() != b.to_bits()) {
                return Err(format!("segment load mismatch at tick {}", load.tick));
            }
        }
        let checkpoints = &d.checkpoints[d.checkpoints.partition_point(|c| c.0 < tick)..];
        for (t, p, v) in checkpoints.iter().take_while(|c| c.0 == tick) {
            if p.iter()
                .zip(self.game.state.position)
                .chain(v.iter().zip(self.game.state.velocity))
                .any(|(a, b)| a.to_bits() != b.to_bits())
            {
                return Err(format!("replay checkpoint mismatch at tick {t}"));
            }
        }
        Ok(())
    }
    /// Plays the replay's next command, checks it and keeps a keyframe when one is due.
    fn play_replay_tick(&mut self, p: &mut Playback) -> Result<(), String> {
        let cmd = *p.data.commands.get(p.index).ok_or("replay finished")?;
        self.advance_canonical(cmd, None, false, next_yaw(&p.data.commands, p.index))?;
        p.index += 1;
        if let Err(error) = self.check_replay(&p.data) {
            let error = other_build_desync(p, error, self.game.tick);
            p.error = Some(error.clone());
            return Err(error);
        }
        p.keyframes.capture(p.index as u32, self);
        Ok(())
    }
    /// Brings playback toward after `tick`, stepping at most `max_ticks`: on from where it is unless a keyframe is
    /// nearer, otherwise from that keyframe or the start. Returns whether it got there.
    fn seek_replay(&mut self, p: &mut Playback, tick: usize, max_ticks: usize) -> Result<bool, String> {
        let nearest = p.keyframes.latest(tick as u32).map_or(0, |k| k.tick as usize);
        let resume = p.error.is_none() && self.game.tick as usize == p.index && (nearest..=tick).contains(&p.index);
        if !resume {
            p.error = None;
            match p.keyframes.latest(tick as u32) {
                Some(keyframe) => {
                    keyframe.restore(self);
                    p.index = keyframe.tick as usize;
                }
                None => {
                    self.prepare_replay(&p.data, p.other_build)?;
                    p.index = 0;
                }
            }
        }
        let stop = tick.min(p.index.saturating_add(max_ticks));
        while p.index < stop {
            self.play_replay_tick(p)?;
        }
        Ok(p.index == tick)
    }
    fn ghost_frame(&self, cmd: BhCmd) -> BhGhostFrame {
        BhGhostFrame {
            position: self.game.state.position,
            velocity: self.game.state.velocity,
            yaw: cmd.yaw,
            pitch: cmd.pitch,
            view_offset_z: self.game.state.view_offset[2],
            tick: self.game.tick,
            flags: u32::from(self.game.state.crouch.uses_crouched_hull())
                | u32::from(self.game.state.ground.is_some()) << 1
                | u32::from(self.game.state.mode as u8 == 6) << 2,
            weapon: self.game.weapon_report()[1] as u32,
        }
    }
}
/// The ghost errors a player reads (website ghost.ts wording), for a ghost from another build of this map.
pub const GHOST_DESYNC: &str = "That ghost doesn't play back on this version of the map.";
pub const GHOST_UNFINISHED: &str = "That ghost never finishes on this version of the map, so it's hidden.";
/// The viewer's line when a replay from another build stops matching this one (website viewer.ts).
fn other_build_desync(p: &Playback, error: String, tick: u32) -> String {
    if p.other_build {
        format!("Desync at tick {tick}: this build of the map doesn't reproduce the recording exactly.")
    } else {
        error
    }
}
fn mark_different_build(info: &CString) -> Result<CString, String> {
    let mut value: serde_json::Value = serde_json::from_slice(info.as_bytes()).map_err(|error| error.to_string())?;
    value["differentBuild"] = json!(true);
    CString::new(value.to_string()).map_err(|error| error.to_string())
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_load(ctx: *mut BhContext, path: *const c_char) -> c_int {
    unsafe { load_replay(ctx, path, false) }
}
/// The replay viewer's load (website viewer.ts): a replay from another build of this map plays too, re-simulated
/// here, with `"differentBuild": true` in its info, and stops at the first checkpoint this build doesn't reproduce.
/// Scores, copy start, practice from a replay and exports keep bh_replay_load's exact-build check.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_load_watch(ctx: *mut BhContext, path: *const c_char) -> c_int {
    unsafe { load_replay(ctx, path, true) }
}
unsafe fn load_replay(ctx: *mut BhContext, path: *const c_char, watch: bool) -> c_int {
    unsafe {
        call(ctx, |c| {
            let mut d = Decoded::load(Path::new(string(path)?))?;
            let settings = d.settings;
            let style = d.style.clone();
            let m = c.map()?;
            let other_build = d.map_sha != m.map_sha256;
            if other_build && !watch {
                return Err("replay BSP digest mismatch".into());
            }
            if other_build {
                d.info = mark_different_build(&d.info)?;
            }
            m.finish_record(false, "replay_loaded")?;
            m.end_flight();
            m.prepare_replay(&d, other_build)?;
            m.playback = Some(Playback {
                data: d,
                index: 0,
                error: None,
                other_build,
                keyframes: Default::default(),
            });
            c.settings = settings;
            c.style_id = style;
            Ok(())
        })
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_info(ctx: *mut BhContext, count: *mut usize) -> *const c_char {
    let mut p = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let s = &c
                .map()?
                .playback
                .as_ref()
                .ok_or("no replay loaded")?
                .data
                .info;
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
pub unsafe extern "C" fn bh_replay_step(ctx: *mut BhContext, out: *mut BhSnapshot) -> c_int {
    unsafe {
        call(ctx, |c| {
            if out.is_null() {
                return Err("null output".into());
            }
            let m = c.map()?;
            let mut p = m.playback.take().ok_or("no replay loaded")?;
            let result = (|| {
                if let Some(error) = &p.error {
                    return Err(error.clone());
                }
                m.play_replay_tick(&mut p)?;
                output(out, BhSnapshot::from(&m.game))
            })();
            m.playback = Some(p);
            result
        })
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_seek(
    ctx: *mut BhContext,
    tick: u32,
    out: *mut BhSnapshot,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            if out.is_null() {
                return Err("null output".into());
            }
            let m = c.map()?;
            let mut p = m.playback.take().ok_or("no replay loaded")?;
            let result = (|| {
                if tick as usize > p.data.commands.len() {
                    return Err("seek outside replay".into());
                }
                m.seek_replay(&mut p, tick as usize, usize::MAX)?;
                output(out, BhSnapshot::from(&m.game))
            })();
            m.playback = Some(p);
            result
        })
    }
}
/// Keeps keyframes for the loaded replay from now on (replay_keyframes.rs), so seeks back and forth are quick. For a
/// viewer; up to 128 MiB.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_keyframes(ctx: *mut BhContext, enabled: c_int) -> c_int {
    unsafe {
        call(ctx, |c| {
            let playback = c.map()?.playback.as_mut().ok_or("no replay loaded")?;
            playback.keyframes.enabled = enabled != 0;
            Ok(())
        })
    }
}
/// bh_replay_seek in slices: steps at most `max_ticks` toward `tick` and returns 1 there, 2 when it stopped short (out
/// holds the state where it stopped; call again to go on), 0 on error. Lets a long seek run across frames.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_seek_toward(
    ctx: *mut BhContext,
    tick: u32,
    max_ticks: u32,
    out: *mut BhSnapshot,
) -> c_int {
    let mut arrived = false;
    let ok = unsafe {
        call(ctx, |c| {
            if out.is_null() {
                return Err("null output".into());
            }
            let m = c.map()?;
            let mut p = m.playback.take().ok_or("no replay loaded")?;
            let result = (|| {
                if tick as usize > p.data.commands.len() {
                    return Err("seek outside replay".into());
                }
                arrived = m.seek_replay(&mut p, tick as usize, max_ticks.max(1) as usize)?;
                output(out, BhSnapshot::from(&m.game))
            })();
            m.playback = Some(p);
            result
        })
    };
    match (ok, arrived) {
        (0, _) => 0,
        (_, true) => 1,
        _ => 2,
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_load(ctx: *mut BhContext, path: *const c_char) -> u32 {
    unsafe { bh_ghost_load_cancellable(ctx, path, None, ptr::null_mut()) }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_load_cancellable(
    ctx: *mut BhContext,
    path: *const c_char,
    cancel: BhCancel,
    data: *mut c_void,
) -> u32 {
    let mut handle = 0;
    unsafe {
        call(ctx, |c| {
            check_cancel(cancel, data)?;
            let d = Decoded::load(Path::new(string(path)?))?;
            if d.commands.len() > segments::MAX_LOG_TICKS {
                return Err("ghost exceeds frame limit".into());
            }
            let m = c.map()?;
            if m.ghosts.iter().filter(|g| g.is_some()).count() >= 4 {
                return Err("at most four ghosts per map".into());
            }
            let mut frames = Vec::with_capacity(d.commands.len() + 1);
            let info = m.simulate_ghost(&d, cancel, data, |frame| {
                frames.push(frame);
                Ok(())
            })?;
            let ghost = Ghost {
                info: CString::new(info.to_string()).map_err(|error| error.to_string())?,
                frames,
                cosmetic: d.cosmetic,
                inspect: d.inspect,
                commands: d.commands,
            };
            let index = m
                .ghosts
                .iter()
                .position(Option::is_none)
                .unwrap_or(m.ghosts.len());
            if index == m.ghosts.len() {
                m.ghosts.push(Some(ghost));
            } else {
                m.ghosts[index] = Some(ghost);
            }
            handle = index as u32 + 1;
            Ok(())
        })
    };
    handle
}
/// Receives each tick's ghost frame and its events (bh_ghost_events over the tick before it) from bh_ghost_stream, in
/// tick order. Returning 0 stops the stream.
pub type BhGhostSink =
    Option<unsafe extern "C" fn(*mut c_void, *const BhGhostFrame, *const BhReplayEvents) -> c_int>;
/// A ghost path played through and handed to `sink` tick by tick, without keeping it here: for a comparison ghost,
/// which its caller stores compactly, up to a recording's 24-hour cap. Returns the ghost's info JSON (as
/// bh_ghost_info), borrowed until the next call; NULL on error.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_stream(
    ctx: *mut BhContext,
    path: *const c_char,
    cancel: BhCancel,
    cancel_data: *mut c_void,
    sink: BhGhostSink,
    sink_data: *mut c_void,
    count: *mut usize,
) -> *const c_char {
    let mut result = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let sink = sink.ok_or("null ghost sink")?;
            check_cancel(cancel, cancel_data)?;
            let d = Decoded::load(Path::new(string(path)?))?;
            if d.commands.len() as u64 > recording::MAX_COMMANDS {
                return Err("ghost exceeds frame limit".into());
            }
            let mut events = EventCursor::new(&d.cosmetic, &d.inspect);
            let info = c.map()?.simulate_ghost(&d, cancel, cancel_data, |frame| {
                let tick_events = events.at(frame.tick);
                if sink(sink_data, &frame, &tick_events) == 0 {
                    return Err("ghost stream stopped".into());
                }
                Ok(())
            })?;
            c.replay_header = CString::new(info.to_string()).map_err(|error| error.to_string())?;
            if !count.is_null() {
                output(count, c.replay_header.as_bytes().len())?;
            }
            result = c.replay_header.as_ptr();
            Ok(())
        })
    };
    result
}
/// bh_ghost_events for each tick in turn, (tick - 1, tick], in one pass over the event lists (in tick order).
pub(crate) struct EventCursor<'a> {
    cosmetic: &'a [CosmeticEvent],
    inspect: &'a [CosmeticEvent],
    next_cosmetic: usize,
    next_inspect: usize,
    held: bool,
}
impl<'a> EventCursor<'a> {
    pub fn new(cosmetic: &'a [CosmeticEvent], inspect: &'a [CosmeticEvent]) -> Self {
        Self { cosmetic, inspect, next_cosmetic: 0, next_inspect: 0, held: false }
    }
    /// Ticks must not go backwards between calls.
    pub fn at(&mut self, tick: u32) -> BhReplayEvents {
        let mut out = BhReplayEvents::default();
        while let Some(e) = self.cosmetic.get(self.next_cosmetic).filter(|e| e.tick <= tick) {
            if e.tick == tick && tick > 0 {
                out.cosmetic = u32::from(e.kind);
            }
            self.next_cosmetic += 1;
        }
        while let Some(e) = self.inspect.get(self.next_inspect).filter(|e| e.tick <= tick) {
            match e.kind {
                3 | 4 => self.held = e.kind == 3,
                1 | 2 if e.tick == tick && tick > 0 => out.inspect_signal = u32::from(e.kind),
                _ => {}
            }
            self.next_inspect += 1;
        }
        out.inspect_held = u32::from(self.held);
        out
    }
}
impl Map {
    /// Plays a replay on a fresh copy of this map's game, leaving the live game, timer and filter as they were, and
    /// hands each tick's ghost frame to `frame`. Returns the replay's info with its finish time.
    fn simulate_ghost(
        &mut self,
        d: &Decoded,
        cancel: BhCancel,
        data: *mut c_void,
        mut frame: impl FnMut(BhGhostFrame) -> Result<(), String>,
    ) -> Result<serde_json::Value, String> {
        if self.recorder.is_some() {
            return Err("load ghosts before beginning live recording".into());
        }
        check_cancel(cancel, data)?;
        let bytes = std::fs::read(&self.map_path).map_err(|e| e.to_string())?;
        if recording::sha(&bytes) != self.map_sha256 {
            return Err("BSP changed since map load".into());
        }
        check_cancel(cancel, data)?;
        let bsp = bunnyhop_core::parse_bsp(&bytes)?;
        drop(bytes);
        let source = if self.root.is_some() {
            Some(vfs::Source::loose("content", self.physics_files.clone()))
        } else {
            bunnyhop_core::content::cached_physics_content(&self.map_path)
        };
        check_cancel(cancel, data)?;
        let ghost_game = Game::load_with_content(&bsp, source)?;
        drop(bsp);
        check_cancel(cancel, data)?;
        let saved = std::mem::replace(&mut self.game, ghost_game);
        // Ghosts from another build of this map are re-simulated on this one and kept only if they still match
        // (website ghost.ts); their info says so for the one-time note.
        let other_build = d.map_sha != self.map_sha256;
        let timer = self.timer.clone();
        let filter = self.filter.clone();
        let cmd = self.last_command;
        let jump_observation = self.jump_observation;
        let items = self.items.take();
        let result = (|| {
            check_cancel(cancel, data)?;
            self.prepare_replay(d, true)?;
            let first = d.commands.first().copied().unwrap_or(BhCmd {
                yaw: self.game.teleport_angles[1],
                pitch: self.game.teleport_angles[0],
                ..BhCmd::default()
            });
            frame(self.ghost_frame(first))?;
            for (i, &cmd) in d.commands.iter().enumerate() {
                check_cancel(cancel, data)?;
                self.advance_canonical(cmd, None, false, next_yaw(&d.commands, i))?;
                self.check_replay(d).map_err(|error| if other_build { GHOST_DESYNC.to_string() } else { error })?;
                frame(self.ghost_frame(cmd))?;
            }
            let mut info: serde_json::Value =
                serde_json::from_slice(d.info.as_bytes()).map_err(|error| error.to_string())?;
            let finished = self.timer.as_ref().is_some_and(|timer| timer.state.status == 2);
            if other_build && info["endTick"].as_u64().unwrap_or(0) > 0 && !finished {
                return Err(GHOST_UNFINISHED.into());
            }
            if other_build {
                info["differentBuild"] = json!(true);
            }
            if let Some(timer) = &self.timer {
                if timer.state.status == 2 {
                    info["timeMs"] = json!(timer.time_ms());
                    info["timingPolicy"] = json!(run_timing::POLICY);
                }
            }
            Ok::<_, String>(info)
        })();
        self.game = saved;
        self.timer = timer;
        self.filter = filter;
        self.last_command = cmd;
        self.jump_observation = jump_observation;
        self.items = items;
        self.transforms_dirty = true;
        result
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_info(
    ctx: *mut BhContext,
    handle: u32,
    count: *mut usize,
) -> *const c_char {
    let mut p = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let s = &c
                .map()?
                .ghosts
                .get(handle.wrapping_sub(1) as usize)
                .and_then(Option::as_ref)
                .ok_or("invalid ghost handle")?
                .info;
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
pub unsafe extern "C" fn bh_ghost_frame(
    ctx: *mut BhContext,
    handle: u32,
    tick: u32,
    out: *mut BhGhostFrame,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            let f = *c
                .map()?
                .ghosts
                .get(handle.wrapping_sub(1) as usize)
                .and_then(Option::as_ref)
                .ok_or("invalid ghost handle")?
                .frames
                .get(tick as usize)
                .ok_or("ghost tick outside frames")?;
            output(out, f)
        })
    }
}
// Commands use the same tick indexing as ghost frames (frame zero has no held input).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_command(
    ctx: *mut BhContext,
    handle: u32,
    tick: u32,
    out: *mut BhCmd,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            let ghost = c.map()?.ghosts
                .get(handle.wrapping_sub(1) as usize)
                .and_then(Option::as_ref)
                .ok_or("invalid ghost handle")?;
            let cmd = if tick == 0 {
                BhCmd::default()
            } else {
                *ghost.commands.get(tick as usize - 1).ok_or("ghost tick outside commands")?
            };
            output(out, cmd)
        })
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_free(ctx: *mut BhContext, handle: u32) -> c_int {
    unsafe {
        call(ctx, |c| {
            let g = c
                .map()?
                .ghosts
                .get_mut(handle.wrapping_sub(1) as usize)
                .ok_or("invalid ghost handle")?;
            *g = None;
            Ok(())
        })
    }
}

pub(crate) fn events(
    cosmetic: &[CosmeticEvent],
    inspect: &[CosmeticEvent],
    from: u32,
    to: u32,
) -> BhReplayEvents {
    let cosmetic = if to > from {
        cosmetic
            .iter()
            .take_while(|e| e.tick <= to)
            .filter(|e| e.tick > from)
            .last()
            .map_or(0, |e| u32::from(e.kind))
    } else {
        0
    };
    let (mut sig, mut held) = (0, None);
    for e in inspect.iter().rev().filter(|e| e.tick <= to) {
        if held.is_none() && [3, 4].contains(&e.kind) {
            held = Some(e.kind == 3);
        }
        if sig == 0 && e.tick > from && [1, 2].contains(&e.kind) {
            sig = u32::from(e.kind);
        }
        if held.is_some() && (sig != 0 || e.tick <= from) {
            break;
        }
    }
    BhReplayEvents {
        cosmetic,
        inspect_signal: if to > from { sig } else { 0 },
        inspect_held: u32::from(held.unwrap_or(false)),
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_events(
    ctx: *mut BhContext,
    from: u32,
    to: u32,
    out: *mut BhReplayEvents,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            let d = &c.map()?.playback.as_ref().ok_or("no replay loaded")?.data;
            output(out, events(&d.cosmetic, &d.inspect, from, to))
        })
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_ghost_events(
    ctx: *mut BhContext,
    handle: u32,
    from: u32,
    to: u32,
    out: *mut BhReplayEvents,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            let g = c
                .map()?
                .ghosts
                .get(handle.wrapping_sub(1) as usize)
                .and_then(Option::as_ref)
                .ok_or("invalid ghost handle")?;
            output(out, events(&g.cosmetic, &g.inspect, from, to))
        })
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_stop(ctx: *mut BhContext) -> c_int {
    unsafe {
        call(ctx, |c| {
            c.map()?.playback = None;
            Ok(())
        })
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_replay_header(
    ctx: *mut BhContext,
    path: *const c_char,
    count: *mut usize,
) -> *const c_char {
    let mut result = ptr::null();
    let _ = unsafe { output(count, 0) };
    unsafe {
        call(ctx, |c| {
            let d = Decoded::load(Path::new(string(path)?))?;
            c.replay_header = d.info;
            if !count.is_null() {
                output(count, c.replay_header.as_bytes().len())?;
            }
            result = c.replay_header.as_ptr();
            Ok(())
        })
    };
    result
}

/// The yaw of the command after `i` (NaN after the last): what a lead style's sync measures against (sim.ts replayStep).
fn next_yaw(commands: &[BhCmd], i: usize) -> f64 {
    commands.get(i + 1).map_or(f64::NAN, |c| f64::from(c.yaw))
}
