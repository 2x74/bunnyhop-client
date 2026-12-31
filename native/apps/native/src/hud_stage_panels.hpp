#pragma once
// The panels a clip's script brings up over play: numbered menus, a vote, a race, notices. Each event of the script
// changes what a player would see, as the menu page or the room would.
#include "hud.hpp"
#include "hud_result_fixture.hpp"
#include "room_modes.hpp"
#include "room_state.hpp"
#include "spectate.hpp"
#include "weapon_menu.hpp"
#include <array>
#include <cmath>
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace native {

class StagePanels {
    using Json = nlohmann::json;

    std::unique_ptr<RoomState> room_ = std::make_unique<RoomState>();
    NativeWeaponMenu guns_;
    size_t voters_ = 9;
    RoomModes modes_;
    HudLabel<96> watching_;
    std::vector<std::string> talking_;
    uint64_t attempt_ = 0;
    bool plain_ = false;
    ResultPops::Gate pops_ = ResultPops::Gate::no;

    bool fill_menu(MenuContent &content, double epoch_ms) const {
        if (guns_.open)
            guns_.fill(content, {});
        else
            return fill_vote(content, room_->vote_display, voters_, epoch_ms);
        return true;
    }

public:
    void event(NativeHud &hud, const Json &event, double now, double epoch_ms) {
        if (event.contains("toast")) hud.receive_toast(event["toast"], now);
        // A duel or room race as the menu page passes it on, its times on the stage's clock.
        if (event.contains("race"))
            modes_.event({{"id", "stage"}, {"generation", 1}, {"event", event["race"]}}, "bhop_eazy", false, epoch_ms);
        if (event.contains("change")) {
            room_->event(
                    {{"id", "stage"}, {"generation", 1}, {"event", {{"t", "change"}, {"change", event["change"]}}}}
            );
            room_->refresh_display(epoch_ms);
        }
        if (event.contains("record")) hud.receive_record(event["record"]);
        if (event.contains("watching")) watching_.assign(event["watching"].get_ref<const std::string &>());
        if (event.contains("talking")) talking_ = event["talking"];
        finish_event(hud, event, now);
        if (event.contains("vote")) {
            room_->vote = event["vote"];
            room_->refresh_vote();
        }
        if (event.contains("voted")) room_->voted(event["voted"]);
        if (event.value("guns", false)) guns_.toggle();
        if (event.contains("digit")) {
            hud.menu.press(event["digit"]);
            guns_.key(event["digit"], {});
        }
    }

    // What goes behind the rest of the HUD.
    void draw_under(NativeHud &hud, int width, int height, float percent, double now) const {
        const ResultFrame frame = card(width, height, percent, now);
        ResultView::draw_dark(hud, hud.result, frame);
        hud.set_result_up(hud.result.visible(now));
    }

    void draw(NativeHud &hud, int width, int height, float percent, double now, double epoch_ms) {
        const bool open = fill_menu(hud.menu.draft(), epoch_ms);
        hud.menu.draw(hud, {width, height, percent, now, std::nullopt}, open ? &hud.menu.draft() : nullptr);
        const HudGeometry geometry(width, height, percent);
        modes_.room_race_tick(epoch_ms);
        RaceContent race;
        const auto &duel = modes_.display();
        if (duel.state == RaceDisplay::State::none)
            fill_room_race(race, modes_.room_race_display(), epoch_ms);
        else
            fill_race(race, duel, epoch_ms, "00:03.1");
        const float race_bottom = race_result_bottom(race, geometry.height);
        ResultFrame frame = card(width, height, percent, now);
        frame.below = race_bottom;
        hud.result_card.draw(hud, hud.result, frame);
        const float card_bottom = hud.result_card.bottom(hud.result, frame);
        hud.notices.draw(hud, {width, height, percent, now, race_bottom, card_bottom}, hud.toasts);
        hud.race.draw(hud, {width, height, percent, now, card_bottom}, race);
        hud.pops.step(now, pops_, [](std::string_view, float, float) {});
        draw_corner_pops(hud, width, height, percent, now, ResultView::card_box(geometry, card_bottom));
        BandContent band;
        const bool band_up = room_->fill_change(band, epoch_ms) || fill_race_band(band, duel)
                             || fill_room_race_band(band, modes_.room_race_display());
        hud.bands.draw(hud, {width, height, percent, now, race_bottom, card_bottom}, band_up ? &band : nullptr);
        draw_spectating(hud, width, height, percent, now);
        draw_talkers(hud, width, height, percent, now);
    }

private:
    // A finish and what the menu says about it: {"finish": {"seconds", "best", "record", "times", "mine"}}, then
    // "verdict", "earned", "next" and "pops" as the menu page sends them, and "restart".
    void finish_event(NativeHud &hud, const Json &event, double now) {
        if (const auto found = event.find("finish"); found != event.end()) {
            ResultRun run = sample_run(++attempt_);
            run.seconds = found->value("seconds", run.seconds);
            run.best = found->value("best", *run.best);
            if (*run.best <= 0) run.best.reset();
            run.record = found->value("record", *run.record);
            run.medals->mine = medal_named(json_text(*found, "mine"));
            run.medals->times.ms = found->value("times", run.medals->times.ms);
            if (!found->value("medals", true)) run.medals.reset();
            run.timer = hud.drawn_bounds("timer");
            hud.result.restart_bind("KeyR");
            hud.result.finish(run, now, hud.motion().reduced);
            plain_ = found->value("plain", false);
            pops_ = ResultPops::Gate::no;
        }
        const auto sent = [&](const char *key) {
            Json message = event.value(key, Json::object());
            message["generation"] = attempt_;
            return message;
        };
        if (event.contains("verdict")) hud.result.service(sent("verdict"), now);
        if (event.contains("earned")) hud.result.message("runEarned", sent("earned"), now);
        if (event.contains("next")) hud.result.message("runNext", sent("next"), now);
        if (event.contains("pops")) {
            hud.pops.receive({{"pops", event["pops"]}});
            pops_ = ResultPops::Gate::result;
        }
        if (event.value("restart", false)) {
            hud.result.reset();
            pops_ = ResultPops::Gate::no;
        }
    }

    ResultFrame card(int width, int height, float percent, double now) const {
        return {.width = width, .height = height, .percent = percent, .now = now, .plain = plain_};
    }

    void draw_spectating(NativeHud &hud, int width, int height, float percent, double now) const {
        SpectatorBar bar;
        bar.shown = !watching_.empty();
        bar.name = watching_.view();
        bar.hint = "Mouse 1 and 2 switch players. Space changes the camera. R stops watching.";
        bar.look = watched_name_look({}, unsigned(watching_.view().size()));
        bar.seconds = now;
        hud.spectator_bar.draw(hud, width, height, percent, bar);
    }

    // Voices made of a few waves, so their bars move like speech.
    void draw_talkers(NativeHud &hud, int width, int height, float percent, double now) const {
        std::vector<voice::HudRow> rows;
        for (const auto &name : talking_) {
            const unsigned slot = unsigned(name.size()) + unsigned(name.front()) % 7;
            voice::HudRow row{.slot = slot, .self = name == "NativeBun", .name = name, .level = .8f};
            for (size_t band = 0; band < row.bands.size(); ++band) {
                const double wave = std::sin(now * (7 + double(band) * 1.7) + double(name.size() + band));
                row.bands[band] = float(.35 + .35 * wave * std::sin(now * 2.3 + double(name.size())));
            }
            rows.push_back(row);
        }
        const std::array<HudRect, 2> taken{hud.drawn_bounds("keys"), hud.drawn_bounds("chat")};
        hud.voice.draw(hud, {width, height, percent, now}, rows, "", room_->display(), taken);
    }
};

}  // namespace native
