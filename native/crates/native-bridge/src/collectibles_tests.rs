//! The items count on the five maps that have one (website test/collectibles.test.ts, whose places these are).
use super::*;

struct Course {
    map: &'static str,
    kind: u32,
    /// The player's feet in each item.
    items: &'static [[f32; 3]],
    /// The entrance that takes everything away.
    entrance: [f32; 3],
    /// Somewhere that touches nothing.
    nowhere: [f32; 3],
}

const COURSES: [Course; 5] = [
    Course {
        map: "bhop_enlightened",
        kind: 1,
        items: &[
            [7936.0, -12672.0, -7934.0],
            [9280.0, -12672.0, -6910.0],
            [11872.0, -10592.0, -6846.0],
            [8352.0, -9984.0, -7934.0],
            [9824.0, -9760.0, -6814.0],
            [8608.0, -9248.0, -6814.0],
            [8768.0, -9984.0, -7582.0],
            [11520.0, -9440.0, -8190.0],
            [12416.0, -8512.0, -6654.0],
            [8096.0, -10528.0, -9694.0],
            [10432.0, -9024.0, -7806.0],
        ],
        entrance: [11136.0, -11392.0, -8446.0],
        nowhere: [9000.0, -11500.0, -7000.0],
    },
    Course {
        map: "bhop_lego3",
        kind: 2,
        items: &[[-4928.0, 6000.0, 180.0], [-4816.0, 7280.0, 244.0], [-3920.0, 5872.0, 212.0]],
        entrance: [304.0, 5456.0, 150.0],
        nowhere: [-4400.0, 6500.0, 500.0],
    },
    Course {
        map: "bhop_wonderland",
        kind: 3,
        items: &[[-1488.0, 13943.0, -6672.0], [-2995.0, 14083.0, -6506.0], [-2720.0, 12335.0, -6637.0]],
        entrance: [-2563.0, 13464.0, -6133.0],
        nowhere: [-2300.0, 13300.0, -6350.0],
    },
    Course {
        map: "bhop_synthetic_fix",
        kind: 4,
        items: &[[-11731.0, -8577.0, 11200.0], [-11479.0, -7838.0, 11200.0], [-11731.0, -7099.0, 11200.0]],
        entrance: [-11023.0, -9985.0, 11970.0],
        nowhere: [-11600.0, -8200.0, 11500.0],
    },
    Course {
        map: "bhop_cooksassistant",
        kind: 5,
        items: &[[6080.0, 6336.0, 20.0], [7540.0, 4740.0, 140.0], [1460.0, 6400.0, 180.0], [1920.0, 6770.0, 575.0]],
        entrance: [5504.0, 896.0, 140.0],
        nowhere: [4000.0, 4000.0, 500.0],
    },
];

const VISIT_TICKS: usize = 12;

/// Practice noclip puts the same player somewhere else and moves nothing else.
unsafe fn place(c: *mut BhContext, at: [f32; 3]) {
    let mut there = practice::BhNoclipState { position: at.map(f64::from), ..Default::default() };
    let mut state = BhSnapshot::from(unsafe { &(*c).map.as_ref().unwrap().game });
    assert_eq!(unsafe { practice::bh_practice_noclip_tick(c, &mut there, &mut state) }, 1);
}

/// Puts the same player at `at` for a few ticks of play, then away.
unsafe fn visit(c: *mut BhContext, at: [f32; 3], nowhere: [f32; 3]) {
    let mut state = BhState::default();
    unsafe {
        place(c, at);
        for _ in 0..VISIT_TICKS {
            assert_eq!(bh_step(c, &BhCmd::default(), &mut state), 1);
        }
        for _ in 0..VISIT_TICKS {
            place(c, nowhere);
        }
    }
}

unsafe fn have(c: *mut BhContext) -> u32 {
    let mut items = collectibles::BhItems::default();
    unsafe { collectibles::bh_items(c, &mut items) };
    items.have
}

#[test]
#[ignore = "requires the five BSPs with items (BH_ITEM_MAPS)"]
fn the_count_follows_the_map() {
    let root = PathBuf::from(std::env::var_os("BH_ITEM_MAPS").expect("set BH_ITEM_MAPS to a directory with the BSPs"));
    for course in COURSES {
        let path = root.join(format!("{}.bsp", course.map));
        let path = CString::new(path.to_str().unwrap()).unwrap();
        let of = course.items.len() as u32;
        unsafe {
            let c = bh_create();
            assert_eq!(bh_load_map(c, path.as_ptr(), ptr::null()), 1, "{}", course.map);
            visit(c, course.entrance, course.nowhere);
            let mut shown = collectibles::BhItems::default();
            assert_eq!(collectibles::bh_items(c, &mut shown), 1, "{}", course.map);
            assert_eq!((shown.kind, shown.have, shown.of), (course.kind, 0, of), "{}", course.map);
            let mut halfway = 0;
            for (i, item) in course.items.iter().enumerate() {
                visit(c, *item, course.nowhere);
                assert_eq!(have(c), i as u32 + 1, "{} item {i}", course.map);
                visit(c, *item, course.nowhere);
                assert_eq!(have(c), i as u32 + 1, "{} item {i} again", course.map);
                if i == 1 {
                    halfway = bh_practice_save(c, 0.0, 0.0);
                    assert_ne!(halfway, 0);
                }
            }
            collectibles::bh_items(c, &mut shown);
            assert_eq!(shown.picks, of, "{}", course.map);
            let mut view = BhCmd::default();
            let mut state = BhSnapshot::from(&(*c).map.as_ref().unwrap().game);
            assert_eq!(bh_practice_restore(c, halfway, &mut view, &mut state), 1);
            assert_eq!(have(c), 2, "{}: a loaded checkpoint", course.map);
            collectibles::bh_items(c, &mut shown);
            assert_eq!(shown.picks, of, "{}: a load picks nothing up", course.map);
            visit(c, course.entrance, course.nowhere);
            assert_eq!(have(c), 0, "{}: the entrance", course.map);
            visit(c, course.items[0], course.nowhere);
            assert_eq!(have(c), 1);
            assert_eq!(bh_reset(c), 1);
            assert_eq!(have(c), 0, "{}: a restart", course.map);
            bh_destroy(c);
        }
    }
}

/// A finished run went through the map's door, so its replay has to show a full count before it ends.
#[test]
#[ignore = "requires the BSPs with items and finished runs on them (BH_ITEM_MAPS, BH_ITEM_REPLAYS)"]
fn a_finished_run_shows_a_full_count() {
    let maps = PathBuf::from(std::env::var_os("BH_ITEM_MAPS").expect("set BH_ITEM_MAPS to a directory with the BSPs"));
    let replays = PathBuf::from(std::env::var_os("BH_ITEM_REPLAYS").expect("set BH_ITEM_REPLAYS to items-<map>.bhr"));
    let mut played = 0;
    for course in COURSES {
        let replay = replays.join(format!("items-{}.bhr", course.map));
        if !replay.is_file() {
            continue;
        }
        let map = CString::new(maps.join(format!("{}.bsp", course.map)).to_str().unwrap()).unwrap();
        let replay = CString::new(replay.to_str().unwrap()).unwrap();
        unsafe {
            let c = bh_create();
            assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1, "{}", course.map);
            assert_eq!(bh_replay_load(c, replay.as_ptr()), 1, "{}", course.map);
            let ticks = (*c).map.as_ref().unwrap().playback.as_ref().unwrap().data.commands.len();
            let (mut fullest, mut last) = (0, collectibles::BhItems::default());
            let mut state = BhSnapshot::default();
            for _ in 0..ticks {
                assert_eq!(bh_replay_step(c, &mut state), 1, "{}", course.map);
                let mut now = collectibles::BhItems::default();
                collectibles::bh_items(c, &mut now);
                if (now.have, now.of) != (last.have, last.of) {
                    println!("{} tick {} of {ticks}: {}/{}", course.map, state.player.tick, now.have, now.of);
                }
                fullest = fullest.max(now.have);
                last = now;
            }
            assert_eq!(fullest, course.items.len() as u32, "{}", course.map);
            bh_destroy(c);
        }
        played += 1;
    }
    assert!(played > 0);
}
