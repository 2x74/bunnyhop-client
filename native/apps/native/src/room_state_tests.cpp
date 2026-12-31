#include "room_state.hpp"
#include <memory>
#include <cassert>
#include <algorithm>
#include <cmath>
#include <vector>
#include <array>
#include <functional>
#include <set>
#include <map>
#include <string>
using J = nlohmann::json;

J envelope(J event) {
    return {{"generation", 1}, {"id", "test"}, {"event", event}};
}

J sample(unsigned tick, double x, unsigned flags = 1) {
    return {{"tick", tick},
            {"x", x},
            {"y", 0},
            {"z", 0},
            {"vx", 100},
            {"vy", 0},
            {"vz", 0},
            {"yaw", 0},
            {"pitch", 0},
            {"flags", flags}};
}

void feed(native::RoomState &room, J samples, double now, J meta = nullptr, bool silenced = false) {
    room.snapshot(
            {{"generation", 1},
             {"id", "test"},
             {"snapshot",
              {{"blocks",
                J::array(
                        {{{"slot", 2}, {"samples", samples}, {"meta", meta}, {"weapon", 2}, {"silenced", silenced}}}
                )}}}},
            now
    );
}

// A player running a circle at 300 u/s, sampled at 20 Hz and sent in 100 ms batches that arrive up to 30 ms late,
// drawn at 1000 FPS: the drawn speed stays close to 300, without the jumps each clock estimate change used to cause.
void test_smooth_under_jitter() {
    constexpr double radius = 400, speed = 300, jitter_seconds = .03, frame_seconds = .001;
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.event(envelope(
            {{"t", "welcome"},
             {"you", 0},
             {"room", {{"name", "r"}}},
             {"map", {{"name", "m"}}},
             {"players", J::array({{{"slot", 0}, {"name", "me"}}, {{"slot", 1}, {"name", "them"}}})}}
    ));
    const double rate = speed / radius;

    struct Batch {
        double arrive;
        J message;
    };

    std::vector<Batch> batches;
    uint32_t noise = 12345;
    for (int b = 0; b < 200; ++b) {
        J samples = J::array();
        for (int k = 0; k < 2; ++k) {
            const unsigned tick = unsigned((b * 2 + k) * 5 + 5);
            const double t = tick * .01;
            samples.push_back(
                    {{"tick", tick},
                     {"x", radius * std::cos(rate * t)},
                     {"y", radius * std::sin(rate * t)},
                     {"z", 0},
                     {"vx", -speed * std::sin(rate * t)},
                     {"vy", speed * std::cos(rate * t)},
                     {"vz", 0},
                     {"yaw", 0},
                     {"pitch", 0},
                     {"flags", 1}}
            );
        }
        noise = noise * 1664525u + 1013904223u;
        const double late = jitter_seconds * double(noise >> 8) / double(1u << 24);
        J block = {{"slot", 1}, {"samples", samples}};
        batches.push_back(
                {(b * 2 + 1) * .05 + .09 + late,
                 {{"generation", 1}, {"id", "test"}, {"snapshot", {{"serverTime", 0}, {"blocks", J::array({block})}}}}}
        );
    }
    std::sort(batches.begin(), batches.end(), [](const Batch &a, const Batch &b) { return a.arrive < b.arrive; });
    size_t next = 0;
    double previous[2] = {NAN, NAN}, worst = 0;
    for (double now = 2; now < 18; now += frame_seconds) {
        for (; next < batches.size() && batches[next].arrive <= now; ++next)
            room.snapshot(batches[next].message, batches[next].arrive);
        const auto actors = room.actors(now);
        assert(actors.size() == 1);
        const auto &position = actors[0].frame.position;
        if (!std::isnan(previous[0])) {
            const double drawn = std::hypot(position[0] - previous[0], position[1] - previous[1]) / frame_seconds;
            worst = std::max(worst, std::abs(drawn - speed));
        }
        previous[0] = position[0];
        previous[1] = position[1];
    }
    assert(worst < 30);
}

// A roster patch with a new outfit or loadout (the room re-stamping a player who changed cosmetics) shows at once.
void test_live_cosmetics() {
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.event(envelope(
            {{"t", "welcome"},
             {"you", 0},
             {"room", {{"name", "r"}}},
             {"map", {{"name", "m"}}},
             {"players",
              J::array(
                      {{{"slot", 0}, {"name", "me"}},
                       {{"slot", 2},
                        {"name", "them"},
                        {"outfit", "outfit-cream"},
                        {"loadout", {{"knife", "knife-carrot"}, {"finish", "fin-garden"}, {"glove", "glove-knit"}}}}}
              )}}
    ));
    feed(room, J::array({sample(100, 0), sample(105, 5)}), 1);
    auto actors = room.actors(2);
    assert(actors.size() == 1 && actors[0].outfit == "outfit-cream");
    assert(actors[0].loadout.find("knife-carrot") != std::string::npos);
    room.event(envelope(
            {{"t", "player"},
             {"slot", 2},
             {"patch",
              {{"outfit", "outfit-midnight"},
               {"loadout", {{"knife", "knife-bayonet"}, {"finish", "fin-garden"}, {"glove", "glove-knit"}}}}}}
    ));
    actors = room.actors(2.01);
    assert(actors[0].outfit == "outfit-midnight");
    assert(actors[0].loadout.find("knife-bayonet") != std::string::npos);
}

// Room roster cosmetics use the same packed field positions as profile/replay loadouts: hilt 10, camo 11.
void test_full_room_loadout_encoding() {
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    J loadout = {
            {"knife", "knife-bunnyfly"},
            {"finish", "fin-sunset"},
            {"glove", "glove-aviator"},
            {"crown", 3},
            {"hat", "hat-starfish"},
            {"body", "body-a"},
            {"outfit", "outfit-cream"},
            {"hairColor", 0xf29bbf},
            {"hairLength", 120},
            {"hilt", "hilt-daikon"},
            {"camo", "camo-gold-vein"}
    };
    J players = J::array(
            {{{"slot", 0}, {"name", "me"}},
             {{"slot", 2}, {"name", "them"}, {"outfit", "outfit-cream"}, {"loadout", loadout}}}
    );
    room.event(envelope(
            {{"t", "welcome"}, {"you", 0}, {"room", {{"name", "r"}}}, {"map", {{"name", "m"}}}, {"players", players}}
    ));
    feed(room, J::array({sample(100, 0), sample(105, 5)}), 1);
    const auto actors = room.actors(2);
    assert(actors.size() == 1);
    assert(actors[0].loadout
           == "2;knife-bunnyfly;fin-sunset;glove-aviator;3;hat-starfish;body-a;outfit-cream;f29bbf;120;hilt-daikon;"
              "camo-gold-vein");
}

void test_null_loadout_fields_use_defaults() {
    const auto room = std::make_unique<native::RoomState>();
    room->event(envelope(
            {{"t", "welcome"},
             {"you", 0},
             {"map", {{"name", "m"}}},
             {"players",
              J::array(
                      {{{"slot", 2},
                        {"name", "them"},
                        {"loadout", {{"knife", nullptr}, {"finish", 42}, {"glove", nullptr}}}}}
              )}}
    ));
    feed(*room, J::array({sample(100, 0), sample(105, 5)}), 1);
    const auto actors = room->actors(2);
    assert(actors.size() == 1);
    assert(actors[0].loadout == "2;knife-carrot;finish-default;glove-default;;;body-a;;;;;");
}

struct Spectators {
    unsigned spectator_count = 0;
    std::array<native::HudLabel<64>, 8> spectators;
};

// The display steps the client runs after every room event and snapshot; none may throw on a room's data.
void refresh(native::RoomState &room, double now) {
    Spectators extras;
    room.refresh_display(now);
    room.refresh_spectators(extras);
    (void)room.change_notice(now);
    (void)room.scoreboard(now);
    (void)room.spectated(now);
}

J easy_welcome() {
    return {{"t", "welcome"},
            {"you", 0},
            {"room", {{"name", "Easy"}, {"maxPlayers", 16}, {"host", 0}}},
            {"map", {{"name", "bhop_eazy"}, {"tier", 1}, {"endsAt", 9000}}},
            {"players", J::array({{{"slot", 0}, {"name", "me"}}, {{"slot", 1}, {"name", "them"}}})},
            {"metas", {{"1", {{"style", 0}, {"timer", 2}, {"timerTicks", 100}, {"track", 0}, {"ping", 30}}}}},
            {"vote",
             {{"id", 1},
              {"kind", "rtv"},
              {"options", J::array({{{"map", "bhop_blue"}, {"tier", 1}}, {{"extend", true}, {"minutes", 10}}})},
              {"endsAt", 5000},
              {"counts", J::array({1, 0})}}},
            {"change", {{"map", "bhop_blue"}, {"tier", 1}, {"at", 9000}}},
            {"nominations", J::array({{{"map", "bhop_a"}, {"name", "p"}}})}};
}

// Players whose game doesn't run at full speed (web 0.1.2 net/slow-clock.ts, hud/practice-line.ts): their timers go at
// their own pace, their speed reads as their own HUD has it, and the line under the crosshair says why.
void test_players_with_their_own_speed() {
    constexpr unsigned autohop = 0, mobile = 12, slowmo = 13, tas = 14, unknown = 40;
    const auto room = std::make_unique<native::RoomState>();
    room->event(envelope(easy_welcome()));
    const auto report = [&](unsigned style, double at, unsigned ticks) {
        const J meta = {{"style", style}, {"timer", 2}, {"timerTicks", ticks}};
        const J block = {{"slot", 1}, {"samples", J::array({sample(unsigned(at * 100), 0)})}, {"meta", meta}};
        room->snapshot({{"generation", 1}, {"id", "test"}, {"snapshot", {{"blocks", J::array({block})}}}}, at);
    };
    const auto seconds = [&](double now) { return room->timer(1, now)->second; };
    const auto close = [](double a, double b) { return std::abs(a - b) < 1e-6; };
    native::HudLabel<48> line;

    report(autohop, 1, 1000);
    assert(close(seconds(2), 11) && room->game_speed(1) == 1);
    assert(!room->watched_line(1, line) && line.empty());

    report(slowmo, 3, 1000);
    assert(close(seconds(4), 10.5) && room->game_speed(1) == .5);
    assert(!room->watched_line(1, line) && line.view() == "Slow-Mo");

    report(mobile, 5, 1000);
    assert(close(seconds(6), 11) && room->game_speed(1) == 1);
    assert(!room->watched_line(1, line) && line.empty());

    // TAS: nobody says when time stands still or runs back, so the pace of the last two reports goes on, and only for
    // half a second: no report for longer is a menu.
    const auto on_the_board = [&](double now) {
        BhRunState run{};
        std::string style;
        room->spectator_run(run, style, 1, now, 0);
        return run.seconds;
    };
    report(tas, 7, 1000);
    refresh(*room, 7);
    assert(close(seconds(8), 11));
    report(tas, 9, 1100);
    assert(close(seconds(9.4), 11.2) && close(seconds(10), 11.25));
    assert(close(on_the_board(9.4), 11.2) && close(on_the_board(10), 11.25));
    report(tas, 11, 1100);
    assert(close(seconds(12), 11) && close(on_the_board(12), 11));
    // Stopped time is a pace, never a speed to divide by.
    assert(room->game_speed(1) == 1);
    assert(!room->watched_line(1, line) && line.view() == "TAS");
    report(tas, 13, 900);
    assert(close(seconds(13.4), 8.6) && close(on_the_board(13.4), 8.6));
    assert(room->in_tas(1) && !room->in_tas(0));

    // A style from a newer website: full speed, no line, and the room goes on.
    report(unknown, 15, 1000);
    assert(close(seconds(16), 11) && room->game_speed(1) == 1);
    assert(!room->watched_line(1, line) && line.empty());
    refresh(*room, 16);
    assert(room->display().count == 2);

    room->event(envelope({{"t", "player"}, {"slot", 1}, {"patch", {{"practice", true}, {"slow", .25}}}}));
    assert(room->game_speed(1) == .25 && close(seconds(16), 10.25));
    assert(room->watched_line(1, line) && line.view() == "Practice · 0.25x");
}

// dr_unlisted 11-07 (easy server): snapshots for a slot whose join never arrived threw "type_error.306 cannot use
// value() with null" on every refresh, into chat, and the throw on the map event dropped the map change.
void test_unknown_slot_keeps_map_changes() {
    const auto room = std::make_unique<native::RoomState>();
    room->event(envelope(easy_welcome()));
    feed(*room, J::array({sample(100, 0)}), 1);
    room->snapshot(
            {{"generation", 1},
             {"id", "test"},
             {"snapshot", {{"blocks", J::array({{{"slot", 7}, {"samples", J::array({sample(1, 0)})}}})}}}},
            1
    );
    refresh(*room, 2);
    assert(room->display().count == 2);
    assert(room->event(envelope({{"t", "map"}, {"map", {{"name", "bhop_blue"}}}})) == "bhop_blue");
    refresh(*room, 3);
}

// Every optional field of the room's events and snapshots may be null: nothing on the display side throws, and an
// event only refuses the fields it can't do without (its type, your slot, the map's and a player's name and slot).
void test_null_fields_never_break_the_display() {
    const std::vector<J> events = {
            easy_welcome(),
            {{"t", "vote"}, {"vote", easy_welcome()["vote"]}, {"myVote", 0}},
            {{"t", "voteEnd"}, {"id", 1}, {"winner", {{"map", "bhop_blue"}, {"tier", 1}}}},
            {{"t", "change"}, {"change", {{"map", "bhop_blue"}, {"tier", 1}, {"at", 9000}}}},
            {{"t", "map"}, {"map", {{"name", "bhop_blue"}, {"tier", 1}, {"endsAt", 9}}}, {"nextMap", nullptr}},
            {{"t", "join"}, {"player", {{"slot", 2}, {"name", "new"}, {"spec", 0}, {"loadout", {{"knife", "k"}}}}}},
            {{"t", "player"}, {"slot", 1}, {"patch", {{"spec", 0}, {"afk", true}}}},
            {{"t", "chat"}, {"name", "n"}, {"text", "t"}},
            {{"t", "kicked"}, {"reason", "r"}},
    };
    const std::set<std::string> required = {
            "/t",
            "/you",
            "/map",
            "/map/name",
            "/players/0",
            "/players/0/name",
            "/players/0/slot",
            "/players/1",
            "/players/1/name",
            "/players/1/slot",
            "/player",
            "/player/name",
            "/player/slot",
            "/slot"
    };
    std::vector<J::json_pointer> paths;
    const std::function<void(const J &, const J::json_pointer &)> walk = [&](const J &value,
                                                                             const J::json_pointer &at) {
        if (!at.empty()) paths.push_back(at);
        if (value.is_object())
            for (const auto &[key, child] : value.items())
                walk(child, at / key);
        else if (value.is_array())
            for (size_t i = 0; i < value.size(); i++)
                walk(value[i], at / i);
    };
    for (size_t e = 0; e < events.size(); e++) {
        paths.clear();
        walk(events[e], J::json_pointer());
        for (const auto &path : paths) {
            auto event = events[e];
            event[path] = nullptr;
            const auto room = std::make_unique<native::RoomState>();
            if (e) room->event(envelope(easy_welcome()));
            try {
                room->event(envelope(event));
            } catch (const nlohmann::json::exception &) {
                assert(required.contains(path.to_string()));
            }
            refresh(*room, 2);
            feed(*room, J::array({sample(100, 0)}), 3, {{"style", nullptr}, {"timer", nullptr}, {"track", nullptr}});
            refresh(*room, 4);
        }
    }
    // Snapshot samples with a missing field are skipped, not thrown.
    const auto room = std::make_unique<native::RoomState>();
    room->event(envelope(easy_welcome()));
    for (const char *field : {"tick", "x", "yaw", "flags"}) {
        auto bad = sample(200, 0);
        bad[field] = nullptr;
        feed(*room, J::array({bad, nullptr}), 5);
    }
    refresh(*room, 6);
}

// The map vote shows each map's tier, as the website does (protocol.ts VoteOption {map, tier}); Extend and maps
// without a tier show none.
void test_vote_shows_tiers() {
    const auto room = std::make_unique<native::RoomState>();
    auto welcome = easy_welcome();
    welcome["vote"]["options"] = J::array(
            {{{"map", "bhop_blue"}, {"tier", 3}},
             {{"map", "bhop_a"}, {"tier", nullptr}},
             {{"extend", true}, {"minutes", 10}}}
    );
    welcome["vote"]["counts"] = J::array({2u, 0u, 1u});
    room->event(envelope(welcome));
    room->refresh_display(1);
    const auto &vote = room->vote_display;
    assert(vote.count == 3);
    assert(vote.options[0].view() == "bhop_blue" && vote.tiers[0] == 3 && vote.counts[0] == 2);
    assert(vote.options[1].view() == "bhop_a" && vote.tiers[1] == 0);
    assert(vote.options[2].view() == "Extend map (+10 min)" && vote.tiers[2] == 0 && vote.counts[2] == 1);
    assert(vote.needs[2] == 0);
    // Past the free extends, Extend shows the votes it needs (rooms 0.0.43 voteView `needs`).
    welcome["vote"]["options"][2]["needs"] = 3;
    room->event(envelope(welcome));
    room->refresh_display(2);
    assert(room->vote_display.needs[2] == 3 && room->vote_display.needs[0] == 0);
    // 0 puts this vote away, also when its counts change; the next one shows.
    assert(room->vote_display.shown());
    welcome["vote"]["id"] = 7;
    room->event(envelope(welcome));
    room->refresh_display(3);
    room->hide_vote();
    assert(!room->vote_display.shown() && room->vote_display.count == 3);
    welcome["vote"]["counts"] = J::array({2u, 1u, 1u});
    room->event(envelope(welcome));
    room->refresh_display(4);
    assert(!room->vote_display.shown());
    welcome["vote"]["id"] = 8;
    room->event(envelope(welcome));
    room->refresh_display(5);
    assert(room->vote_display.shown());
}

// The solo Tab board showed "T?" on every map: the host now keeps the tier the menu sends for the loaded map.
void test_solo_board_tier() {
    const auto room = std::make_unique<native::RoomState>();
    room->solo_display("bhop_eazy", "Self", "autohop");
    assert(room->display().head.room == "Solo" && room->display().head.tier == 0);
    room->map_tier("bhop_eazy", 1);
    assert(room->display().head.tier == 1);
    // A restart redraws the board and keeps it; another map starts unrated until its tier comes.
    room->solo_display("bhop_eazy", "Self", "legit");
    assert(room->display().head.tier == 1);
    room->solo_display("bhop_tomb2", "Self", "autohop");
    assert(room->display().head.tier == 0);
    room->map_tier("bhop_eazy", 2);
    assert(room->display().head.tier == 0);
    room->map_tier("bhop_tomb2", 8);
    assert(room->display().head.tier == 8);
}

// Watching a replay of another map from a room keeps the room (v0.8.0); every way out of it goes back to the room's
// map: closing it, and since v0.9.12 a restart, another style or track.
void test_leaving_a_replay_returns_to_the_room_map() {
    const auto room = std::make_unique<native::RoomState>();
    assert(room->map_after_replay("bhop_eazy", true).empty());
    room->event(envelope(easy_welcome()));
    assert(room->map_after_replay("bhop_eazy", true).empty());
    assert(room->map_after_replay("bhop_blue", true) == "bhop_eazy");
    // Not watching one: a restart is a restart, also while the room's next map still loads.
    assert(room->map_after_replay("bhop_blue", false).empty());
    room->event(envelope({{"t", "map"}, {"map", {{"name", "bhop_blue"}}}}));
    assert(room->map_after_replay("bhop_eazy", true) == "bhop_blue");

    std::string loaded;
    int restarts = 0;
    const auto leave = [&](const std::string &replay_map, bool watching) {
        return room->restart_or_return(
                replay_map, watching, [&] { ++restarts; }, [&](const std::string &map) { loaded = map; }
        );
    };
    assert(leave("bhop_eazy", true) && loaded == "bhop_blue" && restarts == 0);
    loaded.clear();
    assert(!leave("bhop_blue", true) && !leave("bhop_eazy", false) && loaded.empty() && restarts == 2);

    room->event(envelope({{"t", "kicked"}, {"reason", "r"}}));
    assert(room->map_after_replay("bhop_eazy", true).empty());
}

// The room drops spec targets on a player who leaves without sending patches: no row may keep watching them.
void test_leaving_ends_spectating_them() {
    const auto room = std::make_unique<native::RoomState>();
    auto welcome = easy_welcome();
    welcome["players"] = J::array(
            {{{"slot", 0}, {"name", "me"}, {"spec", 1}},
             {{"slot", 1}, {"name", "runner"}},
             {{"slot", 2}, {"name", "watcher"}, {"spec", 1}},
             {{"slot", 3}, {"name", "other"}, {"spec", 2}}}
    );
    room->event(envelope(welcome));
    assert(room->spectator_target == 1u);
    room->event(envelope({{"t", "leave"}, {"slot", 1}}));
    refresh(*room, 1);
    assert(!room->spectator_target);
    const auto &board = room->display();
    for (size_t i = 0; i < board.count; ++i)
        assert(board.rows[i].spectator == (board.rows[i].slot == 3));
}

// A room that takes input blocks wants yours while someone spectates you; a watched player's blocks feed your HUD.
void test_spectator_inputs() {
    const auto room = std::make_unique<native::RoomState>();
    auto welcome = easy_welcome();
    welcome["players"] = J::array({{{"slot", 0}, {"name", "me"}}, {{"slot", 1}, {"name", "watcher"}, {"spec", 0}}});
    room->event(envelope(welcome));
    assert(!room->inputs_wanted());  // an older room: no room.inputs
    welcome["room"]["inputs"] = 1;
    room->event(envelope(welcome));
    assert(room->inputs_wanted());
    room->event(envelope({{"t", "player"}, {"slot", 1}, {"patch", {{"spec", nullptr}}}}));
    assert(!room->inputs_wanted());
    room->event(envelope({{"t", "player"}, {"slot", 0}, {"patch", {{"spec", 1}}}}));
    const J tick = {
            {"tick", 7},
            {"keys", 1},
            {"forward", 450},
            {"side", 0},
            {"gain", 0},
            {"state", 0},
            {"yaw", 0},
            {"vx", 0},
            {"vy", 0}
    };
    const J block = {
            {"tickInterval", .01},
            {"maxSpeed", 250},
            {"airAccelerate", 1000},
            {"ticks", J::array({tick})},
            {"reports", J::array()}
    };
    const J snapshot = {
            {"serverTime", 1},
            {"blocks", J::array()},
            {"inputs", J::array({{{"slot", 2}, {"input", block}}, {{"slot", 1}, {"input", block}}})}
    };
    room->snapshot({{"generation", 1}, {"id", "test"}, {"snapshot", snapshot}}, 10);
    assert(room->watched_feed.live(10.5));
    unsigned played = 0;
    room->watched_feed.take(7, [&](const auto &, const auto &) { ++played; }, [](const auto &) {});
    assert(played == 1);  // slot 2's block isn't the watched player's
}

// Real packs with the v0.0.42 and v0.0.43 fields, as the website packs them (ui/room-loadout.test.ts pins the same
// bytes): back items and their options, head options, the Daily items and the Daily Medal's look, a living hilt.
const std::array<std::string, 8> website_packs = {
        "2;knife-carrot;fin-garden;glove-knit;;hat-ponytail;;;2fa59a;150;;;hop-ring:sky;back-balloon;;-z",
        "2;knife-carrot;fin-garden;glove-knit;;;;;;;;;;back-cape;dgN8b___",
        "2;knife-carrot;fin-garden;glove-knit;;hat-kitsune-mask;;;;;;;;back-robe;cb8dhTX_;f",
        "2;knife-karrotbit;fin-dewweb;glove-garden-tulip;3;hat-ponytail;body-b;;f29bbf;260;hilt-oak;camo-carrot-patch;"
        "hop-crystals:rose;back-cape;ewN8b48d;-z",
        "2;knife-carrot;fin-sunray;glove-knit;;;;;;;;camo-first-light",
        "2;knife-carrot;fin-garden;glove-knit;;;;;;;;camo-midnight-sun;;back-medal;d",
        "2;knife-carrot;fin-garden;glove-knit;;;;;;;;;;back-medal",
        "2;knife-karrotbit;fin-garden;glove-knit;;;;;;;hilt-frostrune",
};

// The menu's pack of a roster loadout (ui/room-loadout.ts) is drawn as sent, new fields and all; a pack past 200 bytes
// is dropped, as the website's readers drop it; without one the loadout object is packed here as before.
void test_loadout_pack(const std::string &pack) {
    const auto room = std::make_unique<native::RoomState>();
    auto welcome = easy_welcome();
    welcome["players"] = J::array(
            {{{"slot", 0}, {"name", "me"}},
             {{"slot", 1}, {"name", "caped"}, {"loadout", {{"knife", "knife-carrot"}}}, {"pack", pack}},
             {{"slot", 2}, {"name", "older"}, {"loadout", {{"knife", "knife-leek"}}}}}
    );
    room->event(envelope(welcome));
    feed(*room, J::array({sample(100, 0)}), 1);
    room->snapshot(
            {{"generation", 1},
             {"id", "test"},
             {"snapshot",
              {{"blocks",
                J::array(
                        {{{"slot", 1}, {"samples", J::array({sample(1, 0)})}},
                         {{"slot", 2}, {"samples", J::array({sample(1, 0)})}}}
                )}}}},
            1
    );
    std::map<std::string, std::string> loadouts;
    for (const auto &actor : room->actors(1.01))
        loadouts[actor.id] = actor.loadout;
    assert(loadouts["1"] == pack);
    assert(loadouts["2"].starts_with("2;knife-leek;"));
    // A patch carries the new pack through unchanged too, and one past the limit is dropped, not cut.
    room->event(envelope(
            {{"t", "player"}, {"slot", 2}, {"patch", {{"loadout", {{"knife", "knife-carrot"}}}, {"pack", pack}}}}
    ));
    room->event(envelope({{"t", "player"}, {"slot", 1}, {"patch", {{"pack", std::string(201, 'x')}}}}));
    for (const auto &actor : room->actors(1.02)) {
        if (actor.id == "1") assert(actor.loadout.empty());
        if (actor.id == "2") assert(actor.loadout == pack);
    }
}

void test_loadout_packs() {
    for (const auto &pack : website_packs)
        test_loadout_pack(pack);
}

// The charm rides beside the pack (ui/room-loadout.ts rosterCharm): read with it, taken off by a pack without one,
// dropped past 200 bytes, and absent from an older menu's roster.
void test_roster_charm() {
    const auto room = std::make_unique<native::RoomState>();
    auto welcome = easy_welcome();
    const std::string pack = "2;knife-carrot;fin-garden;glove-knit;;;;;;;hilt-watcher";
    welcome["players"] = J::array(
            {{{"slot", 0}, {"name", "me"}},
             {{"slot", 1}, {"name", "charmed"}, {"pack", pack}, {"charm", "charm-bun;IB"}},
             {{"slot", 2}, {"name", "older"}, {"pack", pack}}}
    );
    room->event(envelope(welcome));
    feed(*room, J::array({sample(100, 0)}), 1);
    room->snapshot(
            {{"generation", 1},
             {"id", "test"},
             {"snapshot",
              {{"blocks",
                J::array(
                        {{{"slot", 1}, {"samples", J::array({sample(1, 0)})}},
                         {{"slot", 2}, {"samples", J::array({sample(1, 0)})}}}
                )}}}},
            1
    );
    const auto charms = [&](double now) {
        std::map<std::string, std::string> out;
        for (const auto &actor : room->actors(now))
            out[actor.id] = actor.charm;
        return out;
    };
    auto worn = charms(1.01);
    assert(worn["1"] == "charm-bun;IB" && worn["2"].empty());
    room->event(envelope({{"t", "player"}, {"slot", 1}, {"patch", {{"name", "renamed"}}}}));
    assert(charms(1.02)["1"] == "charm-bun;IB");
    room->event(
            envelope({{"t", "player"}, {"slot", 2}, {"patch", {{"pack", pack}, {"charm", std::string(201, 'x')}}}})
    );
    room->event(envelope({{"t", "player"}, {"slot", 1}, {"patch", {{"pack", pack}, {"charm", ""}}}}));
    worn = charms(1.03);
    assert(worn["1"].empty() && worn["2"].empty());
}

// What a watcher sees of a player circling at 300 u/s, five batches a second, who opens a menu once for `pause`: the
// same script as the website's interp-pause.test.ts. Counted from a second and a half after the pause.
struct Watched {
    double frozen_share = 0;
    unsigned jumps = 0;
};

Watched watch(double pause, double jitter_seconds) {
    constexpr double radius = 400, speed = 300, pause_at = 5, settle_seconds = 1.5, frame_seconds = .004;
    constexpr double frozen_speed = 30, jump_speed = 900;
    constexpr unsigned batch_ticks = 20, sample_ticks = 4;
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.event(envelope(
            {{"t", "welcome"},
             {"you", 0},
             {"room", {{"name", "r"}}},
             {"map", {{"name", "m"}}},
             {"players", J::array({{{"slot", 0}, {"name", "me"}}, {{"slot", 1}, {"name", "them"}}})}}
    ));
    std::vector<std::pair<double, J>> batches;
    uint32_t noise = 12345;
    for (unsigned b = 0; b < 300; ++b) {
        J samples = J::array();
        for (unsigned tick = b * batch_ticks + sample_ticks; tick <= (b + 1) * batch_ticks; tick += sample_ticks) {
            const double angle = speed / radius * tick * .01;
            samples.push_back(
                    {{"tick", tick},
                     {"x", radius * std::cos(angle)},
                     {"y", radius * std::sin(angle)},
                     {"z", 0},
                     {"vx", -speed * std::sin(angle)},
                     {"vy", speed * std::cos(angle)},
                     {"vz", 0},
                     {"yaw", 0},
                     {"pitch", 0},
                     {"flags", 1}}
            );
        }
        noise = noise * 1664525u + 1013904223u;
        const double played = (b + 1) * batch_ticks * .01;
        const double sent = played + (played > pause_at ? pause : 0);
        const double arrival = sent + .05 + jitter_seconds * (noise / 4294967296.);
        const J block = {{"slot", 1}, {"samples", samples}};
        batches.push_back(
                {std::max(arrival, batches.empty() ? 0 : batches.back().first),
                 {{"generation", 1}, {"id", "test"}, {"snapshot", {{"serverTime", 0}, {"blocks", J::array({block})}}}}}
        );
    }
    size_t next = 0;
    unsigned frames = 0, frozen = 0;
    double previous[2] = {NAN, NAN};
    Watched seen;
    for (unsigned frame = 0; frame * frame_seconds < 50; ++frame) {
        const double now = frame * frame_seconds;
        for (; next < batches.size() && batches[next].first <= now; ++next)
            room.snapshot(batches[next].second, batches[next].first);
        const auto actors = room.actors(now);
        if (actors.empty()) continue;
        const auto &position = actors[0].frame.position;
        if (!std::isnan(previous[0]) && now > pause_at + pause + settle_seconds) {
            const double drawn = std::hypot(position[0] - previous[0], position[1] - previous[1]) / frame_seconds;
            ++frames;
            frozen += drawn < frozen_speed;
            seen.jumps += drawn > jump_speed;
        }
        previous[0] = position[0];
        previous[1] = position[1];
    }
    seen.frozen_share = double(frozen) / frames;
    return seen;
}

void test_smooth_after_a_pause() {
    for (const double pause : {0., .2, .3, .5, .7, 1., 3.}) {
        const auto seen = watch(pause, .03);
        assert(seen.frozen_share == 0 && seen.jumps == 0);
    }
}

// A connection that is only uneven keeps its clock: no jumps of our own making.
void test_uneven_connection_keeps_the_clock() {
    const auto uneven = watch(0, .08);
    assert(uneven.frozen_share == 0 && uneven.jumps == 0);
    assert(watch(0, .15).jumps < 6);
}

int main() {
    test_loadout_packs();
    test_roster_charm();
    test_spectator_inputs();
    test_leaving_ends_spectating_them();
    test_leaving_a_replay_returns_to_the_room_map();
    test_vote_shows_tiers();
    test_solo_board_tier();
    test_players_with_their_own_speed();
    test_unknown_slot_keeps_map_changes();
    test_null_fields_never_break_the_display();
    test_null_loadout_fields_use_defaults();
    test_full_room_loadout_encoding();
    test_live_cosmetics();
    test_smooth_under_jitter();
    test_smooth_after_a_pause();
    test_uneven_connection_keeps_the_clock();
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.event(envelope(
            {{"t", "welcome"},
             {"you", 1},
             {"players",
              J::array(
                      {{{"slot", 1}, {"name", "Self"}},
                       {{"slot", 2},
                        {"name", "Other"},
                        {"style", "legit"},
                        {"playerGlow", {{"enabled", true}, {"aura", true}, {"color", "cyan"}, {"intensity", .8}}}}}
              )},
             {"map", {{"name", "bhop_test"}}},
             {"room", {{"name", "Test"}}},
             {"nativeClockOffsetMs", 500}}
    ));
    feed(room,
         J::array({sample(100, 0), sample(110, 10, 17), sample(120, 20)}),
         1,
         {{"timer", 2}, {"timerTicks", 100}, {"ping", 35}},
         true);
    auto actors = room.actors(1);
    assert(actors.size() == 1 && std::abs(actors[0].frame.position[0] - 10) < .001);
    assert(actors[0].attack == 1 && actors[0].silenced);
    assert(actors[0].playerGlow && actors[0].playerGlow->enabled && actors[0].playerGlow->color[2] > .9f);
    assert(room.actors(1)[0].attack == 1);     // Multiple consumers of one render frame share the event.
    assert(room.actors(1.01)[0].attack == 0);  // Events are never retriggered on following frames.
    assert(room.timer(2, 2)->first == 2 && room.timer(2, 2)->second == 2);
    const auto rows = room.scoreboard(2);
    assert(rows.size() == 2 && rows[1].is_object());
    auto held = room.actors(2);
    assert(held[0].frame.position[0] <= 30.001);  // 100ms extrapolation ceiling.
    feed(room, J::array({sample(130, 500, 9)}), 2);
    assert(room.actors(2)[0].frame.position[0] == 500 && room.actors(2)[0].snapped);
    room.event(envelope({{"t", "change"}, {"change", {{"map", "bhop_next"}, {"at", 10500}}}}));
    assert(room.change_notice(9000).find("1s") != std::string::npos);
    room.event(envelope({{"t", "nativePing"}, {"ms", 42}}));
    assert(room.ping == 42u);
    room.event(envelope({{"t", "nativePing"}, {"ms", 0}}));
    assert(!room.ping);
    room.event(envelope({{"t", "nativePing"}, {"ms", 42}}));
    room.event(envelope({{"t", "nativeStatus"}, {"status", "closed"}}));
    assert(room.actors(3).empty() && !room.spectator_target);
    room.close();
    assert(!room.ping);
    feed(room, J::array({sample(200, 999)}), 4);
    assert(room.actors(4).empty());
}
