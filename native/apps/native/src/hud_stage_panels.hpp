#pragma once
// The panels a clip's script brings up over play: numbered menus, a vote, a race, notices. Each event of the script
// changes what a player would see, as the menu page or the room would.
#include "hud.hpp"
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
        hud.notices.draw(hud, {width, height, percent, now, race_bottom}, hud.toasts);
        hud.race.draw(hud, {width, height, percent, now}, race);
        BandContent band;
        const bool band_up = room_->fill_change(band, epoch_ms) || fill_race_band(band, duel)
                             || fill_room_race_band(band, modes_.room_race_display());
        hud.bands.draw(hud, {width, height, percent, now, race_bottom}, band_up ? &band : nullptr);
        draw_spectating(hud, width, height, percent, now);
        draw_talkers(hud, width, height, percent, now);
    }

private:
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
