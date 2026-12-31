#pragma once
#include "audio.hpp"
#include "hud.hpp"
#include "preferences.hpp"
#include "run_history.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <optional>
#include <string>
#include <string_view>

// What the finish card and its popups need from the game, once a frame and at a finish. The HUD draws both.
namespace native {

class FinishCard {
public:
    struct Finish {
        uint64_t attempt = 0;
        const BhRunState &run;
        const std::string &map;
        const std::string &style;
        // It goes to the server.
        bool counts = false;
        std::optional<double> world_record;
        // Attempts and time on this map, this run included.
        ActivityCounter::Map on_map;
        bool reduced_motion = false;
        double now = 0;
    };

    struct Turn {
        double now = 0;
        // The finished run is still the one on screen: not restarted, not watching somebody.
        bool finished = false;
        bool running = false;
        // The menu, a replay or the layout editor is in front, or the HUD is off.
        bool covered = false;
    };

    // The menu's messages about a finish: what the run earned, where to go next, the popups and the map's medals.
    static bool owns(std::string_view type) {
        constexpr std::array<std::string_view, 5> types = {"runEarned", "runNext", "runPops", "runWorn", "mapMedals"};
        return std::find(types.begin(), types.end(), type) != types.end();
    }

    void receive(NativeHud &hud, std::string_view type, const nlohmann::json &message, double now) {
        if (type == "mapMedals")
            medals_.receive(message);
        else if (type == "runPops")
            hud.pops.receive(message);
        else if (type == "runWorn")
            hud.pops.worn(message);
        else
            hud.result.message(type, message, now);
    }

    void finish(NativeHud &hud, Audio &audio, const Finish &finish) const {
        ResultRun run;
        run.attempt = finish.attempt;
        run.seconds = finish.run.seconds;
        run.best = hud.extras.personal_best;
        run.record = finish.world_record;
        run.counts = finish.counts;
        run.fun = fun_style(finish.style);
        run.tool_strafed = finish.style == "tas" && finish.run.strafes == 0;
        run.medals = medals_.of(finish.map, finish.style, finish.run.track);
        run.jumps = finish.run.jumps;
        run.strafes = finish.run.strafes;
        run.sync = float(finish.run.sync_percent);
        run.attempts = unsigned(finish.on_map.attempts);
        run.played_seconds = finish.on_map.seconds;
        run.timer = hud.drawn_bounds("timer");
        hud.result.finish(run, finish.now, finish.reduced_motion);
        constexpr float music_depth = .3f;
        audio.duck_music(music_depth, hud.result.music_down_seconds());
    }

    // `tell` runs a line of script in the menu, or does nothing while there is none.
    template <class Tell>
    void frame(NativeHud &hud, Audio &audio, const Turn &turn, Tell &&tell) const {
        auto &result = hud.result;
        if (!turn.finished) result.reset();
        const auto cut = result.take_cut();
        if (cut == ResultSounds::Cut::medal) audio.cut(ResultSounds::medal_sound);
        if (cut == ResultSounds::Cut::all) audio.cut(ResultSounds::result_sound);
        const auto play = [&](std::string_view id, float gain, float rate) {
            audio.play(std::string(id), gain, rate);
        };
        result.tick(turn.now, play);
        hud.pops.step(turn.now, gate(result, turn), play);
        while (const auto told = hud.pops.take_told())
            tell(pop_told_script(*told));
    }

    // A key that means something on the card or a popup: the next map, or the item to put on.
    static std::optional<std::string> press(NativeHud &hud, std::string_view code, double now) {
        if (const auto item = hud.pops.press(code)) return pop_equip_script(*item);
        if (hud.result.press_next(code, now)) return result_next_script;
        return std::nullopt;
    }

    // The picture comes a little closer as a medal lands (web hud/push.ts), by the field of view in degrees.
    static float pushed_fov(const HudResult &result, float fov, double now) {
        constexpr float half_degree = .008726646f;
        const float zoom = result.medal().push(now);
        return zoom == 1 ? fov : std::atan(std::tan(fov * half_degree) / zoom) / half_degree;
    }

private:
    KnownMedals medals_;

    static ResultPops::Gate gate(const HudResult &result, const Turn &turn) {
        if (turn.covered || turn.running) return ResultPops::Gate::no;
        if (!result.visible(turn.now)) return ResultPops::Gate::still;
        return turn.now >= result.pops_from() ? ResultPops::Gate::result : ResultPops::Gate::no;
    }
};

}  // namespace native
