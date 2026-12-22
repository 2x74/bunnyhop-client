//! Physics v31 (research/PHYSICS-31.md). Maps are gitignored; each test skips (with a note) when its map is absent.
//!
//! Teleport targets: a trigger_teleport resolves its target to a point destination (info_teleport_destination,
//! info_target, info_landmark) before any other entity with the name. A scan of the 1,123 live entity lumps finds 8
//! targets on 5 maps where that differs from the first entity in lump order; every other teleport resolves as on v30.
//!
//! sv_maxvelocity: bhop_grid_tf2 and bhop_oldhoppers2 (new in v0.0.46) run at 10000 per axis from v31
//! (`game/map_fixes.rs` `MAX_VELOCITY`, min_physics 31).
//!
//! Player I/O: bhop_enlightened (new in v0.0.46) runs its player outputs and TestActivator chains from v31
//! (`map_fixes::PLAYER_IO`, min_physics 31), and its outputs on EventQueueFix's clock (`EVENT_CLOCK_V30`; the map has no
//! run older than v31).

use bunnyhop_core::game::{
    EVENT_TELEPORTED, PHYSICS_LATEST, PHYSICS_V30, PHYSICS_V31, map_event_clock_v30_for, map_max_velocity_for, map_player_io_for,
};
use bunnyhop_core::{Cmd, Game, Settings};

fn load(name: &str, version: u32) -> Option<Game> {
    let path = bunnyhop_core::test_maps::map(name)?;
    let mut game = bunnyhop_core::content::load_game(&path).unwrap();
    game.set_settings(Settings { physics_version: version, ..Settings::css_bhop() });
    game.reset();
    Some(game)
}

#[test]
fn v31_is_a_known_version() {
    assert!(PHYSICS_LATEST >= PHYSICS_V31);
}

/// (map, trigger entity index in the lump, the v30 destination, the v31 destination). v30 is the first entity with the
/// name: the trigger itself (edge_re, cluster_fix *81, peachrace), another trigger (cluster_fix *386 -> *151's origin)
/// or a named light (boxes_snowy, doms). v31 is the map's info_teleport_destination.
const CASES: &[(&str, usize, [f32; 3], [f32; 3])] = &[
    ("bhop_edge_re", 41, [-1408.0, 4096.0, 296.0], [-560.0, 4096.0, 384.0]),
    ("bhop_edge_re", 43, [-3211.03, 4096.0, 296.0], [-2128.0, 4110.91, 384.0]),
    ("bhop_edge_re", 6, [-3072.0, 4096.0, 1304.0], [-4592.0, 4097.63, 1456.0]),
    ("bhop_cluster_fix", 84, [7299.0, -4018.0, -2518.0], [6697.0, -3973.48, -2497.0]),
    ("bhop_cluster_fix", 556, [6335.0, -3602.0, -2564.5], [6747.0, -2309.0, -1623.0]),
    ("bhop_peachrace", 12, [-11152.0, -15008.0, -180.0], [-14920.0, -15008.0, -112.0]),
    ("bhop_boxes_snowy", 121, [671.23, -6295.77, -179.121], [626.0, -6317.0, -186.0]),
    ("bhop_boxes_snowy", 185, [671.23, -6295.77, -179.121], [626.0, -6317.0, -186.0]),
    ("bhop_doms", 237, [-1728.0, 1246.78, 698.725], [-2774.5, 1558.0, 128.0]),
];

#[cfg_attr(ci, ignore = "map library")]
#[test]
fn teleport_targets_resolve_to_the_destination_from_v31() {
    for &(map, entity, v30, v31) in CASES {
        for (version, want) in [(PHYSICS_V30, v30), (PHYSICS_V31, v31)] {
            let Some(game) = load(map, version) else { return };
            let t = game.teleports().into_iter().find(|t| t.entity == entity).unwrap_or_else(|| panic!("{map}: no teleport {entity}"));
            let got = t.destination.unwrap_or_else(|| panic!("{map} {entity}: no destination"));
            for k in 0..3 {
                assert!((got[k] - want[k]).abs() < 0.01, "{map} {entity} v{version}: {got:?}, want {want:?}");
            }
        }
    }
}

/// Every other teleport on the five maps resolves to the same place on v30 and v31.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn other_teleports_on_the_five_maps_are_unchanged() {
    for map in ["bhop_edge_re", "bhop_cluster_fix", "bhop_peachrace", "bhop_boxes_snowy", "bhop_doms"] {
        let (Some(old), Some(new)) = (load(map, PHYSICS_V30), load(map, PHYSICS_V31)) else { return };
        let (old, new) = (old.teleports(), new.teleports());
        assert_eq!(old.len(), new.len());
        let mut changed = vec![];
        for (a, b) in old.iter().zip(&new) {
            if a.destination != b.destination {
                changed.push(a.entity);
            }
        }
        let mut want: Vec<usize> = CASES.iter().filter(|c| c.0 == map).map(|c| c.1).collect();
        want.sort();
        changed.sort();
        assert_eq!(changed, want, "{map}");
    }
}

/// bhop_edge_re's stage 2 fail trigger `*27` (lump 41, on the slab at z 288..304): on v30 it sends the player to its own
/// origin, inside itself, so every tick teleports again; on v31 the player lands at `tele_lvl2`'s destination and the
/// next ticks are free.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn edge_re_stage_2_fail_trigger_no_longer_loops() {
    for (version, want, loops) in [(PHYSICS_V30, [-1408.0, 4096.0, 296.0], true), (PHYSICS_V31, [-560.0, 4096.0, 384.0], false)] {
        let Some(mut game) = load("bhop_edge_re", version) else { return };
        game.state.position = [-1408.0, 4096.0, 300.0];
        game.state.velocity = [0.0; 3];
        game.state.ground = None;
        game.events = 0;
        game.step(Cmd::default()).unwrap();
        assert!(game.events & EVENT_TELEPORTED != 0, "v{version}: touched *27");
        let p = game.state.position;
        assert!((p[0] - want[0]).abs() < 0.01 && (p[1] - want[1]).abs() < 0.01, "v{version}: at {p:?}");
        let mut again = 0;
        for _ in 0..20 {
            game.events = 0;
            game.step(Cmd::default()).unwrap();
            again += (game.events & EVENT_TELEPORTED != 0) as u32;
        }
        assert_eq!(again > 10, loops, "v{version}: {again} more teleports in 20 ticks, at {:?}", game.state.position);
    }
}

/// bhop_floccidrift's booster `*7` (lump 259, on the floor at z 7088): OnEndTouch `!activator,AddOutput,gravity -0.4.5`,
/// then `gravity 1` 1.04 s later. CS:S reads the value with atof: -0.4, an upward pull for 1.04 s. Before v31 the core
/// could not parse it and kept gravity 1.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn floccidrift_booster_reads_gravity_like_atof_from_v31() {
    use bunnyhop_core::game::IN_JUMP;
    for (version, want) in [(PHYSICS_V30, 1.0f32), (PHYSICS_V31, -0.4)] {
        let Some(mut game) = load("bhop_floccidrift", version) else { return };
        game.state.position = [-9823.0, -8784.0, 7090.0];
        game.state.velocity = [0.0; 3];
        game.state.ground = None;
        for _ in 0..20 {
            game.step(Cmd::default()).unwrap();
        }
        assert!(game.state.ground.is_some(), "v{version}: standing on the booster at {:?}", game.state.position);
        let floor = game.state.position[2];
        game.step(Cmd { buttons: IN_JUMP, ..Cmd::default() }).unwrap();
        let (mut scale, mut peak) = (1.0f32, floor);
        for _ in 0..100 {
            game.step(Cmd::default()).unwrap();
            if game.gravity_scale != 1.0 {
                scale = game.gravity_scale;
            }
            peak = peak.max(game.state.position[2]);
        }
        eprintln!("v{version}: gravity {scale}, peak {:.1} above the booster", peak - floor);
        assert_eq!(scale, want, "v{version}");
        if version == PHYSICS_V31 {
            // 1.04 s at -0.4: still climbing when gravity goes back to 1, far above a plain jump's 57 units.
            assert!(peak - floor > 300.0, "v31 peak {}", peak - floor);
        } else {
            assert!(peak - floor < 60.0, "v30 peak {}", peak - floor);
        }
    }
}

/// bhop_eosin: the door `doorbreak` (func_breakable `*334`, lump 518, "break on trigger" only) at x -704..-688 leaves the
/// purple stage. Its only Break comes from trigger_proximity `*335` (lump 519, radius 400, measure target info_target
/// `fortp` at (-196, 7896, 5399.8)): `NearestEntityDistance -> doorbreak,Break,,0.6`. Before v31 the core had no
/// trigger_proximity and the door never broke.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn eosin_proximity_trigger_breaks_the_door_from_v31() {
    const DOOR: usize = 518;
    for (version, breaks) in [(PHYSICS_V30, false), (PHYSICS_V31, true)] {
        let Some(mut game) = load("bhop_eosin", version) else { return };
        assert_eq!(game.entity_solidity(DOOR).map(|s| s.0), Some(true), "v{version}: the door starts solid");
        // The ledge in front of the door (floor z 5312), 413 units from `fortp`.
        game.state.position = [-600.0, 7896.0, 5330.0];
        game.state.velocity = [0.0; 3];
        game.state.ground = None;
        let mut broke_at = None;
        for tick in 0..200 {
            game.step(Cmd::default()).unwrap();
            if broke_at.is_none() && game.entity_solidity(DOOR).map(|s| s.0) == Some(false) {
                broke_at = Some(tick);
            }
        }
        eprintln!("v{version}: at {:?}, door broke at tick {broke_at:?}", game.state.position);
        assert_eq!(broke_at.is_some(), breaks, "v{version}");
        if let Some(t) = broke_at {
            // 0.6 s after the first think (100 tick): 60-62 ticks.
            assert!((59..=63).contains(&t), "v31: broke at tick {t}");
        }
    }
}

/// One airborne tick at `speed` u/s from just above the spawn along each horizontal axis (as physics_v14.rs): a speed
/// survives the tick only under the sv_maxvelocity in effect.
fn speed_after_tick(game: &mut Game, speed: f32) -> f32 {
    let mut best: f32 = 0.0;
    for (axis, sign) in [(0, 1.0), (0, -1.0), (1, 1.0), (1, -1.0)] {
        game.reset();
        for _ in 0..5 {
            game.step(Cmd::default()).unwrap();
        }
        let p = game.state.position;
        game.place_player([p[0], p[1], p[2] + 32.0]);
        let mut v = [0.0; 3];
        v[axis] = sign * speed;
        game.state.velocity = v;
        game.step(Cmd::default()).unwrap();
        best = best.max(game.state.velocity[axis].abs());
    }
    best
}

/// bhop_grid_tf2 and bhop_oldhoppers2: 10000 per axis from v31 only; every earlier version keeps 3500, including when
/// the settings are switched back on the same loaded map (replay playback).
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn new_maps_run_at_ten_thousand_from_v31() {
    let mut tested = 0;
    for map in ["bhop_grid_tf2", "bhop_oldhoppers2"] {
        let Some(mut game) = load(map, PHYSICS_V31) else { continue };
        assert_eq!(map_max_velocity_for(&game.entities), Some((map, 10000.0)), "{map}: table entry");
        for version in (1..=PHYSICS_LATEST).rev() {
            game.set_settings(Settings { physics_version: version, ..Settings::css_bhop() });
            let want = if version >= PHYSICS_V31 { 10000.0 } else { 3500.0 };
            assert_eq!(game.max_velocity(), want, "{map} v{version}");
        }
        for (version, keeps_6000) in [(PHYSICS_V30, false), (PHYSICS_V31, true)] {
            game.set_settings(Settings { physics_version: version, ..Settings::css_bhop() });
            assert_eq!(speed_after_tick(&mut game, 3400.0), 3400.0, "{map} v{version}: 3400");
            assert_eq!(speed_after_tick(&mut game, 6000.0), if keeps_6000 { 6000.0 } else { 0.0 }, "{map} v{version}: 6000");
        }
        assert_eq!(speed_after_tick(&mut game, 9900.0), 9900.0, "{map} v31: 9900");
        tested += 1;
    }
    eprintln!("{tested} maps tested");
}

/// The first entity whose keyvalue `key` is `value`, as its index (entities and ents share indices).
fn entity_with(game: &Game, key: &str, value: &str) -> usize {
    game.entities.iter().position(|e| e.get(key) == Some(value)).unwrap_or_else(|| panic!("no entity with {key} {value}"))
}

/// Stand in the middle of entity `i`'s brush for `ticks` commands.
fn visit(game: &mut Game, i: usize, ticks: u32) {
    let (lo, hi) = game.entity_bounds(i).expect("brush bounds");
    let c = [(lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, lo[2] + 2.0];
    game.practice_noclip_exit(c, [0.0; 3], 0.0, 0.0);
    for _ in 0..ticks {
        game.step(Cmd::default()).unwrap();
    }
}

/// bhop_enlightened's anti-glitch gate: each of the 11 checkpoint triggers (filter anti_glitch_filter_d_N) renames the
/// player ngN and stores an OnUser1 `anti_glitch_filter_d_N:testactivator` output on them. checking_trigger (*3, in front
/// of the gate) renames them ng0, zeroes `counter` and fires OnUser1: every stored test passes d_N (name isn't ngN) and
/// anti_glitch_filter_N (ng*), whose TestActivator on anti_glitch_filter_0 (negated ng0*) fails and adds 1. With all 11
/// the counter hits its max and renames the player ng0_pass, the only name the gate trigger_teleport *197 sends on to
/// s7. Before v31 the core drops the player's outputs and TestActivator there (as on every map outside PLAYER_IO): the
/// counter never moves and the gate stays shut.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn enlightened_anti_glitch_gate_opens_after_the_checkpoints_from_v31() {
    for (version, opens) in [(PHYSICS_V30, false), (PHYSICS_V31, true)] {
        let Some(mut game) = load("bhop_enlightened", version) else { return };
        assert_eq!(map_player_io_for(&game.entities), Some("bhop_enlightened"));
        let checking = entity_with(&game, "targetname", "checking_trigger");
        let gate = entity_with(&game, "filtername", "anti_glitch_filter_0_passed");
        let s7 = entity_with(&game, "targetname", "s7");
        let s7_at = game.entities[s7].origin();
        for n in 1..=11 {
            let t = entity_with(&game, "filtername", &format!("anti_glitch_filter_d_{n}"));
            visit(&mut game, t, 20);
            assert_eq!(game.player_name, format!("ng{n}"), "v{version}: checkpoint {n} names the player");
        }
        visit(&mut game, checking, 20);
        eprintln!("v{version}: name after the checkpoints and checking_trigger {:?}", game.player_name);
        assert_eq!(game.player_name == "ng0_pass", opens, "v{version}: name {:?}", game.player_name);
        game.events = 0;
        visit(&mut game, gate, 3);
        let p = game.state.position;
        let at_s7 = (p[0] - s7_at[0]).abs() < 32.0 && (p[1] - s7_at[1]).abs() < 32.0;
        assert_eq!(at_s7, opens, "v{version}: after the gate at {p:?}, s7 at {s7_at:?}");
    }
}

/// The point of the prefab: on v31 a player who skipped a checkpoint isn't renamed ng0_pass at checking_trigger.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn enlightened_skipped_checkpoint_keeps_the_gate_shut_on_v31() {
    let Some(mut game) = load("bhop_enlightened", PHYSICS_V31) else { return };
    for n in (1..=11).filter(|&n| n != 6) {
        let t = entity_with(&game, "filtername", &format!("anti_glitch_filter_d_{n}"));
        visit(&mut game, t, 20);
    }
    let checking = entity_with(&game, "targetname", "checking_trigger");
    visit(&mut game, checking, 20);
    assert_eq!(game.player_name, "ng0");
}

/// The gate at speed, as the offstyles.net recordings take it: after the 11 checkpoints, the state 5 commands before the gate
/// (recording 1, frame 40470: 1250 u/s through the 48 u deep checking_trigger) reaches s7 on v31. The name chain only lands in
/// time on EventQueueFix's clock (`EVENT_CLOCK_V30`): with the player clock lead `ng0` came 6 commands after the touch, when
/// the player was already stopped at the wall behind the gate.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn enlightened_gate_at_speed_reaches_s7_on_v31() {
    let Some(mut game) = load("bhop_enlightened", PHYSICS_V31) else { return };
    assert_eq!(map_event_clock_v30_for(&game.entities), Some("bhop_enlightened"));
    let s7 = entity_with(&game, "targetname", "s7");
    let s7_at = game.entities[s7].origin();
    for n in 1..=11 {
        let t = entity_with(&game, "filtername", &format!("anti_glitch_filter_d_{n}"));
        visit(&mut game, t, 20);
    }
    game.practice_noclip_exit([10_811.58, -8_985.83, -8_147.01], [1_137.94, 612.96, 226.89], 0.0, 0.0);
    let mut reached = None;
    for tick in 0..8 {
        game.step(Cmd::default()).unwrap();
        let p = game.state.position;
        if (p[0] - s7_at[0]).abs() < 64.0 && (p[1] - s7_at[1]).abs() < 64.0 {
            reached = Some(tick);
            break;
        }
    }
    assert!(reached.is_some_and(|t| t <= 6), "reached s7 at {reached:?}; now {:?} named {:?}", game.state.position, game.player_name);
}
