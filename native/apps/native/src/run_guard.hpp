#pragma once
#include "practice.hpp"
#include "start_point.hpp"
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

// Long run guard (web run-guard.ts, 0.0.46): past "Protect runs longer than" (Settings → Keys, cl_holdrestart_after,
// 5 minutes by default, 0 = off) a key that would end or taint a timed run needs the same half-second hold as R, with
// the ring around the crosshair; a tap says which key to hold. Spectating a player asks for the same pick again. The
// menu's typed commands and pause-menu rows ask in the menu (ui/run-guard-native.ts). Nothing here reaches the
// simulation or the replay: it only delays when an existing action runs.
namespace native {

// "ends": the run is over (guarded on any running clock). "taints": the attempt carries on as practice (only a real
// timed run is guarded: a practice attempt has nothing left to lose).
enum class GuardEffect { ends, taints };

struct GuardKey {
    std::string_view action;
    GuardEffect effect;
    // The restart keys keep their rule exactly: "Hold to restart" makes them hold even before a run starts.
    bool restart_key;
    std::string_view verb;
};

// The host's guarded keys (web GUARD_TABLE rows with ask "hold"), by bind id. R, B and M were hold-guarded before.
inline constexpr std::array<GuardKey, 9> guarded_keys{{
        {"restart", GuardEffect::ends, true, "restart"},
        {"restartBonus", GuardEffect::ends, true, "switch track"},
        {"restartMain", GuardEffect::ends, true, "go to the main track"},
        {"cycleStyle", GuardEffect::ends, false, "switch style"},
        {"practice", GuardEffect::taints, false, "turn on practice"},
        {"noclip", GuardEffect::taints, false, "noclip"},
        {"cpTeleport", GuardEffect::taints, false, "teleport"},
        {"cpPrev", GuardEffect::taints, false, "teleport"},
        {"cpNext", GuardEffect::taints, false, "teleport"},
}};

inline const GuardKey *guarded_key(std::string_view action) {
    for (const auto &key : guarded_keys)
        if (key.action == action) return &key;
    return nullptr;
}

// The run the rule looks at: seconds on a running clock (0 when none runs) and whether the attempt is practice.
struct GuardRun {
    double run_seconds = 0;
    bool practicing = false;
};

struct GuardPrefs {
    bool always = false;
    int after_minutes = 0;
};

// Web guardNeeded: the restart keys keep restart_hold_needed exactly; any other guarded action asks only while a
// clock runs, past the setting (or always with Hold to restart on), and a taint never asks on a practice attempt.
inline bool guard_needed(GuardEffect effect, bool restart_key, const GuardRun &run, const GuardPrefs &prefs) {
    if (restart_key) return restart_hold_needed(prefs.always, prefs.after_minutes, run.run_seconds);
    if (run.run_seconds <= 0) return false;
    if (effect == GuardEffect::taints && run.practicing) return false;
    return restart_hold_needed(prefs.always, prefs.after_minutes, run.run_seconds);
}

// Web practiceTaints for a bound key: whether pressing it now would turn a real timed run into practice. Only when
// the key acts at all (Practice::key_allowed); never for saving, Infinite's noclip, a clean Segmented run's
// checkpoint loads, a teleport with no checkpoint, or turning practice mode off. `tool` is the practice action
// ("toggle", "noclip", "tele", "prev", "next", "save").
inline bool practice_key_taints(std::string_view tool, const Practice &practice, bool timed, bool flight_allowed) {
    if (!timed || practice.active) return false;
    if (tool == "toggle") return !practice.mode;
    if (tool == "save") return false;
    if (!practice.key_allowed(std::string(tool), timed, flight_allowed)) return false;
    if (tool == "noclip") return !flight_allowed;
    return !practice.segmented && !practice.checkpoints.empty();
}

// The practice action a bound key runs (client.cpp act → practice_action).
inline std::string_view practice_tool_for_key(std::string_view action) {
    if (action == "practice") return "toggle";
    if (action == "cpSave") return "save";
    if (action == "cpTeleport") return "tele";
    if (action == "cpPrev") return "prev";
    if (action == "cpNext") return "next";
    if (action == "noclip") return "noclip";
    return {};
}

// What the host knows when a guarded key is pressed.
struct KeyGuardContext {
    GuardRun run;
    GuardPrefs prefs;
    // Pressing the key now does something at all: practice is available, a gauntlet doesn't refuse the style key.
    bool acts = true;
    const Practice *practice = nullptr;
    bool timed = false;
    bool flight_allowed = false;
};

// Whether a press of a guarded key waits for the hold. Practice keys only when they would make the run practice.
inline bool key_hold_needed(const GuardKey &key, const KeyGuardContext &context) {
    if (key.restart_key) return guard_needed(key.effect, true, context.run, context.prefs);
    if (!context.acts) return false;
    const auto tool = practice_tool_for_key(key.action);
    if (!tool.empty()) {
        if (!context.practice) return false;
        if (!practice_key_taints(tool, *context.practice, context.timed, context.flight_allowed)) return false;
    }
    return guard_needed(key.effect, false, context.run, context.prefs);
}

// A key's label for the tap hint (web restart-guard.ts bindLabel): the first bound key that can be held.
inline std::string held_key_label(const std::vector<std::string> &codes) {
    const std::string *chosen = nullptr;
    for (const auto &code : codes)
        if (!code.starts_with("MWheel") && code != "MouseWheel") {
            chosen = &code;
            break;
        }
    if (!chosen && !codes.empty()) chosen = &codes.front();
    if (!chosen) return "the key";
    const std::string &code = *chosen;
    if (code == "Backquote") return "`";
    if (code.starts_with("Key")) return code.substr(3);
    if (code.starts_with("Digit")) return code.substr(5);
    if (code.starts_with("Numpad")) return "Num " + code.substr(6);
    if (code.starts_with("Mouse")) return "M" + code.substr(5);
    return code;
}

// "Hold F3 to switch style".
inline std::string hold_hint(const GuardKey &key, const std::vector<std::string> &codes) {
    return "Hold " + held_key_label(codes) + " to " + std::string(key.verb);
}

// Clock text as the web's formatTime: "mm:ss.mmm", minutes past 59 keep counting ("75:03.000").
inline std::string guard_clock(double seconds) {
    constexpr int64_t ms_per_minute = 60'000, ms_per_second = 1000;
    auto ms = int64_t(std::llround(std::abs(seconds) * 1000));
    const auto minutes = ms / ms_per_minute;
    ms -= minutes * ms_per_minute;
    const auto whole_seconds = ms / ms_per_second;
    ms -= whole_seconds * ms_per_second;
    char text[40];
    std::snprintf(
            text,
            sizeof text,
            "%02lld:%02lld.%03lld",
            static_cast<long long>(minutes),
            static_cast<long long>(whole_seconds),
            static_cast<long long>(ms)
    );
    return text;
}

// Web AskAgain: the first ask arms `key` for this run, the same key again on the same run within the window goes.
// Anything else disarms it. Spectating in a room uses it (web net/mp.ts: "Do that again to spectate").
class AskAgain {
public:
    static constexpr double window_ms = 10'000;

    bool confirm(const std::string &key, int64_t run, double now_ms) {
        const auto armed = armed_;
        armed_.reset();
        if (armed && armed->key == key && armed->run == run && now_ms - armed->at < window_ms) return true;
        armed_ = Armed{key, run, now_ms};
        return false;
    }

    void reset() { armed_.reset(); }

private:
    struct Armed {
        std::string key;
        int64_t run;
        double at;
    };

    std::optional<Armed> armed_;
};

// The spectate menu's first pick on a long run (web net/mp.ts): "Your run is 32:10.000 in. Do that again to spectate".
inline std::string spectate_again_line(double run_seconds) {
    return "Your run is " + guard_clock(run_seconds) + " in. Do that again to spectate";
}

// The run as the menu's guard needs it when it answers a typed command (ui/run-guard-native.ts). Sent with each chat
// line: the menu's own copy of the timer only updates while it is open.
inline std::string run_clock_script(const BhRunState &timing, const Practice &practice, bool flight_allowed) {
    const bool timed = timing.status == 1;
    char text[256];
    std::snprintf(
            text,
            sizeof text,
            "window.bunnyhopNativeMenu?.onRunClock?.({seconds:%.3f,run:%lld,practicing:%s,practiceOn:%s,"
            "segmenting:%s,flying:%s,checkpoints:%zu});",
            timed ? timing.seconds : 0.0,
            static_cast<long long>(timing.start_tick),
            practice.active ? "true" : "false",
            practice.mode ? "true" : "false",
            practice.segmented ? "true" : "false",
            flight_allowed ? "true" : "false",
            practice.checkpoints.size()
    );
    return text;
}

}  // namespace native
