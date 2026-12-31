#include "room_modes.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <algorithm>
#include <cassert>
#include <iostream>
using J = nlohmann::json;

J race(std::string state = "countdown", std::string id = "r1", unsigned track = 0) {
    return {{"id", id},
            {"state", state},
            {"map", "bhop_eazy"},
            {"style", "sideways"},
            {"track", track},
            {"a", {{"name", "Alice"}, {"slot", 1}, {"finish", nullptr}}},
            {"b", {{"name", "Bob"}, {"slot", 2}, {"finish", nullptr}}},
            {"you", "a"},
            {"expiresAt", 11000},
            {"goAt", 10000},
            {"endsAt", 70000}};
}

J event(J body, uint64_t generation = 1, std::string room = "room-a") {
    return {{"generation", generation}, {"id", room}, {"event", body}};
}

J update(J r, double offset = 0) {
    return event({{"t", "race"}, {"race", r}, {"nativeClockOffsetMs", offset}});
}

// The opponent's live time counts as the race clock beside it does: in Slow-Mo their own timer runs at half of it.
void the_opponents_live_time_is_real_time() {
    struct Run {
        unsigned status = 0, in_start = 0;
        double seconds = 0;
    };
    struct Room {
        void spectator_run(Run &run, std::string &, unsigned, double, double) const { run = {1, 0, 10}; }
    };
    const auto live = [](const char *style) {
        native::RoomModes modes;
        auto running = race("live");
        running["style"] = style;
        running["b"]["slot"] = 2u;
        modes.event(update(running), "bhop_eazy", false, 12000);
        return std::string(native::race_opponent_live<Run>(Room{}, modes.display(), 0, 0).view());
    };
    assert(live("autohop") == "00:10.0");
    assert(live("slowmo") == "00:20.0");
}

// Races in every style rooms announce (room_styles.hpp) apply their style; Infinite and Backwards challenges can be
// accepted.
void races_in_every_wire_style() {
    for (const auto &style : native::wire_styles) {
        native::RoomModes modes;
        auto countdown = race();
        countdown["style"] = style.id;
        const auto action = modes.event(update(countdown), "bhop_eazy", false, 7000);
        assert(action.restart);
        assert(action.style == (style.playable ? std::string(style.id) : std::string()));
        assert(modes.display().board.view() == style.name);
    }
    native::RoomModes challenged;
    auto challenge = race("challenge");
    challenge["style"] = "backwards";
    challenge["you"] = "b";
    challenged.event(update(challenge), "bhop_eazy", false, 7000);
    assert(challenged.display().state == native::RaceDisplay::State::challenge);
    assert(challenged.display().playable);
    assert(challenged.display().board.view() == "Backwards");
    assert(challenged.challenge_key("Digit1", true, false));
    challenge["style"] = "infinite";
    challenge["id"] = "r2";
    challenged.event(update(challenge), "bhop_eazy", false, 7000);
    assert(challenged.display().playable);
    assert(challenged.challenge_key("Digit1", true, false));
    auto unknown = race();
    unknown["style"] = "zigzag";
    assert(!native::RoomModes().event(update(unknown), "bhop_eazy", false, 7000).restart);
}

// F3 walks the website's menu order, Infinite, Backwards and A/D-Only included, and wraps.
void style_cycle_follows_the_menu() {
    std::vector<std::string> seen;
    std::string style = "autohop";
    do {
        seen.push_back(style);
        style = std::string(native::next_menu_style(style));
    } while (style != "autohop" && seen.size() < 20);
    const std::vector<std::string> expected = {
            "autohop",
            "legit",
            "scroll",
            "wonly",
            "sideways",
            "hsw",
            "backwards",
            "adonly",
            "lowgrav",
            "segmented",
            "infinite",
            "slowmo",
            "autostrafe",
            "tas"
    };
    assert(seen == expected);
    assert(native::next_menu_style("zigzag") == "autohop");
    for (const auto &id : native::menu_styles)
        assert(native::wire_style_playable(id));
    assert(std::find(native::race_styles.begin(), native::race_styles.end(), "tas") == native::race_styles.end());
    for (const std::string_view id : {"mobile"}) {
        assert(!native::wire_style_playable(id));
        assert(std::find(native::menu_styles.begin(), native::menu_styles.end(), id) == native::menu_styles.end());
        assert(std::find(native::race_styles.begin(), native::race_styles.end(), id) == native::race_styles.end());
        assert(native::next_menu_style(id) == "autohop");
    }
    assert(native::wire_style_name("mobile") == "Mobile" && native::wire_style_name("tas") == "TAS");
    assert(native::fun_style("slowmo") && native::fun_style("tas") && !native::fun_style("mobile"));
}

int main() {
    the_opponents_live_time_is_real_time();
    native::RoomModes modes;
    races_in_every_wire_style();
    style_cycle_follows_the_menu();
    auto action = modes.event(update(race()), "bhop_eazy", true, 7000);
    assert(action.restart && action.stop_spectating && action.track == 0 && action.style == "sideways"
           && modes.frozen());
    assert(!modes.event(update(race()), "bhop_eazy", false, 8000).restart);
    assert(modes.notice(8000).find("2") != std::string::npos);
    assert(modes.notice(11000).find("Waiting for GO") != std::string::npos && modes.frozen());
    action = modes.event(update(race("live")), "bhop_eazy", false, 11000);
    assert(action.restart && !action.stop_spectating && !modes.frozen());
    assert(modes.notice(11000).find("GO") != std::string::npos);
    assert(!modes.event(update(race("live")), "bhop_eazy", false, 12000).restart);
    assert(modes.notice(71000).find("waiting for server result")
           != std::string::npos);  // Never invent a local winner/timeout.
    modes.event(update(race("settling")), "bhop_eazy", false, 71000);
    assert(modes.notice(71000).find("checking server") != std::string::npos);
    auto result = race("over");
    result["winner"] = "b";
    result["outcome"] = "finish";
    result["a"]["finish"] = {{"time", 8.1}, {"real", 8.7}, {"status", "verified"}};
    result["b"]["finish"] = {{"time", 9.1}, {"real", 8.4}, {"status", "verified"}};
    modes.event(update(result), "bhop_eazy", false, 72000);
    assert(modes.notice(72000).find("Bob won") != std::string::npos);
    assert(modes.notice(72000).find("00:08.700") != std::string::npos);
    assert(modes.notice(80001).empty());
    // A fresh client reconnecting to a live race never resets an already-started run.
    native::RoomModes reconnect;
    assert(!reconnect.event(event({{"t", "welcome"}, {"race", race("live")}}), "bhop_eazy", false, 12000).restart);
    assert(!reconnect.frozen());
    // Map loading defers countdown placement; a GO received during loading is applied once after the map is ready.
    native::RoomModes loading;
    assert(!loading.event(update(race()), "old_map", true, 7000).restart);
    assert(!loading.frozen());
    action = loading.map_loaded("bhop_eazy", true, 8000);
    assert(action.restart && action.stop_spectating && loading.frozen());
    native::RoomModes late;
    late.event(update(race()), "old_map", false, 7000);
    late.event(update(race("live")), "old_map", false, 11000);
    action = late.map_loaded("bhop_eazy", false, 12000);
    assert(action.restart && !late.frozen());
    assert(!late.map_loaded("bhop_eazy", false, 12001).restart);
    // Bonus tracks preserve the selected main-track style (native reset applies autohop to the bonus).
    native::RoomModes bonus;
    action = bonus.event(update(race("countdown", "bonus", 2)), "bhop_eazy", false, 7000);
    assert(action.restart && action.track == 2 && action.style.empty());
    // Offset comes from the transport's clock, never from elapsed simulation ticks.
    native::RoomModes clock;
    clock.event(update(race(), 5000), "bhop_eazy", false, 2000);
    assert(clock.notice(2000).find("3") != std::string::npos);
    // Cancelled/expired invitations have no race result; leaving and old callbacks cannot refreeze another room.
    auto expired = race("over", "invite");
    expired["goAt"] = nullptr;
    expired["outcome"] = "expired";
    clock.event(update(expired), "bhop_eazy", false, 3000);
    assert(clock.notice(3000).empty() && !clock.frozen());
    modes.event(event({{"t", "nativeLeave"}}), "bhop_eazy", false, 90000);
    assert(!modes.has_race());
    assert(!modes.event(update(race()), "bhop_eazy", false, 90001).restart);
    action = modes.event(
            event({{"t", "race"}, {"race", race("countdown", "new")}}, 2, "room-b"), "bhop_eazy", false, 90002
    );
    assert(action.restart && modes.frozen());
    modes.event(update(race()), "bhop_eazy", false, 90003);
    assert(modes.frozen());
    modes.event(event({{"t", "nativeStatus"}, {"status", "closed"}}, 2, "room-b"), "bhop_eazy", false, 90004);
    assert(!modes.frozen());
    // Host leave discards a loading race and seals the current generation.
    native::RoomModes left;
    left.event(event({{"t", "race"}, {"race", race()}}, 7, "old-room"), "old-map", false, 7000);
    left.close(7);
    assert(!left.has_race() && !left.frozen());
    assert(!left.event(event({{"t", "race"}, {"race", race("live")}}, 7, "old-room"), "bhop_eazy", false, 11000)
                    .restart);
    assert(!left.event(event({{"t", "race"}, {"race", race()}}, 6, "old-room"), "bhop_eazy", false, 11000).restart);
    assert(!left.map_loaded("bhop_eazy", false, 12000).restart && !left.has_race());
    action = left.event(event({{"t", "race"}, {"race", race()}}, 9, "new-room"), "bhop_eazy", false, 12001);
    assert(action.restart && left.frozen());
    left.close(7);
    assert(
            !left.event(event({{"t", "race"}, {"race", race()}}, 9, "new-room"), "bhop_eazy", false, 12002).restart
    );  // close never rewinds
    std::cout << "Native room countdown, GO, authoritative results, reconnect and map placement checks passed\n";
}
