#pragma once
// The panels a clip's script brings up over play: numbered menus, a vote, a race, notices. Each event of the script
// changes what a player would see, as the menu page or the room would.
#include "hud.hpp"
#include "room_modes.hpp"
#include "room_state.hpp"
#include "spectate.hpp"
#include "weapon_menu.hpp"
#include <memory>
#include <optional>

namespace native {

class StagePanels {
    using Json = nlohmann::json;

    std::unique_ptr<RoomState> room_ = std::make_unique<RoomState>();
    NativeWeaponMenu guns_;
    size_t voters_ = 9;

    bool fill_menu(MenuContent &content, double epoch_ms) const {
        if (guns_.open)
            guns_.fill(content, {});
        else
            return fill_vote(content, room_->vote_display, voters_, epoch_ms);
        return true;
    }

public:
    void event(NativeHud &hud, const Json &event, double now) {
        if (event.contains("toast")) hud.receive_toast(event["toast"], now);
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
        hud.notices.draw(hud, {width, height, percent, now}, hud.toasts);
    }
};

}  // namespace native
