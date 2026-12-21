//! Per-map fixes: trigger boxes (physics v8, `PHYSICS_FIX_MAP_TRIGGERS`), sv_maxvelocity (physics v14,
//! `PHYSICS_FIX_MAP_MAX_VELOCITY`), Source's signed door travel (physics v15, `PHYSICS_FIX_MAP_DOOR_TRAVEL`), the
//! player's own outputs and filter tests and DanZay's VScript objective gates (physics v16, `PHYSICS_FIX_MAP_PLAYER_IO`).
//! Data, not code per map.
//!
//! A fix names a map by keyvalues of its worldspawn and of every trigger it changes, and gives each of those triggers a
//! world-space box that replaces the brush in the touch test (`Game::touch_triggers_at`; the same start-solid
//! box-vs-brush test as any trigger, on an axis-aligned brush). Everything else about the trigger (target, filters,
//! outputs, enable / disable) is the map's. A fix applies only if every listed trigger is found exactly once, so a
//! different build of the map (moved or renamed entities) gets none of it.
//!
//! The core never sees the map's name or file hash (the verifier streams lumps), so the match is on the entity lump as
//! parsed. Only plain keys are compared: the verifier parses without output key/value pairs
//! (`entity_list_with_outputs(.., false)`). The map name is for tests and tools.
//!
//! Older physics versions never consult this table, so their replays re-simulate unchanged.

use crate::entities::Entity;
use crate::physics::ConvexBrush;

/// One trigger of a fix: how to find it (all keys must match exactly) and its box under the fix.
pub(crate) struct TriggerBox {
    pub classname: &'static str,
    /// The brush model ("*87"); keeps the match to the original brush entity.
    pub model: &'static str,
    pub origin: &'static str,
    pub target: &'static str,
    pub mins: [f32; 3],
    pub maxs: [f32; 3],
}

pub(crate) struct MapFix {
    pub map: &'static str,
    /// Worldspawn keyvalues that must match exactly.
    pub worldspawn: &'static [(&'static str, &'static str)],
    pub triggers: &'static [TriggerBox],
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

/// A bhop_2easy stage-end teleport: its end room behind the original trigger's front face, wall to wall, floor to ceiling.
macro_rules! end_room {
    ($model:literal, $origin:literal, $target:literal, $cx:literal) => {
        TriggerBox {
            classname: "trigger_teleport",
            model: $model,
            origin: $origin,
            target: $target,
            mins: [$cx - 256.0, 1912.0, 64.0],
            maxs: [$cx + 256.0, 2048.0, 330.0],
        }
    };
}

/// bhop_2easy (srcwr FastDL build, sha1 3c8e3d83f69e...): each stage ends in a 512 x 192 room (walls at the stage's
/// centre x +- 256, back wall y 2048, floor z 64, ceiling z 330). The map's teleport to the next stage is an 80 x 80 x 16
/// trigger in the middle of it, 8 to 24 units above the floor, marked in CS:S only by two blue sprite trails spinning
/// around it. A bunnyhopping player clears it, and one who lands off-centre walks past it to the back wall (bit-exact on
/// srcds, tools/parity). Under the fix each one covers the room from the original trigger's front face (y 1912) to the
/// back wall, wall to wall, floor to ceiling: the same depth into the room, no need to be centred or low.
pub(crate) const MAP_FIXES: &[MapFix] = &[MapFix {
    map: "bhop_2easy",
    worldspawn: &[("message", "Map By: Hog329cc"), ("world_mins", "-4416 -1088 -64"), ("world_maxs", "320 2112 192")],
    triggers: &[
        end_room!("*87", "0 1952 80", "Level 2 Teleport", 0.0),
        end_room!("*89", "-1024 1952 80", "Level 3 Teleport", -1024.0),
        end_room!("*91", "-2048 1952 80", "Level 4 Teleport", -2048.0),
        end_room!("*93", "-3072 1952 80", "Level 5 Teleport", -3072.0),
        // The last room is the timer's end zone; its teleport (to the scout platform) gets the same box for consistency.
        end_room!("*95", "-4096 1952 80", "End Teleport", -4096.0),
    ],
    reason: "stage-end teleports are an unmarked 80x80x16 spot; players jump over or walk past it (feedback 2026-10-08)",
}];

/// The fix matching `entities`, with each fixed trigger's entity index and box brush; None if no fix matches fully.
pub(crate) fn find(entities: &[Entity]) -> Option<(&'static MapFix, Vec<(usize, ConvexBrush)>)> {
    let world = entities.iter().find(|e| e.classname().eq_ignore_ascii_case("worldspawn"))?;
    MAP_FIXES.iter().find_map(|fix| {
        if !fix.worldspawn.iter().all(|(k, v)| world.get(k) == Some(*v)) {
            return None;
        }
        let mut boxes = Vec::with_capacity(fix.triggers.len());
        for t in fix.triggers {
            let mut found = entities.iter().enumerate().filter(|(_, e)| {
                e.classname().eq_ignore_ascii_case(t.classname)
                    && e.get("model") == Some(t.model)
                    && e.get("origin") == Some(t.origin)
                    && e.get("target") == Some(t.target)
                    && e.get("parentname").is_none()
            });
            let (i, _) = found.next()?;
            if found.next().is_some() {
                return None;
            }
            boxes.push((i, ConvexBrush::aabb(t.mins, t.maxs)));
        }
        Some((fix, boxes))
    })
}

/// A map's own sv_maxvelocity (physics v14, `PHYSICS_FIX_MAP_MAX_VELOCITY`), matched by worldspawn keyvalues.
pub(crate) struct MaxVelocity {
    pub map: &'static str,
    /// Worldspawn keyvalues that must match exactly (bounds plus mapversion, or skyname when absent).
    pub worldspawn: &'static [(&'static str, &'static str)],
    pub max_velocity: f32,
    /// First physics version using this limit; historical replay masks stay unchanged.
    pub min_physics: u32,
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

/// Maps built for more than the 3500 u/s default. Each of the first four runs `sv_maxvelocity 10000` from a logic_auto
/// OnMapSpawn through a point_servercommand (which the core doesn't execute); Momentum Mod's zone files set
/// `maxVelocity: 10000` for icetrap and all three sandtraps. v19 adds mapper requests and newly audited map commands;
/// see research/MAX-VELOCITY.md and research/MAX-VELOCITY-V19.md. v31 adds two new maps whose public recordings run
/// above 3500 on one axis for seconds at a time (research/PHYSICS-31.md).
pub(crate) const MAX_VELOCITY: &[MaxVelocity] = &[
    MaxVelocity {
        map: "bhop_sandtrap",
        worldspawn: &[("world_mins", "-16224 -12160 -16320"), ("world_maxs", "9088 15328 15968"), ("mapversion", "209")],
        max_velocity: 10000.0,
        min_physics: 14,
        reason: "logic_auto: server,Command,sv_maxvelocity 10000",
    },
    MaxVelocity {
        map: "bhop_sandtrap3",
        worldspawn: &[("world_mins", "-11840 -15904 -14336"), ("world_maxs", "13792 15328 11744"), ("mapversion", "414")],
        max_velocity: 10000.0,
        min_physics: 14,
        reason: "logic_auto: server,Command,sv_maxvelocity 10000",
    },
    MaxVelocity {
        map: "bhop_icetrap",
        worldspawn: &[("world_mins", "-16128 -13440 -16000"), ("world_maxs", "16096 13408 13824"), ("mapversion", "539")],
        max_velocity: 10000.0,
        min_physics: 14,
        reason: "logic_auto: server,Command,sv_maxvelocity 10000",
    },
    MaxVelocity {
        map: "bhop_goldsrc",
        worldspawn: &[("world_mins", "-13275 -12984 -966"), ("world_maxs", "6840 14273 3936"), ("mapversion", "680")],
        max_velocity: 10000.0,
        min_physics: 14,
        reason: "logic_auto: server,Command,sm_cvar sv_maxvelocity 10000",
    },
    MaxVelocity {
        map: "bhop_sandtrap2",
        worldspawn: &[("world_mins", "-13152 -14816 -14848"), ("world_maxs", "13568 16160 11264"), ("mapversion", "201")],
        max_velocity: 10000.0,
        min_physics: 14,
        reason: "its logic_auto sets only sv_airaccelerate, but the map is built for 10k like sandtrap 1 and 3 (map \
                 description; Momentum Mod maxVelocity 10000)",
    },
    MaxVelocity {
        map: "bhop_gigaheish_fix",
        worldspawn: &[("world_mins", "-15360 -15872 -14336"), ("world_maxs", "15872 15872 14592"), ("skyname", "sky303")],
        max_velocity: 10000.0,
        min_physics: 19,
        reason: "mapper requests sv_maxvelocity 5000 or above (GameBanana 289140); v19 audit uses the existing 10k standard",
    },
    MaxVelocity {
        map: "bhop_accelerate",
        worldspawn: &[("world_mins", "-12096 -15488 -2688"), ("world_maxs", "12992 12480 1664"), ("mapversion", "754")],
        max_velocity: 10000.0,
        min_physics: 19,
        reason: "mapper requests maxvelocity above 3500 (GameBanana 124369); research/MAX-VELOCITY-V19.md",
    },
    MaxVelocity {
        map: "bhop_quack",
        worldspawn: &[("world_mins", "-7200 -16128 -16240"), ("world_maxs", "15680 13776 1536"), ("mapversion", "265")],
        max_velocity: 10000.0,
        min_physics: 19,
        reason: "logic_auto: servercmd,Command,sv_maxvelocity 10000 (popular batch 3; v19 audit)",
    },
    MaxVelocity {
        map: "bhop_rainbowroad_fix",
        worldspawn: &[("world_mins", "-15472 -10274 -5317"), ("world_maxs", "11456 12728 5928"), ("mapversion", "461")],
        max_velocity: 10000.0,
        min_physics: 19,
        reason: "logic_auto: server,Command,sv_maxvelocity 10000 (popular batch 3; v19 audit)",
    },
    MaxVelocity {
        map: "kz_bhop_global",
        worldspawn: &[("world_mins", "-14982 -15352 -8927"), ("world_maxs", "14715 11575 6084"), ("mapversion", "1508")],
        max_velocity: 20000.0,
        min_physics: 19,
        reason: "WR spends 24.96 s at the vertical cap; public reference route reaches 10482 u/s on Z, so 10k is insufficient; v19 audit",
    },
    MaxVelocity {
        map: "bhop_grid_tf2",
        worldspawn: &[("world_mins", "-15072 -16128 -10976"), ("world_maxs", "16256 14272 3584"), ("mapversion", "1")],
        max_velocity: 10000.0,
        min_physics: 31,
        reason: "no map command; both public offstyles.net recordings hold up to 5447 u/s on one axis for stretches of 219 / 314 \
                 ticks (servers above 3500), so the existing 10k standard; v0.0.46 batch, research/PHYSICS-31.md",
    },
    MaxVelocity {
        map: "bhop_oldhoppers2",
        worldspawn: &[("world_mins", "-15360 -15872 -12288"), ("world_maxs", "12032 15872 14848"), ("skyname", "hybrid")],
        max_velocity: 10000.0,
        min_physics: 31,
        reason: "no map command (half surf); both public offstyles.net recordings hold up to 4224 u/s horizontal for stretches of \
                 489 / 230 ticks (servers above 3500), so the existing 10k standard; v0.0.46 batch, research/PHYSICS-31.md",
    },
];

/// The map's own sv_maxvelocity entry, if `entities` is one of the `MAX_VELOCITY` builds.
pub(crate) fn max_velocity(entities: &[Entity]) -> Option<&'static MaxVelocity> {
    let world = entities.iter().find(|e| e.classname().eq_ignore_ascii_case("worldspawn"))?;
    MAX_VELOCITY.iter().find(|m| m.worldspawn.iter().all(|(k, v)| world.get(k) == Some(*v)))
}

/// Maps whose func_door / func_button travel follows Source's signed formula (physics v15,
/// `PHYSICS_FIX_MAP_DOOR_TRAVEL`), matched by worldspawn keyvalues like `MAX_VELOCITY`.
///
/// `CBaseDoor::Spawn` sets `m_vecPosition2 = m_vecPosition1 + m_vecMoveDir * (DotProductAbs(m_vecMoveDir, size) - m_flLip)`
/// with no clamp, so a lip larger than the brush along movedir moves the door that much the other way; a button moves
/// the other way too unless that is under 1 unit (`CBaseButton::Spawn`). The core clamps the travel at 0 (the door
/// never moves). A door that moves up quickly when touched launches a player who jumps off it (`SetGroundEntity` hands
/// its velocity to the jump). Audit of all 605 maps in maps/index.json (2026-10-24, research/RELEASE-MAPS-HOTFIX-1025.md):
/// bhop_montana_fix's level 3 "UP" block is the only such mover.
pub(crate) struct SignedDoorTravel {
    pub map: &'static str,
    /// Worldspawn keyvalues that must match exactly (bounds and Hammer's mapversion pin the build).
    pub worldspawn: &'static [(&'static str, &'static str)],
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

pub(crate) const SIGNED_DOOR_TRAVEL: &[SignedDoorTravel] = &[SignedDoorTravel {
    map: "bhop_montana_fix",
    worldspawn: &[("world_mins", "-10444 -5316 -3932"), ("world_maxs", "5432 5586 4211"), ("mapversion", "158")],
    reason: "level 3's block marked UP (func_door *20: movedir down, 2 units thick, lip 10, speed 300) rises 8 units at \
             300 u/s when touched; jumping off it as it rises is the only way up to the next row of blocks, 143 units \
             higher (bhop.rip replay: 598 u/s up off the block). With the travel clamped at 0 the level can't be \
             finished (feedback 2026-10-15, Jman42).",
}];

/// The map's signed-door-travel entry, if `entities` is one of the `SIGNED_DOOR_TRAVEL` builds.
pub(crate) fn signed_door_travel(entities: &[Entity]) -> Option<&'static SignedDoorTravel> {
    let world = entities.iter().find(|e| e.classname().eq_ignore_ascii_case("worldspawn"))?;
    SIGNED_DOOR_TRAVEL.iter().find(|m| m.worldspawn.iter().all(|(k, v)| world.get(k) == Some(*v)))
}

/// Maps whose route needs the player's own outputs and filter tests (physics v16, `PHYSICS_FIX_MAP_PLAYER_IO`), matched
/// by worldspawn keyvalues like `MAX_VELOCITY`.
///
/// All three use the same "collect N items" prefab: touching an item renames the player and adds an output to the
/// player (`!activator,AddOutput,OnUser1 <filter>:testactivator::0:1`); the next `!activator,FireUser1` fires those
/// outputs, and a chain of filter_activator_name `TestActivator` inputs (`OnPass` / `OnFail`) adds 1 to a math_counter
/// per item held. At its max the counter renames the player (`!activator,AddOutput,targetname <pass name>`), and a
/// filtered trigger_teleport in front of the rest of the course lets only that name through. Before v16 the core
/// dropped all three links (player outputs, FireUser on the player, TestActivator), so the counter never moved and the
/// teleport sent every player back. Audit of every local BSP (2026-10-25, research/SYNTHETIC-DOOR-1025.md): these three
/// are the only maps that add outputs to the player and fire them.
pub(crate) struct PlayerIo {
    pub map: &'static str,
    /// Worldspawn keyvalues that must match exactly (bounds and Hammer's mapversion pin the build).
    pub worldspawn: &'static [(&'static str, &'static str)],
    /// First physics version the entry runs at (with `PHYSICS_FIX_MAP_PLAYER_IO`): 16 for the original three.
    pub min_physics: u32,
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

pub(crate) const PLAYER_IO: &[PlayerIo] = &[
    PlayerIo {
        map: "bhop_synthetic_fix",
        worldspawn: &[("world_mins", "-15884 -16291 -14628"), ("world_maxs", "15856 16291 13654"), ("mapversion", "50")],
        min_physics: 16,
        reason: "stage 3's potion room: three potions (trigger_multiple *100..*102) feed counter_potcount, whose max \
                 renames the player potpass; the door (trigger_teleport *98, filter_potpass, the room's whole exit) \
                 sends everyone else back to teleport_12. Its stage 4 / 7 tick plates also send filter_*,TestActivator \
                 (feedback 2026-10-25, GothQueen: \"The door doesn't seem to open after collecting three bottles\")",
    },
    PlayerIo {
        map: "bhop_wonderland",
        worldspawn: &[("world_mins", "-11616 -16184 -13814"), ("world_maxs", "12588 15864 2454"), ("mapversion", "136")],
        min_physics: 16,
        reason: "the cp3 key room: three keys (*241..*243) feed counter, whose max renames the player ng0_pass; only \
                 that name takes the exit teleport *244 to cp4a",
    },
    PlayerIo {
        map: "bhop_lego3",
        worldspawn: &[("world_mins", "-13216 -4576 -3680"), ("world_maxs", "11136 12288 1856"), ("mapversion", "4978")],
        min_physics: 16,
        reason: "three coins (*3..*5) feed counter at checking_trigger *171, whose max renames the player ng0_pass; \
                 everyone else meets the denied teleport *178 and push *177",
    },
    PlayerIo {
        map: "bhop_iso",
        // GameBanana 733101 file 1866671 = the main.fastdl.me build, BSP sha256 92af3d97fc0ceadf65f8a6c99820f32299078c4b20306569b1c8a8b8b7fa9606.
        worldspawn: &[("world_mins", "-2757 -6689 -1463"), ("world_maxs", "2757 6689 593"), ("mapversion", "100")],
        min_physics: 30,
        reason: "fail floors *49 / *53 send you to your checkpoint through filter_activator_name TestActivator chains \
                 (Checkpoint9 iso_checkpoint9* -> tele9, else Checkpoint8 -> tele8 / tele7; Checkpoint11 -> tele11 / tele10) \
                 and the one-jump pad *50 (OnEndTouch OneJumpUsed) sends a second exit to tele9; without them a fall is \
                 not caught and the pit floor under *49 leads to the one-jump shaft",
    },
    PlayerIo {
        map: "bhop_enlightened",
        // GameBanana 124947 = the main.fastdl.me build, BSP sha256 50c3fb4180bfcf50aaa267cedebd8ee73cc743bc8323146d40b6f1bc436d4567.
        worldspawn: &[("world_mins", "-12032 -15584 -15776"), ("world_maxs", "13504 15248 512"), ("mapversion", "344")],
        min_physics: 31,
        reason: "the same collect-N prefab as wonderland / lego3, as an anti-glitch check: 11 checkpoint triggers \
                 (filter anti_glitch_filter_d_1..11) give the player OnUser1 testactivator outputs and feed counter \
                 (max 11) through TestActivator OnFail; its max renames the player ng0_pass, the only name the gate \
                 trigger_teleport *197 (filter anti_glitch_filter_0_passed) sends on to s7; v0.0.46 batch",
    },
];

/// The map's player-I/O entry, if `entities` is one of the `PLAYER_IO` builds.
pub(crate) fn player_io(entities: &[Entity]) -> Option<&'static PlayerIo> {
    let world = entities.iter().find(|e| e.classname().eq_ignore_ascii_case("worldspawn"))?;
    PLAYER_IO.iter().find(|m| m.worldspawn.iter().all(|(k, v)| world.get(k) == Some(*v)))
}

/// Maps whose route goes through DanZay's VScript objective gates (`scripts/vscripts/danzay/nonlinear*.nut`), which
/// physics v16 emulates natively on these maps only (`PHYSICS_FIX_MAP_PLAYER_IO`, `game/vscript.rs`), matched by
/// worldspawn keyvalues like `PLAYER_IO`. The core runs no VScript; without the emulation the gates do nothing.
/// Scan of every catalogue BSP (2026-10-24, research/RELEASE-MAPS-DISCORD-1024.md): the only map with scripts.
pub(crate) struct NonlinearObjectives {
    pub map: &'static str,
    /// Worldspawn keyvalues that must match exactly (bounds and Hammer's mapversion pin the build).
    pub worldspawn: &'static [(&'static str, &'static str)],
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

pub(crate) const NONLINEAR_OBJECTIVES: &[NonlinearObjectives] = &[NonlinearObjectives {
    map: "bhop_cooksassistant",
    worldspawn: &[("world_mins", "0 0 0"), ("world_maxs", "8192 8704 576"), ("mapversion", "1085")],
    reason: "the cook's kitchen (end zone) is behind two doorways, each a rebound gate (*10, *12) and a teleport gate \
             (*3, *11) named 4: 4 of the 4 ingredient triggers (*4..*7) must be touched since the start room's reset \
             (*8, *9). Without them the end is a 13 s walk from the start (SourceJump WR for the quest: 32.6 s)",
}];

/// The map's objective-system entry, if `entities` is one of the `NONLINEAR_OBJECTIVES` builds.
pub(crate) fn nonlinear_objectives(entities: &[Entity]) -> Option<&'static NonlinearObjectives> {
    let world = entities.iter().find(|e| e.classname().eq_ignore_ascii_case("worldspawn"))?;
    NONLINEAR_OBJECTIVES.iter().find(|m| m.worldspawn.iter().all(|(k, v)| world.get(k) == Some(*v)))
}

/// Physics v19 map-local mechanics. Entity fingerprint covers every retained key/value (including order),
/// excluding outputs, which the verifier stores separately. Completeness additionally pins the entire BSP SHA256.
pub(crate) struct MapMechanics {
    pub map: &'static str,
    pub fingerprint: u32,
    pub makers: bool,
    pub velocity_scripts: bool,
}

/// Owned Stripper-style map edits, applied to runtime spawn state only at physics 19.
/// The enclosing MapMechanics fingerprint pins the original retained entity build.
pub(crate) struct TrainOrientationEdit {
    pub map: &'static str,
    pub targetname: &'static str,
    pub model: &'static str,
    pub orientation_type: i64,
    /// First physics version using this edit; older versions keep the authored orientation.
    pub min_physics: u32,
}

pub(crate) const TRAIN_ORIENTATION_EDITS_V19: &[TrainOrientationEdit] = &[
    // bhop_areaportal_v1, BSP SHA256 d0e43b68978db9ed43222e01159d0ab7685cc78b02b7263b1266bb8f7a295416.
    // Stripper equivalent: match func_tracktrain / rede3da / *26, replace orientationtype "1" with "0".
    // srcds rolls its 180-degree push back in the following VPhysics shadow stage; our core lacks that stage.
    // This is our explicit map edit to retain translation without turning riders, NOT VPhysics emulation.
    // Keep speed, path_tracks, outputs and the shared pusher unchanged. research/MAP-REPORTS-0.0.30.md §1.
    TrainOrientationEdit { map: "bhop_areaportal_v1", targetname: "rede3da", model: "*26", orientation_type: 0, min_physics: 19 },
    // The same edit for the green train, physics 21 on: its 180-degree push turns riders around and leaves them turned.
    TrainOrientationEdit { map: "bhop_areaportal_v1", targetname: "gamstvonorm", model: "*30", orientation_type: 0, min_physics: 21 },
];

/// The map has spawn state that differs from physics v21 on, so crossing that version restarts it (`Game::set_settings`).
pub(crate) fn v21_spawn_edits(mechanics: Option<&MapMechanics>) -> bool {
    mechanics.is_some_and(|m| TRAIN_ORIENTATION_EDITS_V19.iter().any(|e| e.map == m.map && e.min_physics == super::PHYSICS_V21))
}
impl MapMechanics {
    pub fn player_io(&self) -> bool {
        self.makers || matches!(self.map, "bhop_crutle4_css" | "bhop_crutle3_css" | "bhop_enlightened2"
            | "bhop_balaco" | "bhop_4triedsame" | "kz_fastcombowombo" | "bhop_sina_fix" | "bhop_treason")
    }
}
pub(crate) const MECHANICS_V19: &[MapMechanics] = &[
    // Player reports, exact entity builds; no scripts/makers/player I/O enabled by these entries.
    MapMechanics { map: "bhop_areaportal_v1", fingerprint: 0xb83dc69d, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_profane", fingerprint: 0x6282cf5e, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_playboy_csgo", fingerprint: 0x7b264d5d, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_ceaseless", fingerprint: 0x829ab1d3, makers: false, velocity_scripts: true },
    MapMechanics { map: "bhop_cutekittenz2", fingerprint: 0x7b2aa5ac, makers: true, velocity_scripts: false },
    MapMechanics { map: "bhop_vandora", fingerprint: 0x73333401, makers: true, velocity_scripts: false },
    MapMechanics { map: "bhop_ponpon_fix", fingerprint: 0x115add2e, makers: true, velocity_scripts: false },
    MapMechanics { map: "bhop_retrowave", fingerprint: 0x1341a8e6, makers: true, velocity_scripts: false },
    MapMechanics { map: "bhop_akb_tutorial", fingerprint: 0x0a2964d3, makers: true, velocity_scripts: false },
    // Original paks contain no .nut files; these exact missing-file calls have no side effects.
    MapMechanics { map: "bhop_k2", fingerprint: 0x157753a0, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_k3", fingerprint: 0xd4a11278, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_prig_skok_2", fingerprint: 0x022e7a8b, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_rpg", fingerprint: 0xcf6581d7, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_avantasia", fingerprint: 0x0b414fd1, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_crutle4_css", fingerprint: 0x82e3aa85, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_crutle3_css", fingerprint: 0x2014834a, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_enlightened2", fingerprint: 0x0e8b64ba, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_balaco", fingerprint: 0x18c4daa3, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_4triedsame", fingerprint: 0x0c832785, makers: false, velocity_scripts: false },
    MapMechanics { map: "kz_fastcombowombo", fingerprint: 0x6488bde3, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_sina_fix", fingerprint: 0xd39597cb, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_collective", fingerprint: 0x9befc103, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_api_kowka", fingerprint: 0xe3778369, makers: false, velocity_scripts: false },
    MapMechanics { map: "kz_bhop_liminal", fingerprint: 0x1b4bf86b, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_surf_apex", fingerprint: 0x0382bb33, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_treason", fingerprint: 0x3b951e2a, makers: false, velocity_scripts: false },
    MapMechanics { map: "bhop_prototype01", fingerprint: 0x4b656963, makers: false, velocity_scripts: false },
 ];

pub(crate) fn mechanics_v19(entities: &[Entity]) -> Option<&'static MapMechanics> {
    let fingerprint = entity_fingerprint(entities);
    MECHANICS_V19.iter().find(|m| m.fingerprint == fingerprint)
}

/// Physics v25: exact builds first imported in v0.0.37, both with the 1-hop block teleporter prefab already live on
/// bhop_cutekittenz2 / bhop_vandora / bhop_ponpon_fix (platform OnStartTouch `filter_*` TestActivator -> the filter
/// matching the player's name spawns `teleporter_N` at the player for 4 s and renames them; landing in a live one
/// renames them `tele` and the map's teleport_filter triggers send them back). research/maps-v37/hard-maps.md.
///
/// Matched on `build_digest_v25`, not only the entity CRC: a rebuild that changes any entity key/value, any output
/// (delays included), the brush/displacement collision, a packed physics material or the solid props gets none of this. Nothing here is active before v25, and nothing in
/// `MECHANICS_V19` changes: v1..24 simulate these BSPs exactly as before.
pub(crate) struct BuildV25 {
    pub map: &'static str,
    /// `entity_fingerprint` (cheap pre-check before the digest).
    pub fingerprint: u32,
    /// `build_digest_v25`, hex.
    pub digest: &'static str,
    /// Mechanics for a build outside `MECHANICS_V19`, active from v25 (player I/O + makers).
    pub mechanics: Option<MapMechanics>,
    /// Maker inputs run from v25 (for a `MECHANICS_V19` build whose makers were reviewed later).
    pub makers: bool,
}

pub(crate) static BUILDS_V25: [BuildV25; 2] = [
    // BSP sha256 a0bab77ede3315fbaea70bb79c4b7f7b01cd9aa136964d12817bf85b1b20ddad (main.fastdl.me), 38 prefab blocks.
    BuildV25 {
        map: "bhop_hellopro2",
        fingerprint: 0x86b9ed90,
        digest: "c1540e42cc024891369a408a805d2c1702818c7bd66282f80f69b56d18cecd3f",
        mechanics: Some(MapMechanics { map: "bhop_hellopro2", fingerprint: 0x86b9ed90, makers: true, velocity_scripts: false }),
        makers: true,
    },
    // BSP sha256 f17561e687ea79f2598153f1ba068f3a77148e1624cd60b36e4a0682546993f0: its MECHANICS_V19 player I/O stays
    // v19; the eight maker templates (48 prefab blocks) run from v25.
    BuildV25 { map: "bhop_4triedsame", fingerprint: 0x0c832785, digest: "22d835bab00b5c0d082db2e05f648906a5607680abdc90d0a7415b30565c6e5d", mechanics: None, makers: true },
];

/// SHA-256 over the physics inputs of a build: every retained entity key/value (output pairs skipped, so the full and
/// the verifier's parse agree), every parsed output with its delay and fire count, the decoded collision lumps (planes,
/// nodes, leafs, models, leafbrushes, brushes, brushsides, texinfo, texdata, dispinfo, disp verts, disp tris), the
/// `$surfaceprop`/`$surfaceprop2` the packed materials give each texdata (`physics::packed_texdata_surfaces`), and the
/// prop collision sources (model, solidity, pose, flags). apps/api/src/bsp-strip.ts copies those lumps byte for byte
/// (it only drops non-solid displacements, which neither v25 build has: a build where it did would fail closed in the
/// verifier, so test its stripped BSP) and keeps every packed `.vmt`, so the full BSP and the stripped physics BSP give
/// the same digest (tested). Not covered: the bytes of prop collision models (`.phy`), which the client may also
/// receive later from hosted content; a build is still pinned by its full BSP sha256 in completeness and admission.
pub(crate) fn build_digest_v25(bsp: &playsrc_bsp::Bsp, entities: &[Entity], outputs: &[Vec<crate::entities::Output>]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(b"bunnyhop build v25\0");
    for e in entities {
        for (k, v) in &e.pairs {
            if crate::entities::Output::parse(k, v).is_some() { continue; }
            h.update(k.as_bytes()); h.update([0]);
            h.update(v.as_bytes()); h.update([0]);
        }
        h.update([255]);
    }
    for (i, list) in outputs.iter().enumerate() {
        for o in list {
            h.update((i as u32).to_le_bytes());
            for s in [&o.event, &o.target, &o.input, &o.param] { h.update(s.as_bytes()); h.update([0]); }
            h.update(o.delay.to_le_bytes());
            h.update(o.times.to_le_bytes());
        }
    }
    // Brush collision, its contents flags (brushes, leafs) and surfaces (brushsides -> texinfo -> texdata), and the
    // displacement collision (dispinfo, vertices, triangle tags).
    for index in [playsrc_bsp::PLANES, playsrc_bsp::NODES, playsrc_bsp::LEAFS, playsrc_bsp::MODELS,
        playsrc_bsp::LEAFBRUSHES, playsrc_bsp::BRUSHES, playsrc_bsp::BRUSHSIDES, playsrc_bsp::TEXINFO,
        playsrc_bsp::TEXDATA, playsrc_bsp::DISPINFO, playsrc_bsp::DISP_VERTS, playsrc_bsp::DISP_TRIS] {
        let bytes = bsp.lump(index).map(|l| l.bytes(bsp)).unwrap_or(&[]);
        h.update((index as u32).to_le_bytes());
        h.update((bytes.len() as u64).to_le_bytes());
        h.update(bytes);
    }
    // Physics materials: the surface properties the packed `.vmt` files give each texdata (friction, surface type).
    h.update(b"surfaces\0");
    for (primary, secondary) in crate::physics::packed_texdata_surfaces(bsp) {
        h.update(primary.to_le_bytes());
        h.update(secondary.to_le_bytes());
    }
    // Prop collision sources: which props are solid, where, and how (static prop lump + prop entities).
    h.update(b"props\0");
    for p in crate::physics::prop_sources(bsp, entities, &mut Vec::new()) {
        h.update(p.name.as_bytes()); h.update([0, p.solidity, u8::from(p.settle), u8::from(p.dynamic)]);
        for v in p.origin.iter().chain(&p.angles).chain(std::iter::once(&p.scale)) { h.update(v.to_le_bytes()); }
        h.update(p.tag.to_le_bytes());
        if let Some((mode, mass, force)) = p.pushaway { h.update(mode.to_le_bytes()); h.update(mass.to_le_bytes()); h.update([u8::from(force)]); }
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// The reviewed v25 build this map is, if any: the entity CRC first, then the full digest.
pub(crate) fn build_v25(bsp: &playsrc_bsp::Bsp, entities: &[Entity], outputs: &[Vec<crate::entities::Output>]) -> Option<&'static BuildV25> {
    let fingerprint = entity_fingerprint(entities);
    let candidate = BUILDS_V25.iter().find(|b| b.fingerprint == fingerprint)?;
    (build_digest_v25(bsp, entities, outputs) == candidate.digest).then_some(candidate)
}

/// CRC of every retained key/value in order, without outputs, which the verifier stores separately.
pub(crate) fn entity_fingerprint(entities: &[Entity]) -> u32 {
    let mut hash = crc32fast::Hasher::new();
    for e in entities {
        for (k, v) in &e.pairs {
            if crate::entities::Output::parse(k, v).is_some() { continue; }
            hash.update(k.as_bytes()); hash.update(&[0]);
            hash.update(v.as_bytes()); hash.update(&[0]);
        }
        hash.update(&[255]);
    }
    hash.finalize()
}

/// Maps whose func_door / func_button brushes follow their move parent (physics v21). `CBaseDoor` is an ordinary
/// MOVETYPE_PUSH child in Source, so the door turns with its parent and travels in the parent's space. The core has
/// always held a door's brush at base origin + travel and never turned it. Not global: bhop_guly, bhop_addict_v2,
/// bhop_eazy_v2, bhop_monster_jam and bhop_mario_fxd have the same setup and real runs on some of their boards, see
/// research/parented-doors-v21/scan.json. Matched by entity fingerprint like `MECHANICS_V19`.
pub(crate) struct ParentedDoors {
    pub map: &'static str,
    pub fingerprint: u32,
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

pub(crate) const PARENTED_DOORS_V21: &[ParentedDoors] = &[ParentedDoors {
    map: "bhop_wayz",
    fingerprint: 0x5a757368,
    reason: "level 10's three-layer floor (func_door *148) is parented to the rotator 10throll with the teleports *1 and \
             *3, all cut with the same holes. With the floor held still, the holes line up with the teleports' only near \
             rotor angle 0 and the map can't be finished (feedback 2026-10-30, lfyzl; bhop.rip's recording falls through \
             floor 1 at 10 different world angles). The rolling logs *79, *92 and *96 follow roll71, roll5 and roll2.",
}];

/// The map's parented-door entry, if `entities` is one of the `PARENTED_DOORS_V21` builds.
pub(crate) fn parented_doors_v21(entities: &[Entity]) -> Option<&'static ParentedDoors> {
    let fingerprint = entity_fingerprint(entities);
    PARENTED_DOORS_V21.iter().find(|m| m.fingerprint == fingerprint)
}

/// The same parented-door behaviour as `PARENTED_DOORS_V21`, from physics v24, on these reviewed builds.
pub(crate) const PARENTED_DOORS_V24: &[ParentedDoors] = &[ParentedDoors {
    map: "bhop_playboy_csgo",
    fingerprint: 0x7b264d5d,
    reason: "the spiral stair room: 25 bhop steps (func_door *430, *455..*478, touch opens, down 35 u/s) are parented to \
             the column rot2 (func_rotating *395), which trigger *524 starts at 40 deg/s. The teleport *525 that fills \
             the gaps between the steps is parented to rot2 too, and the core has always turned it with the column, but \
             held the steps still, so the teleport swept over the steps and sent the player back to level212 (feedback \
             2026-11-02, Throw: \"broken level, only triggers spin, not actual jumps\"). The steps are the map's only \
             parented doors.",
}];

/// Builds whose solid prop_dynamic children of movers follow their parent in collision and drawing from physics v24.
/// In Source a prop_dynamic is an ordinary hierarchy child with its own VPhysics shadow; the core has always left out
/// parented props ("prop hierarchies are not simulated"). bhop_dtt_trainning2: every block is a crate, pylon or vending
/// machine prop parented to a func_door that sinks when touched (36 of them); srcds lands a player dropped on one at z 66 on
/// the crate (tools/parity `adds_dtt_drop`), the core let them fall through to the teleport below. Our WR was 56 s against
/// 15-18 s on CS:S servers (feedback 2026-11-02, Kahova: tier report "really struggling with the mechanic of this map").
pub(crate) const PARENTED_PROPS_V24: &[ParentedDoors] = &[ParentedDoors {
    map: "bhop_dtt_trainning2",
    fingerprint: 0x11396e39,
    reason: "36 bhop blocks are props parented to sinking func_doors",
}];

/// The map's v24 parented-prop entry, if `entities` is one of the `PARENTED_PROPS_V24` builds.
pub(crate) fn parented_props_v24(entities: &[Entity]) -> Option<&'static ParentedDoors> {
    let fingerprint = entity_fingerprint(entities);
    PARENTED_PROPS_V24.iter().find(|m| m.fingerprint == fingerprint)
}

/// The map's v24 parented-door entry, if `entities` is one of the `PARENTED_DOORS_V24` builds.
pub(crate) fn parented_doors_v24(entities: &[Entity]) -> Option<&'static ParentedDoors> {
    let fingerprint = entity_fingerprint(entities);
    PARENTED_DOORS_V24.iter().find(|m| m.fingerprint == fingerprint)
}

/// Maps whose player-activated outputs run on EventQueueFix's clock from physics v23: no player clock lead
/// (`Game::player_clock_lead`). A touch-fired "0.2 s" output lands 20 + 1 commands later, not 20 + 1 + 5.
///
/// Stock CS:S times outputs on the player's usercmd clock (60 ms ahead of the server), and the core, tools/parity and the
/// bot in srcds all agree on that. But real timer servers run eventqueuefix: on the anti-hop blocks of these maps
/// (`OnStartTouch gravity 40` at 0.2 s, `gravity 1` at 0.3 s) 11 recordings from Lodge, Yatta, Flappy, tommyhops and bhop.rip
/// show the slam exactly 21 commands after the touch 332 times (KawaiiClan Climb, without the plugin, shows 24 to 30). The core
/// had 26, so a player timing a block as on those servers jumped into the last 5 ticks of gravity 40: staff's "anti hop
/// triggers are way too long" on every kz_ map. Every delayed output moves with it, also `targetname` windows, as on those
/// servers: a block with an 0.09 s `targetname` gives 9 ticks to leave, not 14.
///
/// Two more maps, both reported as a broken booster and with no finisher yet. bhop_trampislow's `*280` names the player 0.01 s
/// after they touch it, and the 46 u tall `*279` above it pushes only that name, at +150 u/s a tick: with the lead the player has
/// nearly left it before the name lands (peak 952 u/s, the recording 1138). bhop_handsuplol's start booster lands 6 ticks after
/// the touch instead of at once.
pub(crate) struct EventClock {
    pub map: &'static str,
    pub fingerprint: u32,
}

macro_rules! event_clock {
    ($($map:literal $fingerprint:literal,)*) => { &[$(EventClock { map: $map, fingerprint: $fingerprint },)*] };
}

pub(crate) const EVENT_CLOCK_V23: &[EventClock] = event_clock![
    "bhop_handsuplol" 0x4a879cf8,
    "bhop_trampislow" 0x5f6f6f69,
    "kz_bhop_badg3s" 0x2ea8e001,
    // Same entity lump as bhop_benchmark, so that map is on this clock too: the same course.
    "kz_bhop_benchmark" 0x2093b2f4,
    "kz_bhop_cartooncastle_b1" 0xf00e4cde,
    "kz_bhop_delusional" 0x7bb19631,
    "kz_bhop_deserted" 0x060c9847,
    "kz_bhop_essence" 0x1945b858,
    "kz_bhop_global" 0x46491236,
    "kz_bhop_indiana" 0x07e6e0f5,
    "kz_bhop_kairo" 0xbf8a1b29,
    "kz_bhop_kantan" 0x332fb34d,
    "kz_bhop_knothard" 0x396b532d,
    "kz_bhop_learning" 0x5d96a09a,
    "kz_bhop_liminal" 0x1b4bf86b,
    "kz_bhop_lj" 0x331cffb3,
    "kz_bhop_minimal" 0xd275d4d9,
    "kz_bhop_nothing" 0x60c2e3e4,
    "kz_bhop_peaceful" 0x4ebea1df,
    "kz_bhop_proxy_null" 0xa9f690e6,
    "kz_bhop_solitude" 0x01365e71,
    "kz_bhop_strafe_comjump2_v2" 0xc4b8d28b,
    "kz_bhop_yonkoma" 0x46708c81,
];

/// The same clock as `EVENT_CLOCK_V23`, from physics v24, on these builds. bhop_4tele (added in v0.0.36): its pads rename the
/// player `boosted` on touch (`*211`, `*213`, ...; `*319` with a 0.02 s basevelocity), and a trigger_push filtered on that name
/// lifts them. Recordings from offstyles (eventqueuefix) show the lift from the next command; with the player clock lead it
/// landed 5 commands late and the lift fell 80 u/s short.
pub(crate) const EVENT_CLOCK_V24: &[EventClock] = event_clock!["bhop_4tele" 0x24e842ac,];

/// The same clock from physics v29, on these builds. Their gravity lift is a trigger_multiple whose OnStartTouch sets the
/// player's gravity to -1 and OnEndTouch back to 1, both with no delay (bhop_bistro_7 `*2`, bhop_bistro_6 `*7`). With the
/// player clock lead, OnStartTouch's output lands 5 commands after the touch but EndTouch's at the end of the frame on the
/// server clock, so a touch of 1 to 4 ticks (grazing the shaft's edge) ran "gravity 1" before "gravity -1" and left the
/// player floating up to the ceiling until they re-entered the lift or restarted. On eventqueuefix servers, where these
/// maps' times and zones come from, both land on the next command in touch order.
pub(crate) const EVENT_CLOCK_V29: &[EventClock] = event_clock![
    "bhop_bistro_6" 0xfccd7e4e,
    "bhop_bistro_7" 0x863ea0a0,
];

/// The same clock from physics v30, on this build, plus eventqueuefix's handling of a delay too long for its tick
/// counter (`Game::queue_delay`). bhop_4triedsame's "ускоритель" pad (`*865`) has `OnStartTouch !activator,AddOutput,
/// basevelocity 1455.21 -363,8.03438e+28,0`: the delay field reads 8.03438e28 s. Stock CS:S (and the core before v30)
/// queues it that far ahead, so the boost never comes. eventqueuefix (hermansimensen/eventqueue-fix, eventqueuefix.sp
/// `DHook_AddEventThree`) converts a player-activated delay to ticks with `RoundToCeil((delay - FLT_EPSILON) /
/// GetTickInterval())`; past 2^31 ticks that is INT_MIN on x86 (cvttss2si), which its `OnPlayerRunCmd` fires on the next
/// command, as a 0 delay. SourceJump, KawaiiClan and eufrag, where the map's tier comes from, run the plugin. The rest of
/// the map's player outputs (the room's gravity 44 slam, the 1-hop teleporters) move to that clock too, as on those servers.
///
/// bhop_enlightened (added in v0.0.46, MAP_MIN_PHYSICS 31, so no run of it is older than v31): its anti-glitch gate (`PLAYER_IO`)
/// is `checking_trigger` (`*3`, 48 u deep), which names the player `ng0` and 0.02 s later plays back their `OnUser1`
/// checkpoints into `counter`, whose `OnHitMax` names them `ng0_pass`; the teleport `*197` right behind it lets only that name
/// through. With the player clock lead the name lands 6 commands after the touch, when a player at 1250 u/s is already past
/// the gate (the offstyles.net recordings go through it 3 commands after entering `*3`); on this clock the chain lands in time.
pub(crate) const EVENT_CLOCK_V30: &[EventClock] = event_clock![
    "bhop_4triedsame" 0x0c832785,
    "bhop_enlightened" 0xfc70ef41,
];

/// Builds whose triggers the player touches with the previous tick's hull from physics v30 (`Game::touch_hull`), as
/// CS:S does on every map: `CPlayerMove::RunCommand` runs ProcessMovement, then `ProcessImpacts` ->
/// `PhysicsTouchTriggers`, which tests the collision prop's bounds, and only `CBasePlayer::PostThink` sets those bounds
/// from the new duck state (SDK 2013 player_command.cpp, movehelper_server.cpp, player.cpp "set correct collision bounds
/// (may have changed in player movement code)"). So on the command that ducks in the air (origin lifted 8.5) the touch
/// still uses the 62-unit standing box, reaching 8.5 higher than the head was. bhop_theory_hard's stage 10 (the only way
/// from the lower route to the upper) is a playerclip at z 32..40 with the teleport `*80` (to the pyramid, `stage10_2`)
/// at 40..45 and the stage reset `*33` at 45..50 on top of it: a duck press with the head at the clip reaches `*80`.
/// The core tested the new hull, so stage 10 couldn't be finished. Per map only: doing this everywhere moves timer zone
/// touches too (research/PHYSICS-30.md).
pub(crate) struct StaleTouchHull {
    pub map: &'static str,
    pub fingerprint: u32,
}

pub(crate) const STALE_TOUCH_HULL_V30: &[StaleTouchHull] = &[StaleTouchHull { map: "bhop_theory_hard", fingerprint: 0x7cdad20a }];

/// The map's entry in `STALE_TOUCH_HULL_V30`, if `fingerprint` (`entity_fingerprint`) is that build.
pub(crate) fn stale_touch_hull_v30(fingerprint: u32) -> Option<&'static StaleTouchHull> {
    STALE_TOUCH_HULL_V30.iter().find(|m| m.fingerprint == fingerprint)
}

/// The map's entry in `EVENT_CLOCK_V30`, if `fingerprint` (`entity_fingerprint`) is that build.
pub(crate) fn event_clock_v30(fingerprint: u32) -> Option<&'static EventClock> {
    EVENT_CLOCK_V30.iter().find(|m| m.fingerprint == fingerprint)
}

/// The map's entry in `EVENT_CLOCK_V29`, if `fingerprint` (`entity_fingerprint`) is one of those builds.
pub(crate) fn event_clock_v29(fingerprint: u32) -> Option<&'static EventClock> {
    EVENT_CLOCK_V29.iter().find(|m| m.fingerprint == fingerprint)
}

/// The map's entry in `EVENT_CLOCK_V24`, if `fingerprint` (`entity_fingerprint`) is one of those builds.
pub(crate) fn event_clock_v24(fingerprint: u32) -> Option<&'static EventClock> {
    EVENT_CLOCK_V24.iter().find(|m| m.fingerprint == fingerprint)
}

/// The map's entry in `EVENT_CLOCK_V23`, if `fingerprint` (`entity_fingerprint`) is one of those builds.
pub(crate) fn event_clock_v23(fingerprint: u32) -> Option<&'static EventClock> {
    EVENT_CLOCK_V23.iter().find(|m| m.fingerprint == fingerprint)
}

/// A trigger_teleport sent somewhere else from physics v23. Only reviewed mapper mistakes; the map is otherwise CS:S's.
pub(crate) struct TeleportTargetEdit {
    #[allow(dead_code)]
    pub map: &'static str,
    pub fingerprint: u32,
    pub model: usize,
    pub from: &'static str,
    pub to: &'static str,
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

pub(crate) const TELEPORT_TARGET_EDITS_V23: &[TeleportTargetEdit] = &[TeleportTargetEdit {
    map: "bhop_benchmark",
    fingerprint: 0x2093b2f4,
    model: 497,
    from: "67",
    to: "100",
    reason: "the xhop block *497 at (656, 2160, 2752) sends a player who stays on it to destination 67, a stage 20 minutes back \
             (1792, 12416, -152), where the map's other six teleports to 67 are. Every other teleport around it goes to 100, the \
             start of this stage (1008, 2432, 2632). maeson lost 21 minutes to it on 2026-10-31 on their 72:04 run. The same in \
             real CS:S, so the mapper's mistake, not ours. kz_bhop_benchmark has the same entity lump and the same trigger.",
}];

/// The destination of teleport `model` on this build under physics v23, if it has been edited.
pub(crate) fn teleport_target_v23(entities_fingerprint: u32, model: usize, target: &str) -> Option<&'static str> {
    TELEPORT_TARGET_EDITS_V23
        .iter()
        .find(|e| e.fingerprint == entities_fingerprint && e.model == model && e.from == target)
        .map(|e| e.to)
}

/// v23: reviewed builds whose route needs `logic_case` PickRandom and `AddOutput target` on a trigger_teleport (with a
/// `!activator` landmark, as these maps use it). bhop_crutle5_css's first level ends in a trigger_teleport with no
/// target: touching it picks a case that gives it one (research/MAPS-FINISH-V34.md). Exact entity builds only.
#[allow(dead_code)] // `map` documents the row, as in `ParentedDoors`.
pub(crate) struct LogicCaseV23 {
    pub map: &'static str,
    pub fingerprint: u32,
}
pub(crate) const LOGIC_CASE_V23: &[LogicCaseV23] = &[LogicCaseV23 { map: "bhop_crutle5_css", fingerprint: 0xdfb87918 }];
pub(crate) fn logic_case_v23(entities: &[crate::entities::Entity]) -> Option<&'static LogicCaseV23> {
    let fingerprint = entity_fingerprint(entities);
    LOGIC_CASE_V23.iter().find(|m| m.fingerprint == fingerprint)
}

/// Entity props CS:S deletes when the map spawns, which the core has always kept (physics v24 removes them at reset).
/// Source `CBaseProp::Spawn` (props.cpp) removes a plain `prop_dynamic` whose model has a `prop_data` block in its MDL
/// keyvalues ("has propdata which means that it be used on a prop_physics. DELETED.") unless the prop_data allows static,
/// and a plain `prop_physics` whose model has none ("must be used on a prop_static. DELETED."). The core reads no MDL
/// keyvalues (the verifier's physics content has only the collision models), so the deleted props are listed per build,
/// from a scan of every catalogue BSP against the CS:S and HL2 VPKs and each map's pakfile (2026-11-03,
/// /tmp/bh-0036/maps-work/stuck/propdata-scan.json). Matched by entity fingerprint, then class, model and origin exactly.
pub(crate) struct DeletedProps {
    #[allow(dead_code)]
    pub map: &'static str,
    pub fingerprint: u32,
    /// (classname, model, origin) as in the entity lump.
    pub props: &'static [(&'static str, &'static str, &'static str)],
}

pub(crate) const CS_DELETED_PROPS_V24: &[DeletedProps] = &[
    // The three barrels stand on the route (-3296, 3320); real srcds traces straight through them to the floor and its
    // entity list has none of these 7 (feedback 2026-10-29, NotZed: "is this map broken?"). The lights also fell to the
    // floor in the core.
    DeletedProps {
        map: "bhop_hell",
        fingerprint: 0x1c85d480,
        props: &[
            ("prop_dynamic", "models/props/cs_assault/barrelwarning.mdl", "-3232 3320 360"),
            ("prop_dynamic", "models/props/cs_assault/barrelwarning.mdl", "-3296 3320 360"),
            ("prop_dynamic", "models/props/cs_assault/barrelwarning.mdl", "-3360 3320 360"),
            ("prop_dynamic", "models/props_canal/boat002b.mdl", "-1784 2606 198"),
            ("prop_physics", "models/props/de_prodigy/lighthanging.mdl", "8360 4672 376"),
            ("prop_physics", "models/props/de_prodigy/lighthanging.mdl", "8366 4556 376"),
            ("prop_physics", "models/props/de_prodigy/lighthanging.mdl", "8362 4132 376"),
        ],
    },
    DeletedProps {
        map: "bhop_ecodus",
        fingerprint: 0x54ba2443,
        props: &[
            ("prop_dynamic", "models/props/cs_office/plant01.mdl", "4775 -3485 143"),
            ("prop_dynamic", "models/props/cs_office/plant01.mdl", "4775 -3301 143"),
            ("prop_dynamic", "models/props/cs_office/offpaintinge.mdl", "4519 -3522.72 259"),
        ],
    },
    DeletedProps {
        map: "bhop_mirrorsedge_chpt1",
        fingerprint: 0x53aec76a,
        props: &[("prop_dynamic", "models/props_junk/cardboard_box001a.mdl", "3157 -382 -1652")],
    },
    DeletedProps {
        map: "bhop_mist_4",
        fingerprint: 0x8bf35dfa,
        props: &[
            ("prop_dynamic", "models/props/cs_office/file_cabinet1.mdl", "4036.5 -14779.5 4135.28"),
            ("prop_dynamic", "models/props/cs_office/file_cabinet1.mdl", "4036.5 -14800.5 4135.28"),
        ],
    },
    DeletedProps {
        map: "bhop_sina_fix",
        fingerprint: 0xd39597cb,
        props: &[("prop_dynamic", "models/props_wasteland/kitchen_counter001d.mdl", "8344 14267 276")],
    },
    DeletedProps {
        map: "kz_bhop_strafe_comjump2_v2",
        fingerprint: 0xc4b8d28b,
        props: &[("prop_dynamic", "models/props_c17/furniturebed001a.mdl", "1840 -208 -1293.56")],
    },
    DeletedProps {
        map: "surf_prelude_fix",
        fingerprint: 0x056e484c,
        props: &[("prop_dynamic", "models/props_gameplay/can_crushed002.mdl", "12430 -13226 13114")],
    },
];

/// Entity indices of the props CS:S deletes on this build (`CS_DELETED_PROPS_V24`); empty for every other map.
pub(crate) fn cs_deleted_props_v24(entities: &[Entity], fingerprint: u32) -> Vec<usize> {
    let Some(fix) = CS_DELETED_PROPS_V24.iter().find(|m| m.fingerprint == fingerprint) else { return Vec::new() };
    let norm = |m: &str| m.replace('\\', "/").to_ascii_lowercase();
    entities
        .iter()
        .enumerate()
        .filter(|(_, e)| {
            let (Some(model), Some(origin)) = (e.get("model"), e.get("origin")) else { return false };
            fix.props.iter().any(|(class, m, o)| e.classname().eq_ignore_ascii_case(class) && norm(model) == *m && origin == *o)
        })
        .map(|(i, _)| i)
        .collect()
}

/// Trigger outputs that fire when the player leaves the trigger, not when they enter it, from physics v24. Only mapper
/// mistakes the mapper has confirmed; every other output on the build is unchanged. Matched by entity fingerprint, then
/// the trigger's brush model.
pub(crate) struct EndTouchOutputs {
    #[allow(dead_code)]
    pub map: &'static str,
    pub fingerprint: u32,
    /// Brush models (`*N`) whose OnStartTouch outputs become OnEndTouch outputs.
    pub models: &'static [&'static str],
    /// Why, for the reader.
    #[allow(dead_code)]
    pub reason: &'static str,
}

pub(crate) const END_TOUCH_OUTPUTS_V24: &[EndTouchOutputs] = &[EndTouchOutputs {
    map: "bhop_weed_funhouse",
    fingerprint: 0x4c9105fd,
    models: &["*1", "*2"],
    reason: "the two floor boosters (512 x 512 x 8 trigger_multiples) fire `OnStartTouch !activator,AddOutput,Basevelocity \
             boostAmountX boostAmountY 1550`. With Source's vector parse (v24) that launches the player the moment they land \
             on the pad. The mapper (weedgotmefunky33) meant OnEndTouch, and staff agreed on Discord (2026-11-04): the boost \
             applies when the player leaves the pad, like a normal bhop booster. The map's only other push, a trigger_push, \
             has no brush and does nothing.",
}];

/// Entity indices whose OnStartTouch outputs fire on EndTouch on this build from physics v24 (`END_TOUCH_OUTPUTS_V24`);
/// empty for every other map.
pub(crate) fn end_touch_outputs_v24(entities: &[Entity], fingerprint: u32) -> Vec<usize> {
    let Some(fix) = END_TOUCH_OUTPUTS_V24.iter().find(|m| m.fingerprint == fingerprint) else { return Vec::new() };
    entities
        .iter()
        .enumerate()
        .filter(|(_, e)| e.classname().starts_with("trigger_") && e.get("model").is_some_and(|m| fix.models.contains(&m)))
        .map(|(i, _)| i)
        .collect()
}

/// Physics 26's reviewed builds, using the v25 physics-input digest algorithm unchanged.
/// SHA-256 of the full BSP is additionally pinned in catalogue/completeness/admission.
/// A different collision, output, surface or prop input gets no map-specific v26 behavior.
pub(crate) struct BuildV26 {
    pub map: &'static str,
    pub fingerprint: u32,
    pub digest: &'static str,
    pub coast: bool,
    pub mechanics: Option<MapMechanics>,
    pub max_velocity: Option<f32>,
}
pub(crate) const BUILDS_V26: &[BuildV26] = &[
    // Full BSP 7253cbef3f668d2b5e00b677986a12c3921e1b7518061cc73abb8c35b5de6fcb.
    BuildV26 { map: "ahop_coast", fingerprint: 0x116cea2e, digest: "eef52957fbb0c79e9c109438a71be5943f0346ccd7c6d026fc5a513b1dab3498", coast: true, mechanics: None, max_velocity: None },
    // Full BSP 02e9dc711ae77a369df332c2f59337a03834b355aeae0cc1e5874b00c09bfafc.
    BuildV26 { map: "bhop_frankerz_999xl_extreme", fingerprint: 0x687e722a, digest: "00b7e1a307092b8c97e93e8bf4dd8c2ba2b44b391e8b72f124a59f402eefee92", coast: false, mechanics: None, max_velocity: Some(100_000.0) },
    // Full BSP 06d00c1336cd3057fce6b98961fad7be0db8fceb4be6cb1dc036d7e9db8ba322.
    BuildV26 { map: "bhop_frankerz_2500xl_easyxtreme", fingerprint: 0x4cacddd6, digest: "06a452fea8eb8623e55d457d60791eb2f6ec57bf10fc1f32c0baa8c91495c61d", coast: false, mechanics: None, max_velocity: Some(100_000.0) },
    // Full BSP cd2d440b5e8453a6888c6d796f7428f21101561709ca3899d0963df9591a75aa.
    BuildV26 { map: "bhop_frankerz_999xl_extreme_sr", fingerprint: 0x371820d3, digest: "9ed84c96c6de5a1da20963de65427f5c45957ec2fa0f892f8654bf1a1b2ff116", coast: false, mechanics: None, max_velocity: Some(100_000.0) },
    // Full BSP c2b3bc1e5a3f2507df4b7aa6ed71af7c2ac38edb12c41939547d25268ec9613e.
    BuildV26 { map: "bhop_crash_egypt", fingerprint: 0x106ea9fd, digest: "9811db1fce501059d7051b7d275163caf3935b829250a8916af2075afb67f27f", coast: false, max_velocity: None,
        mechanics: Some(MapMechanics { map: "bhop_crash_egypt", fingerprint: 0x106ea9fd, makers: true, velocity_scripts: false }) },
];
pub(crate) fn build_v26(bsp: &playsrc_bsp::Bsp, entities: &[Entity], outputs: &[Vec<crate::entities::Output>]) -> Option<&'static BuildV26> {
    let fingerprint = entity_fingerprint(entities);
    let candidate = BUILDS_V26.iter().find(|b| b.fingerprint == fingerprint)?;
    (build_digest_v25(bsp, entities, outputs) == candidate.digest).then_some(candidate)
}

/// Builds on which a filter_activator_name with no `filtername` matches an unnamed entity from physics v32, as CS:S does
/// (`Game::filter_name_matches`; srcds and SDK evidence in research/PHYSICS-32.md). The rule itself is Source's and holds
/// everywhere, but our restart also clears the player's name, which a CS:S server doesn't, so a map whose start sits in such
/// a trigger would meet it on every run (bhop_apathy, bhop_crash_egypt): each map is reviewed with its board runs first.
/// Matched like `BUILDS_V26`: entity fingerprint, then the v25 build digest.
pub(crate) struct EmptyFilterName {
    pub map: &'static str,
    pub fingerprint: u32,
    pub digest: &'static str,
}

pub(crate) const EMPTY_FILTER_NAME_V32: &[EmptyFilterName] = &[
    // The start room's wall and stage 4's two gates. Full BSP
    // 9cd609d7952ac1a37f0dc11121e2e2a62449f38e93492d91d481c6d8613b364a.
    EmptyFilterName { map: "bhop_pym", fingerprint: 0x880b979d, digest: "cb30ce66ea01a12fb269d55dae6ac3fd53742d23012b5aa7a41612d3d5ec3ff0" },
    // The room around the bonus booster. Full BSP 9598a01a47c9664614e9caaefa3cbc2c13d06e8577fbb39340476afbcdc50fe4.
    EmptyFilterName { map: "bhop_kotodama2", fingerprint: 0x6c32d086, digest: "da59d5b8b00380275da75996bd1f1a84af9f85213ab7ad4ae1912f426dad4f00" },
];

pub(crate) fn empty_filter_name_v32(bsp: &playsrc_bsp::Bsp, entities: &[Entity], outputs: &[Vec<crate::entities::Output>]) -> Option<&'static EmptyFilterName> {
    let fingerprint = entity_fingerprint(entities);
    let candidate = EMPTY_FILTER_NAME_V32.iter().find(|b| b.fingerprint == fingerprint)?;
    (build_digest_v25(bsp, entities, outputs) == candidate.digest).then_some(candidate)
}
