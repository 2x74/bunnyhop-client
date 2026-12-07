#include "run_guard.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cstdio>

namespace {

constexpr native::GuardPrefs five_minutes{false, 5};

native::KeyGuardContext long_run(const native::Practice &practice, double seconds = 1930) {
    native::KeyGuardContext context;
    context.run = {seconds, practice.active};
    context.prefs = five_minutes;
    context.practice = &practice;
    context.timed = true;
    return context;
}

bool needs(std::string_view action, const native::KeyGuardContext &context) {
    const auto *key = native::guarded_key(action);
    assert(key);
    return native::key_hold_needed(*key, context);
}

// The website's run-guard vectors (apps/api/test/run-guard.test.ts) for the keys the host holds.
void test_rule() {
    using native::GuardEffect;
    assert(!native::guard_needed(GuardEffect::ends, false, {299.99, false}, five_minutes));
    assert(native::guard_needed(GuardEffect::ends, false, {300, false}, five_minutes));
    assert(native::guard_needed(GuardEffect::ends, false, {400, true}, five_minutes));
    assert(!native::guard_needed(GuardEffect::taints, false, {400, true}, five_minutes));
    assert(!native::guard_needed(GuardEffect::ends, false, {3600, false}, {false, 0}));
    assert(native::guard_needed(GuardEffect::ends, false, {1, false}, {true, 0}));
    assert(!native::guard_needed(GuardEffect::ends, false, {0, false}, {true, 5}));
    // Restart keys keep their old rule: Hold to restart holds before the run starts too.
    assert(native::guard_needed(GuardEffect::ends, true, {0, false}, {true, 0}));
}

void test_keys() {
    native::Practice practice;
    auto context = long_run(practice);
    assert(needs("restart", context) && needs("restartBonus", context) && needs("restartMain", context));
    assert(needs("cycleStyle", context));
    assert(needs("practice", context));
    // A stray noclip or teleport key is refused anyway during a timed run (Practice::key_allowed): no hold, a hint.
    assert(!needs("noclip", context));
    assert(!needs("cpTeleport", context));
    assert(!native::guarded_key("cpSave") && !native::guarded_key("mainMenu"));

    // With the !cp menu open they act, so on a long run they hold; a teleport needs a checkpoint to go to.
    practice.menu_open = true;
    assert(needs("noclip", context));
    assert(!needs("cpTeleport", context));
    practice.checkpoints.push_back({1, "autohop", "autohop", 0});
    assert(needs("cpTeleport", context) && needs("cpPrev", context) && needs("cpNext", context));

    // Infinite's noclip is the style, and a clean Segmented run's loads keep it real.
    context.flight_allowed = true;
    assert(!needs("noclip", context));
    context.flight_allowed = false;
    practice.menu_open = false;
    practice.segment_status(1);
    assert(!needs("cpTeleport", context));
    practice.segment_status(-1);

    // Turning practice off never asks; nor does anything on a short run, or a taint on a practice attempt.
    practice.mode = true;
    assert(!needs("practice", context));
    practice.mode = false;
    assert(!needs("cycleStyle", long_run(practice, 120)));
    practice.active = true;
    context = long_run(practice);
    assert(!needs("practice", context) && needs("cycleStyle", context));

    // A gauntlet refuses the style key (and practice is unavailable): nothing to hold.
    practice.active = false;
    context = long_run(practice);
    context.acts = false;
    assert(!needs("cycleStyle", context) && !needs("practice", context) && needs("restart", context));
}

void test_tap_hint_and_clock() {
    native::RestartGuard guard;
    assert(!guard.press("cycleStyle", 0, true, true, false));
    assert(!guard.frame(200, false, false));
    const auto tap = guard.take_tap();
    assert(tap == "cycleStyle" && !guard.take_tap());
    assert(native::hold_hint(*native::guarded_key(*tap), {"F3"}) == "Hold F3 to switch style");
    assert(native::hold_hint(*native::guarded_key("noclip"), {"MWheelDown", "KeyZ"}) == "Hold Z to noclip");
    assert(native::hold_hint(*native::guarded_key("practice"), {}) == "Hold the key to turn on practice");
    // A completed hold is not a tap.
    guard.press("restart", 0, true, true, false);
    assert(guard.frame(500, true, false) == "restart" && !guard.take_tap());

    assert(native::guard_clock(1930) == "32:10.000");
    assert(native::guard_clock(4503.25) == "75:03.250");
    assert(native::spectate_again_line(301) == "Your run is 05:01.000 in. Do that again to spectate");
}

void test_ask_again() {
    native::AskAgain again;
    assert(!again.confirm("spec", 1, 0));
    assert(again.confirm("spec", 1, 9'999));
    assert(!again.confirm("spec", 1, 20'000));
    assert(!again.confirm("spec", 2, 20'001));
}

void test_run_clock_script() {
    native::Practice practice;
    practice.mode = true;
    BhRunState timing{};
    timing.status = 1;
    timing.start_tick = 42;
    timing.seconds = 61.5;
    const auto script = native::run_clock_script(timing, practice, true);
    assert(script.find("seconds:61.500,run:42,practicing:false,practiceOn:true") != std::string::npos);
    assert(script.find("flying:true,checkpoints:0") != std::string::npos);
    timing.status = 2;
    assert(native::run_clock_script(timing, practice, false).find("seconds:0.000") != std::string::npos);
}

}  // namespace

int main() {
    test_rule();
    test_keys();
    test_tap_hint_and_clock();
    test_ask_again();
    test_run_clock_script();
    std::puts("Native long run guard passed");
}
