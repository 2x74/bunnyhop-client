#pragma once
#include "hud_text.hpp"
#include "bunnyhop_native.h"
#include "infinite_flight.hpp"
#include "practice_timescale.hpp"
#include <algorithm>
#include <array>
#include <string>
#include <vector>

namespace native {
// The bridge keeps at most this many checkpoints (practice.rs MAX_CHECKPOINTS, as on the web). Saving past it, or
// past its byte budget, drops the oldest.
constexpr size_t max_checkpoints = 1000;

// The bridge owns snapshots, replay paths and timer rules for practice and Segmented.
// What turning third person on says: how to get back, and that the run won't count when this is what made it so (web
// practice-mode/rules.ts thirdPersonLine). `key` is empty without a bind.
inline std::string third_person_line(const std::string &key, bool counts) {
    const std::string back = key.empty() ? "Type thirdperson in the console" : "Press " + key;
    return std::string("Third person. ") + (counts ? "This run won't count. " : "") + back + " to go back.";
}

struct Practice {
    struct Checkpoint {
        // The bridge's snapshot; 0 for one kept from an earlier visit (kept_checkpoints.hpp), which has none.
        uint32_t handle;
        std::string selected, style;
        uint32_t track;
        // Where the player was, the speed and the view: what a kept checkpoint keeps.
        std::array<double, 3> position{}, velocity{};
        double yaw = 0, pitch = 0;

        bool kept() const { return handle == 0; }
    };

    bool mode = false, active = false, noclip = false, menu_open = false;
    bool segmented = false;
    int segment_loads = -1;
    HudLabel<80> segment_label;
    std::string tool;
    BhNoclipState flight{};
    // Infinite's noclip flies in the core and isn't practice; it lives here because the same key and menu drive it.
    InfiniteFlight infinite_flight;
    std::vector<Checkpoint> checkpoints;
    size_t current = 0;
    int64_t hinted_run = -1;
    // !timescale, and whether this attempt ran a tick at another scale (then it is practice: never submitted).
    PracticeTimescale timescale;
    bool slowed = false;
    // What else this attempt did that no run may submit, Segmented included (web attempt.ts submitSegmentedProblem):
    // a practice spawn, third person, a gun ranked runs can't hold. A checkpoint saved after one is tainted.
    bool spawn_used = false, camera_used = false, gun_used = false;

    // This attempt can be submitted: not practice, and every tick ran at 1x.
    bool counts() const { return !active && !slowed; }

    // Whether a bound practice key acts now (web practice-mode/rules.ts practiceKeyGate). During a real timed run a
    // teleport or noclip would make it practice, so the key only acts with the !cp menu open, and otherwise hints how.
    // Exceptions: saving never touches the run, Infinite's noclip is part of the style (`flight_allowed`: the core can
    // fly), and a clean Segmented run's checkpoint loads keep it real. Typed commands don't come through here.
    bool key_allowed(const std::string &action, bool timed, bool flight_allowed = false) const {
        if (action == "save" || !timed || active || menu_open) return true;
        if (action == "noclip") return flight_allowed;
        return segmented && (action == "tele" || action == "prev" || action == "next");
    }

    void segment_status(int loads) {
        const bool clean = !active && loads >= 0;
        if (segmented == clean && segment_loads == loads) return;
        segmented = clean;
        segment_loads = loads;
        segment_label.assign(clean ? "Segmented" : "");
        if (clean && loads > 0) segment_label.format("Segmented · %d load%s", loads, loads == 1 ? "" : "s");
    }

    void restart() {
        active = mode;
        segmented = false;
        segment_loads = -1;
        segment_label.assign("");
        noclip = false;
        infinite_flight.restart();
        tool.clear();
        hinted_run = -1;
        slowed = false;
        spawn_used = camera_used = gun_used = false;
    }

    // Drops the checkpoints and practice state. The attempt itself goes on (a room join, a gauntlet, a replay), so
    // what it flew stays with it until it restarts, as the website's PracticeAttempt only resets with the attempt.
    void clear(BhContext *core) {
        free_snapshots(core);
        const auto flight = infinite_flight;
        *this = Practice{};
        infinite_flight = flight;
    }

    // Watching a replay on this map (client.cpp open_replay): the practice state goes as in clear(), but the
    // checkpoints stay, here and in the bridge (the map's BhContext keeps their snapshots and the viewer never touches
    // them), as the website keeps them while its viewer runs on its own core. Leaving the map still drops them.
    void clear_keeping_checkpoints() {
        auto kept = std::move(checkpoints);
        const auto at = current;
        const auto flight = infinite_flight;
        *this = Practice{};
        infinite_flight = flight;
        checkpoints = std::move(kept);
        current = checkpoints.empty() ? 0 : std::min(at, checkpoints.size() - 1);
    }

    // A new checkpoint goes last and becomes current. Past max_checkpoints the oldest go (kept ones count too).
    void retain(Checkpoint cp, BhContext *core = nullptr) {
        checkpoints.push_back(std::move(cp));
        drop_oldest_past_max(core);
        current = checkpoints.size() - 1;
    }

    // Checkpoints kept from an earlier visit go after the others (web Checkpoints.addKept); the kept list's current
    // one becomes current. Returns how many came back.
    size_t add_kept(std::vector<Checkpoint> kept, size_t kept_current, BhContext *core = nullptr) {
        if (kept.empty()) return 0;
        const auto first = checkpoints.size();
        const auto added = kept.size();
        for (auto &cp : kept)
            checkpoints.push_back(std::move(cp));
        const auto dropped = drop_oldest_past_max(core);
        current = std::min(first - dropped + kept_current, checkpoints.size() - 1);
        return added;
    }

    // Deletes the current checkpoint (web Checkpoints.remove, 0.0.44): the one after it becomes current, or the one
    // before when it was the last. False when there is none. Practice mode, noclip and the run carry on.
    bool remove(BhContext *core) {
        if (checkpoints.empty()) return false;
        if (core && !checkpoints[current].kept()) bh_practice_free(core, checkpoints[current].handle);
        checkpoints.erase(checkpoints.begin() + std::ptrdiff_t(current));
        current = checkpoints.empty() ? 0 : std::min(current, checkpoints.size() - 1);
        return true;
    }

    // Deletes every checkpoint (web !clearcps). Returns how many there were; practice mode and the run carry on.
    size_t clear_checkpoints(BhContext *core) {
        const auto n = checkpoints.size();
        free_snapshots(core);
        checkpoints.clear();
        current = 0;
        return n;
    }

    void step(int delta) {
        if (!checkpoints.empty()) current = size_t(std::clamp(int(current) + delta, 0, int(checkpoints.size()) - 1));
    }

    size_t number() const { return checkpoints.empty() ? 0 : current + 1; }

private:
    void free_snapshots(BhContext *core) {
        if (!core) return;
        for (const auto &cp : checkpoints)
            if (!cp.kept()) bh_practice_free(core, cp.handle);
    }

    size_t drop_oldest_past_max(BhContext *core) {
        size_t dropped = 0;
        while (checkpoints.size() > max_checkpoints) {
            if (core && !checkpoints.front().kept()) bh_practice_free(core, checkpoints.front().handle);
            checkpoints.erase(checkpoints.begin());
            ++dropped;
        }
        return dropped;
    }
};

// Rooms allow practice: the others see a practice tag, and a practice attempt is never submitted.
inline std::string practice_unavailable(bool core, bool playback, bool tutorial, bool gauntlet) {
    if (!core) return "Load a map to use practice.";
    if (playback) return "Practice isn't available in the replay viewer.";
    if (tutorial) return "Practice isn't available in the tutorial.";
    if (gauntlet) return "No practice during a gauntlet.";
    return {};
}

// Run reset/stop must always pass so pending service replies can be invalidated.
inline bool practice_allows_event(bool active, const std::string &type) {
    return !active || (type != "beat" && type != "finish");
}

template <class Hud>
void draw_checkpoint_menu(Hud &hud, float /*width*/, float height, const Practice &practice, bool keep_velocity) {
    const float x = 26;
    const float y = height * .30f;
    constexpr std::array<float, 4> cream = {.94f, .91f, .86f, 1};
    constexpr std::array<float, 4> dim = {.63f, .65f, .70f, 1};
    constexpr std::array<float, 4> amber = {1, .71f, .24f, 1};
    hud.overlay_rect(x - 10, y - 8, 320, 264, {.03f, .03f, .05f, .8f});
    hud.overlay_text(x, y, practice.segmented ? "Segmented checkpoints" : "Checkpoints", 19, cream);
    HudLabel<96> label;
    label.format(
            "1. Save checkpoint (%zu/%zu)", std::min(max_checkpoints, practice.checkpoints.size() + 1), max_checkpoints
    );
    hud.overlay_text(x, y + 34, label.view(), 14, cream);
    label.format("2. Teleport to checkpoint (%zu)", std::max(size_t(1), practice.number()));
    hud.overlay_text(x, y + 56, label.view(), 14, practice.checkpoints.empty() ? dim : cream);
    hud.overlay_text(x, y + 78, "3. Previous", 14, practice.number() <= 1 ? dim : cream);
    hud.overlay_text(x, y + 100, "4. Next", 14, practice.number() >= practice.checkpoints.size() ? dim : cream);
    label.format("5. Noclip: %s", practice.noclip || practice.infinite_flight.on() ? "on" : "off");
    hud.overlay_text(x, y + 122, label.view(), 14, cream);
    label.format("6. Keep speed: %s", practice.segmented ? "always" : keep_velocity ? "on" : "off");
    hud.overlay_text(x, y + 144, label.view(), 14, cream);
    // (0.0.44: after the six, so 1-6 stay where muscle memory has them.)
    hud.overlay_text(x, y + 166, "7. Delete checkpoint", 14, practice.checkpoints.empty() ? dim : cream);
    hud.overlay_text(x, y + 188, "8. Clear all", 14, practice.checkpoints.empty() ? dim : cream);
    hud.overlay_text(x, y + 210, "0. Close", 14, cream);
    hud.overlay_text(
            x,
            y + 240,
            practice.segmented ? "Teleport rewinds timer / replay. Noclip is practice."
                               : "Teleport / noclip makes a run practice.",
            11,
            practice.segmented ? cream : amber
    );
}
}  // namespace native
