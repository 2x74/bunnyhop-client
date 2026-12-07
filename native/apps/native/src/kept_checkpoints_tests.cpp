// Kept checkpoints in play (kept_checkpoints.hpp), as the website's practice-attempt.test.ts "kept checkpoints": a
// new visit brings them back after the live ones with one line, Segmented never keeps them, Clear all forgets them,
// and they survive the client closing (the file).
#include "kept_checkpoints.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <iostream>

namespace {
using native::KeptCheckpoints;
using native::Practice;

Practice::Checkpoint live(uint32_t handle, double x, const std::string &selected = "autohop", uint32_t track = 0) {
    Practice::Checkpoint cp{handle, selected, track ? "autohop" : selected, track};
    cp.position = {x, 2, 3};
    cp.velocity = {290, 0, 0};
    cp.yaw = 45;
    cp.pitch = -10;
    return cp;
}

KeptCheckpoints keeper() {
    static double now = 0;
    return KeptCheckpoints([] { return ++now; });
}

void comes_back_on_the_next_visit() {
    auto kept = keeper();
    Practice practice;
    for (uint32_t i = 1; i <= 3; ++i)
        practice.retain(live(i, i));
    practice.step(-1);
    kept.persist(practice, "bhop_a");
    // Another map, a room, the next launch: the snapshots are gone, the light copies stay.
    practice.clear(nullptr);
    kept.new_visit();
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 3);
    assert(practice.checkpoints.size() == 3 && practice.number() == 2);
    const auto &cp = practice.checkpoints[1];
    assert(cp.kept() && cp.position[0] == 2 && cp.velocity[0] == 290 && cp.yaw == 45 && cp.pitch == -10);
    assert(cp.selected == "autohop" && cp.style == "autohop" && cp.track == 0);
    assert(kept.take_line() == KeptCheckpoints::back_line);
    assert(!kept.take_line());
    // Once per visit: a restart doesn't add them again.
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 0 && practice.checkpoints.size() == 3);
    // Another map's lists are its own.
    Practice elsewhere;
    kept.new_visit();
    assert(kept.restore(elsewhere, nullptr, "bhop_b", "autohop", 0) == 0 && elsewhere.checkpoints.empty());
}

void after_the_live_ones_and_saved_again() {
    auto kept = keeper();
    Practice practice;
    practice.retain(live(1, 10));
    kept.persist(practice, "bhop_a");
    practice.clear(nullptr);
    kept.new_visit();
    // A checkpoint saved this visit before the kept ones came back (web save restores first; here the order shows
    // add_kept puts them last and makes their current one current).
    practice.retain(live(7, 70));
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 1);
    assert(practice.checkpoints.size() == 2 && !practice.checkpoints[0].kept() && practice.checkpoints[1].kept());
    assert(practice.number() == 2);
    kept.persist(practice, "bhop_a");
    practice.clear(nullptr);
    kept.new_visit();
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 2);
    assert(practice.checkpoints[0].position[0] == 70 && practice.checkpoints[1].position[0] == 10);
}

void per_style_and_track_never_segmented() {
    auto kept = keeper();
    Practice practice;
    practice.retain(live(1, 1));
    practice.retain(live(2, 2, "autohop", 1));
    practice.retain(live(3, 3, "sideways"));
    practice.retain(live(4, 4, "segmented"));
    kept.persist(practice, "bhop_a");
    practice.clear(nullptr);
    kept.new_visit();
    assert(kept.restore(practice, nullptr, "bhop_a", "segmented", 0) == 0);
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 1);
    // A style or track not seen yet this visit (a restart into it) brings its own list.
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 1) == 1);
    assert(kept.restore(practice, nullptr, "bhop_a", "sideways", 0) == 1);
    assert(practice.checkpoints.size() == 3 && practice.checkpoints[1].track == 1);
    assert(practice.checkpoints[2].selected == "sideways");
}

void deleting_and_clear_all() {
    auto kept = keeper();
    Practice practice;
    practice.retain(live(1, 1));
    practice.retain(live(2, 2));
    kept.persist(practice, "bhop_a");
    practice.remove(nullptr);
    kept.persist(practice, "bhop_a");
    practice.clear(nullptr);
    kept.new_visit();
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 1 && practice.checkpoints[0].position[0] == 1);
    // Clear all: the kept copies go, so nothing comes back.
    kept.clear("bhop_a", "autohop", 0);
    practice.clear_checkpoints(nullptr);
    kept.persist(practice, "bhop_a");
    practice.clear(nullptr);
    kept.new_visit();
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 0);
}

void race_start_is_quiet() {
    auto kept = keeper();
    Practice practice;
    practice.retain(live(1, 1));
    kept.persist(practice, "bhop_a");
    practice.clear(nullptr);
    kept.new_visit(false);
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 1);
    assert(!kept.take_line());
}

void caps_at_max_checkpoints() {
    Practice practice;
    for (uint32_t i = 1; i <= native::max_checkpoints; ++i)
        practice.retain(live(i, i));
    std::vector<Practice::Checkpoint> list(5, live(0, -1));
    assert(practice.add_kept(list, 2) == 5);
    assert(practice.checkpoints.size() == native::max_checkpoints);
    assert(practice.checkpoints.front().handle == 6 && practice.number() == native::max_checkpoints - 2);
}

void survives_closing_the_client() {
    const auto folder = std::filesystem::temp_directory_path() / "bunnyhop-kept-checkpoints-test";
    std::filesystem::remove_all(folder);
    std::filesystem::create_directories(folder);
    const auto path = folder / "checkpoints.json";
    {
        native::JsonFileWriter writer;
        auto kept = keeper();
        kept.open(path);
        Practice practice;
        practice.retain(live(1, 123.4567));
        kept.persist(practice, "bhop_a");
        kept.flush(writer);
    }
    auto kept = keeper();
    kept.open(path);
    Practice practice;
    assert(kept.restore(practice, nullptr, "bhop_a", "autohop", 0) == 1);
    assert(practice.checkpoints[0].position[0] == 123.457);
    // A file that isn't one keeps nothing and never throws.
    {
        std::ofstream broken(path);
        broken << "{not json";
    }
    auto fresh = keeper();
    fresh.open(path);
    Practice none;
    assert(fresh.restore(none, nullptr, "bhop_a", "autohop", 0) == 0);
    std::filesystem::remove_all(folder);
}

}  // namespace

int main() {
    comes_back_on_the_next_visit();
    after_the_live_ones_and_saved_again();
    per_style_and_track_never_segmented();
    deleting_and_clear_all();
    race_start_is_quiet();
    caps_at_max_checkpoints();
    survives_closing_the_client();
    std::cout << "kept checkpoints: ok\n";
    return 0;
}
