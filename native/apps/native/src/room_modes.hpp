#pragma once
#include <nlohmann/json.hpp>
#include "hud_scoreboard.hpp"
#include "menu_content.hpp"
#include "room_styles.hpp"
#include "room_mode_action.hpp"
#include "room_race.hpp"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <optional>
#include <set>
#include <sstream>
#include <string>

namespace native {
inline constexpr double race_result_ms = 8000;

// Native counterpart of web net/race.ts. All outcomes and transitions come from
// the existing room protocol. Deadlines are display-only: local time never
// starts a race, chooses a winner, or releases the countdown's movement hold.
struct RaceDisplay {
    enum class State { none, challenge, countdown, live, settling, over };
    State state = State::none;
    HudLabel<128> opponent;
    HudLabel<128> map;
    HudLabel<96> board;
    // The verdict under the result: "You won", "keyuu won", "Draw", "Nobody finished", "Race over".
    HudLabel<128> result;
    // The live line's finishes: yours ("00:05.402 (checking)") and theirs (a finish, "forfeited" or "left"). Empty
    // while running; theirs is then the opponent's live timer (hud_frame.cpp).
    HudLabel<64> mine, theirs;
    std::optional<unsigned> opponent_slot;
    // How fast a timer runs in the race's style: half as fast as the race's own clock in Slow-Mo.
    double timer_speed = 1;
    // The result: both times stacked, the leader's on top.
    HudLabel<128> top_name, second_name;
    HudLabel<48> top_time, second_time;
    bool won = false;
    double deadline = 0;
    double go_at = 0;
    double result_until = 0;
    bool recipient = false;
    // The race's style is one this build only shows (room_styles.hpp): it can be declined, not accepted.
    bool playable = true;
};

// The opponent's running timer for the race line (tenths, as the website's), "start zone" before they leave it, or
// nothing once their finish (or exit) is in the race itself. `now`: the room's sample clock (steady seconds).
// (`Run` is BhRunState; this header stays free of the core's C API.)
template <class Run, class Room>
HudLabel<48> race_opponent_live(const Room &room, const RaceDisplay &race, double now, double epoch_ms) {
    HudLabel<48> out;
    if (race.state != RaceDisplay::State::live || !race.theirs.empty() || !race.opponent_slot) return out;
    Run run{};
    std::string style;
    room.spectator_run(run, style, *race.opponent_slot, now, epoch_ms);
    if (run.status == 1 || run.status == 2) {
        // In real time, as the race clock beside it and the result.
        format_hud_time(out, run.seconds / race.timer_speed);
        out.bytes[std::max<size_t>(out.view().size(), 2) - 2] = '\0';
    } else if (run.in_start)
        out.assign("start zone");
    return out;
}

// The challenge to you: 1 Accept, 2 Decline (the keys are RoomModes::challenge_key).
inline bool fill_race_challenge(MenuContent &content, const RaceDisplay &race, double now) {
    if (race.state != RaceDisplay::State::challenge || !race.recipient) return false;
    const auto opponent = race.opponent.view();
    content.begin(MenuContent::Kind::challenge, 0, "", "");
    content.wide = true;
    content.title.format("Race challenge from %.*s", int(opponent.size()), opponent.data());
    if (race.playable) {
        content.add(1, "Accept", race.map.view());
        content.add_footer(race.board.view());
    } else
        content.add(1, "Accept", "Not in this version yet").ink = MenuItem::Ink::off;
    content.add(2, "Decline");
    const int seconds = int(std::clamp(std::ceil((race.deadline - now) / 1000), 0., 999.));
    content.add_footer("").format("%d s left", seconds);
    return true;
}

// The duel's countdown in the room's band.
inline bool fill_race_band(BandContent &band, const RaceDisplay &race) {
    if (race.state != RaceDisplay::State::countdown) return false;
    band.title.assign("Race vs ");
    band.title.append(race.opponent.view());
    band.sub.assign(race.map.view());
    band.sub.append(", ");
    band.sub.append(race.board.view());
    return true;
}

inline void fill_race_line(RaceContent &content, const RaceDisplay &race, double now, std::string_view opponent_live) {
    content.add("Race vs ");
    content.add(race.opponent.view()).strong = true;
    if (race.state == RaceDisplay::State::settling)
        content.add_clock("checking");
    else
        content.add_clock((now - race.go_at) / 1000);
    if (!race.mine.empty()) {
        content.add_apart("you ", RaceInk::dim);
        content.add(race.mine.view());
    }
    const std::string_view theirs = race.theirs.empty() ? opponent_live : race.theirs.view();
    if (theirs.empty()) return;
    HudLabel<130> them;
    them.assign(race.opponent.view());
    them.append(" ");
    content.add_apart(them.view(), RaceInk::dim);
    content.add(theirs);
}

// Both times stacked, the leader's on top.
inline void fill_race_result(RaceContent &content, const RaceDisplay &race, double now) {
    if (now > race.result_until) return;
    content.over_age = std::max(0., now - (race.result_until - race_result_ms));
    content.rows[0] = {.name = race.top_name, .time = race.top_time, .top = true};
    content.rows[1] = {.name = race.second_name, .time = race.second_time};
    content.row_count = 2;
    content.verdict = race.result;
    content.won = race.won;
}

// What a duel shows at `now` (the room's clock, milliseconds). `opponent_live`: race_opponent_live().
inline void fill_race(RaceContent &content, const RaceDisplay &race, double now, std::string_view opponent_live = {}) {
    using State = RaceDisplay::State;
    constexpr double go_ms = 650;
    content = {};
    if (race.state == State::countdown)
        fill_race_numeral(content, now, race.go_at);
    else if (race.state == State::live || race.state == State::settling) {
        if (race.state == State::live && now >= race.go_at && now < race.go_at + go_ms)
            content.go_age = now - race.go_at;
        fill_race_line(content, race, now, opponent_live);
    } else if (race.state == State::over)
        fill_race_result(content, race, now);
}

inline bool race_menu_command(std::string_view text) {
    return text == "!race" || text == "/race";
}

class RacePicker {
public:
    enum class Step { closed, player, track, style };
    static constexpr size_t page_size = 8;
    Step step = Step::closed;
    std::array<unsigned, 256> slots{};
    std::array<HudLabel<128>, 256> names;
    size_t count = 0;
    size_t page = 0;
    unsigned opponent = 256;
    HudLabel<128> opponent_name;
    std::array<unsigned, 65> tracks{};
    size_t track_count = 0;
    unsigned track = 0;
    HudLabel<128> command;

    template <class Zones>
    void open(const HudScoreboard &board, const Zones &zones) {
        *this = {};
        for (size_t i = 0; i < board.count; ++i) {
            const auto &row = board.rows[i];
            if (row.you || row.spectator) continue;
            slots[count] = row.slot;
            names[count++].assign(row.name);
        }
        tracks[track_count++] = 0;
        for (const auto &zone : zones) {
            if (zone.kind != 0 || !zone.track || track_count == tracks.size()) continue;
            if (std::find(tracks.begin(), tracks.begin() + track_count, zone.track) == tracks.begin() + track_count)
                tracks[track_count++] = zone.track;
        }
        step = count ? Step::player : Step::closed;
    }

    // How many choices the current step has.
    size_t available() const {
        return step == Step::player ? count : step == Step::track ? track_count : race_styles.size();
    }

    void fill(MenuContent &content) const {
        constexpr unsigned most_pages = 64;
        content.begin(MenuContent::Kind::race, unsigned(step) * most_pages + unsigned(page), "Race a player", "Cancel");
        if (step != Step::player) {
            const auto name = opponent_name.view();
            const char *what = step == Step::track ? "track" : "style";
            content.title.format("Race %.*s: %s", int(name.size()), name.data(), what);
        }
        for (size_t i = page * page_size; i < std::min(available(), (page + 1) * page_size); ++i) {
            auto &item = content.add(unsigned(i % page_size + 1), "");
            if (step == Step::player)
                item.label.assign(names[i].view());
            else if (step == Step::style)
                item.label.assign(wire_style_name(race_styles[i]));
            else if (tracks[i])
                item.label.format("Bonus %u", tracks[i]);
            else
                item.label.assign("Main track");
        }
        if (available() <= page_size) return;
        auto &more = content.add(9, "More");
        more.ink = MenuItem::Ink::quiet;
        more.detail.format("%zu/%zu", page + 1, (available() + page_size - 1) / page_size);
    }

    bool key(std::string_view code, bool down, bool repeat) {
        if (step == Step::closed || !down || repeat || code.size() != 6 || !code.starts_with("Digit")) return false;
        const unsigned pick = unsigned(code.back() - '0');
        if (!pick) {
            step = Step::closed;
            return true;
        }
        const size_t available = this->available();
        if (pick == 9 && available > page_size) {
            page = (page + 1) % ((available + page_size - 1) / page_size);
            return true;
        }
        const size_t index = page * page_size + pick - 1;
        if (index >= available || pick > page_size) return true;
        if (step == Step::player) {
            opponent = slots[index];
            opponent_name = names[index];
            step = track_count > 1 ? Step::track : Step::style;
            page = 0;
        } else if (step == Step::track) {
            track = tracks[index];
            step = Step::style;
            page = 0;
            if (track) {
                command.format("/race #%u autohop %u", opponent, track);
                step = Step::closed;
            }
        } else {
            const auto style = race_styles[index];
            command.format("/race #%u %.*s %u", opponent, int(style.size()), style.data(), track);
            step = Step::closed;
        }
        return true;
    }
};

class RoomModes {
    using J = nlohmann::json;
    uint64_t generation_ = 0;
    std::string room_, prepared_, went_;
    std::optional<J> race_;
    bool closed_ = false, pending_go_ = false;
    RaceDisplay display_;
    RoomRaceModes room_race_;
    double clock_offset_ = 0, result_until_ = 0, go_until_ = 0;

    static bool number(const J &j) { return j.is_number() && std::isfinite(j.get<double>()); }

    static bool valid(const J &r) {
        if (!r.is_object() || !r.contains("id") || !r["id"].is_string()
            || r["id"].get_ref<const std::string &>().size() > 128 || !r.contains("state") || !r["state"].is_string())
            return false;
        static const std::set<std::string> states = {"challenge", "countdown", "live", "settling", "over"};
        if (!states.contains(r["state"].get<std::string>()) || !r.contains("map") || !r["map"].is_string()
            || !r.contains("style") || !r["style"].is_string() || !wire_style(r["style"].get<std::string>())
            || !r.contains("track")
            || (!r["track"].is_number_unsigned() && !(r["track"].is_number_integer() && r["track"].get<int64_t>() >= 0))
            || r["track"].get<uint64_t>() > 64)
            return false;
        for (const char *key : {"a", "b"})
            if (!r.contains(key) || !r[key].is_object() || !r[key].contains("name") || !r[key]["name"].is_string())
                return false;
        if (!r.contains("you") || !r["you"].is_string() || (r["you"] != "a" && r["you"] != "b")) return false;
        for (const char *key : {"expiresAt", "goAt", "endsAt"})
            if (!r.contains(key) || (!r[key].is_null() && !number(r[key]))) return false;
        return true;
    }

    static std::string time(double seconds) {
        if (!std::isfinite(seconds) || seconds < 0) return "—";
        const auto ms = uint64_t(std::min(seconds, 1e9) * 1000 + .5);
        std::ostringstream out;
        out << std::setfill('0') << std::setw(2) << ms / 60000 << ':' << std::setw(2) << (ms / 1000) % 60 << '.'
            << std::setw(3) << ms % 1000;
        return out.str();
    }

    double local(const char *key, double fallback) const {
        const auto &value = race_->at(key);
        return value.is_null() ? fallback : value.get<double>() - clock_offset_;
    }

    const J &opponent() const { return race_->at(race_->at("you") == "a" ? "b" : "a"); }

    static std::string side_time(const J &side) {
        if (side.contains("finish") && side["finish"].is_object()) {
            const auto &finish = side["finish"];
            if (finish.contains("real") && number(finish["real"])) {
                std::string text = time(finish["real"].get<double>());
                const auto status = json_value(finish, "status", std::string());
                if (status == "verifying")
                    text += " (checking)";
                else if (status == "rejected")
                    text += " (rejected)";
                return text;
            }
        }
        if (side.contains("out") && side["out"].is_string()) return side["out"] == "forfeit" ? "forfeited" : "left";
        return "no finish";
    }

    RoomModeAction restart(bool spectating) {
        RoomModeAction action;
        action.restart = true;
        action.stop_spectating = spectating;
        action.track = race_->at("track").get<uint32_t>();
        // A style this build can't play keeps your own; the room won't count that run for the race.
        const auto style = race_->at("style").get<std::string>();
        if (!action.track && wire_style_playable(style)) action.style = style;
        return action;
    }

    RoomModeAction prepare(const std::string &map, bool spectating) {
        if (!race_ || race_->at("map") != map) return {};
        const auto id = race_->at("id").get<std::string>(), state = race_->at("state").get<std::string>();
        if (state == "countdown" && prepared_ != id) {
            prepared_ = id;
            return restart(spectating);
        }
        return {};
    }

    RoomModeAction apply(const J &next, const std::string &map, bool spectating, double now) {
        if (next.is_null()) {
            reset_race();
            return {};
        }
        if (!valid(next)) return {};
        const auto id = next.at("id").get<std::string>(), state = next.at("state").get<std::string>();
        const bool from_countdown = race_ && race_->at("id") == id && race_->at("state") == "countdown";
        if (!race_ || race_->at("id") != id) {
            prepared_.clear();
            went_.clear();
            pending_go_ = false;
            go_until_ = 0;
        }
        race_ = next;
        refresh_display(now);
        if (state == "over") {
            pending_go_ = false;
            go_until_ = 0;
            // Declined/expired challenges never started and have no race result.
            if (next.at("goAt").is_null())
                reset_race();
            else
                result_until_ = now + 8000;
            return {};
        }
        if (state == "countdown") return prepare(map, spectating);
        if (state == "live" && went_ != id) {
            if (from_countdown || pending_go_) {
                if (next.at("map") != map) {
                    pending_go_ = true;
                    return {};
                }
                pending_go_ = false;
                went_ = id;
                go_until_ = now + 650;
                return restart(spectating);
            }
            // A mid-race reconnect gets the live state, not another GO/reset.
            went_ = id;
        }
        return {};
    }

    void refresh_display(double now) {
        const auto state = race_->at("state").get<std::string>();
        using State = RaceDisplay::State;
        display_.state = state == "challenge"   ? State::challenge
                         : state == "countdown" ? State::countdown
                         : state == "live"      ? State::live
                         : state == "settling"  ? State::settling
                                                : State::over;
        display_.opponent.assign(opponent().at("name").get<std::string>());
        const auto style = race_->at("style").get<std::string>();
        display_.board.assign(wire_style_name(style));
        display_.timer_speed = style_speed(style);
        display_.playable = race_->at("track").get<unsigned>() || wire_style_playable(style);
        if (race_->at("track").get<unsigned>()) display_.board.format("Bonus %u", race_->at("track").get<unsigned>());
        display_.recipient = race_->at("you") == "b";
        display_.deadline = local("expiresAt", now);
        display_.go_at = local("goAt", now);
        display_.result_until = now + 8000;
        display_.map.assign(race_->at("map").get<std::string>());
        const auto &me = race_->at(race_->at("you") == "a" ? "a" : "b");
        const auto &them = opponent();
        const auto finished = [](const J &side) {
            return side.contains("finish") && side["finish"].is_object() && side["finish"].contains("real")
                   && number(side["finish"]["real"]);
        };
        const auto out = [](const J &side) {
            return side.contains("out") && side["out"].is_string();
        };
        display_.mine.assign(finished(me) ? side_time(me) : "");
        display_.theirs.assign(finished(them) || out(them) ? side_time(them) : "");
        display_.opponent_slot.reset();
        if (them.contains("slot") && them["slot"].is_number_unsigned() && them["slot"].get<uint64_t>() < 256)
            display_.opponent_slot = them["slot"].get<unsigned>();
        if (display_.state == State::over) {
            const auto winner = json_value(*race_, "winner", J(nullptr));
            const auto outcome = json_value(*race_, "outcome", std::string());
            const auto name = them.at("name").get<std::string>();
            const auto real = [&](const J &side) {
                return finished(side) ? side["finish"]["real"].get<double>() : INFINITY;
            };
            const auto result_time = [&](const J &side) {
                return finished(side)                          ? time(side["finish"]["real"].get<double>())
                       : out(side) && side["out"] == "forfeit" ? std::string("forfeited")
                       : out(side)                             ? std::string("left")
                                                               : std::string("no finish");
            };
            display_.won = winner == race_->at("you");
            const bool me_first = display_.won || (!winner.is_string() && real(me) <= real(them));
            display_.top_name.assign(me_first ? std::string("you") : name);
            display_.top_time.assign(result_time(me_first ? me : them));
            display_.second_name.assign(me_first ? name : std::string("you"));
            display_.second_time.assign(result_time(me_first ? them : me));
            display_.result.assign(
                    display_.won           ? "You won"
                    : winner.is_string()   ? name + " won"
                    : outcome == "draw"    ? "Draw"
                    : outcome == "timeout" ? "Nobody finished"
                                           : "Race over"
            );
        }
    }

    void reset_race() {
        display_ = {};
        race_.reset();
        prepared_.clear();
        went_.clear();
        pending_go_ = false;
        result_until_ = go_until_ = 0;
    }

public:
    const RaceDisplay &display() const { return display_; }

    const RoomRaceDisplay &room_race_display() const { return room_race_.display(); }

    bool room_race_tick(double now) { return room_race_.refresh(now); }

    bool challenge_key(std::string_view code, bool down, bool repeat) const {
        return down && !repeat && display_.state == RaceDisplay::State::challenge && display_.recipient
               && ((code == "Digit1" && display_.playable) || code == "Digit2");
    }

    // Preserve the highest observed room generation when the host leaves a map.
    void close(uint64_t generation) {
        generation_ = std::max(generation_, generation);
        reset_race();
        room_race_.clear();
        room_.clear();
        closed_ = true;
        clock_offset_ = 0;
    }

    RoomModeAction event(const J &envelope, const std::string &map, bool spectating, double now_epoch_ms) {
        if (!envelope.is_object() || !envelope.contains("generation")
            || (!envelope["generation"].is_number_unsigned()
                && !(envelope["generation"].is_number_integer() && envelope["generation"].get<int64_t>() >= 0))
            || !envelope.contains("id") || !envelope["id"].is_string() || !envelope.contains("event")
            || !envelope["event"].is_object())
            return {};
        const auto generation = envelope["generation"].get<uint64_t>();
        const auto id = envelope["id"].get<std::string>();
        if (generation < generation_ || (generation == generation_ && ((closed_) || (!room_.empty() && room_ != id))))
            return {};
        if (generation > generation_) {
            reset_race();
            room_race_.clear();
            room_.clear();
            closed_ = false;
            clock_offset_ = 0;
            generation_ = generation;
        }
        room_ = id;
        const auto &e = envelope["event"];
        const auto type = json_value(e, "t", std::string());
        if (e.contains("nativeClockOffsetMs") && number(e["nativeClockOffsetMs"]))
            clock_offset_ = e["nativeClockOffsetMs"].get<double>();
        if (type == "nativeLeave") {
            reset_race();
            room_race_.clear();
            room_.clear();
            closed_ = true;
            return {};
        }
        if (type == "nativeStatus" && json_value(e, "status", std::string()) == "closed") {
            reset_race();
            room_race_.clear();
            return {};
        }
        if (type == "nativeMap" || type == "map") {
            reset_race();
            room_race_.clear();
            return {};
        }
        if (type == "welcome") {
            auto action = apply(json_value(e, "race", J(nullptr)), map, spectating, now_epoch_ms);
            auto room_action = room_race_.apply(
                    json_value(e, "roomRace", J(nullptr)), map, spectating, now_epoch_ms, clock_offset_, true
            );
            if (room_action.restart || room_action.room_race_finish || room_action.room_race_over) return room_action;
            return action;
        }
        if (type == "roomRace" && e.contains("race"))
            return room_race_.apply(e.at("race"), map, spectating, now_epoch_ms, clock_offset_);
        if (type == "race" && e.contains("race")) return apply(e.at("race"), map, spectating, now_epoch_ms);
        return {};
    }

    RoomModeAction map_loaded(const std::string &map, bool spectating, double now_epoch_ms) {
        const auto action = room_race_.map_loaded(map, spectating, now_epoch_ms);
        if (action.restart) return action;
        if (race_ && pending_go_ && race_->at("state") == "live" && race_->at("map") == map) {
            pending_go_ = false;
            went_ = race_->at("id").get<std::string>();
            go_until_ = now_epoch_ms + 650;
            return restart(spectating);
        }
        return prepare(map, spectating);
    }

    bool frozen() const {
        return room_race_.frozen() || (race_ && race_->at("state") == "countdown" && race_->at("id") == prepared_);
    }

    bool has_race() const { return race_.has_value() || room_race_.participating(); }

    std::string notice(double now_epoch_ms) const {
        if (!race_) return {};
        const auto state = race_->at("state").get<std::string>(),
                   opponent_name = opponent().at("name").get<std::string>();
        if (state == "challenge")
            return race_->at("you") == "b"
                           ? "Race challenge from " + opponent_name + " — open Room to accept or decline"
                           : "Challenge sent to " + opponent_name;
        if (state == "countdown") {
            const auto left = std::max(0., std::ceil((local("goAt", now_epoch_ms) - now_epoch_ms) / 1000));
            return "Race vs " + opponent_name + " · "
                   + (left > 0 ? std::to_string(int(std::min(left, 999.))) : "Waiting for GO");
        }
        if (state == "over") {
            if (now_epoch_ms > result_until_) return {};
            const auto winner = json_value(*race_, "winner", J(nullptr));
            const auto outcome = json_value(*race_, "outcome", std::string());
            const auto verdict = winner == race_->at("you") ? "You won"
                                 : winner.is_string()       ? opponent_name + " won"
                                 : outcome == "draw"        ? "Draw"
                                 : outcome == "timeout"     ? "Nobody finished"
                                                            : "Race over";
            const auto &me = race_->at(race_->at("you") == "a" ? "a" : "b");
            return verdict + " · you " + side_time(me) + " · " + opponent_name + " " + side_time(opponent());
        }
        if (now_epoch_ms < go_until_) return "GO — race vs " + opponent_name;
        if (state == "settling") return "Race vs " + opponent_name + " · checking server results";
        const double deadline = local("endsAt", INFINITY);
        if (now_epoch_ms >= deadline) return "Race vs " + opponent_name + " · waiting for server result";
        return "Race vs " + opponent_name + " · "
               + time(std::max(0., (now_epoch_ms - local("goAt", now_epoch_ms)) / 1000));
    }
};

template <class Script, class Menu>
bool handle_race_key(
        std::string_view code,
        bool down,
        bool repeat,
        const RoomModes &modes,
        RacePicker &picker,
        Script &script,
        Menu *menu,
        bool ready
) {
    if (modes.challenge_key(code, down, repeat)) {
        script.open(
                menu,
                ready,
                code == "Digit1" ? "window.bunnyhopNativeMenu?.onRoomCommand?.({t:'chat',text:'/accept'})"
                                 : "window.bunnyhopNativeMenu?.onRoomCommand?.({t:'chat',text:'/decline'})"
        );
        return true;
    }
    if (!picker.key(code, down, repeat)) return false;
    if (!picker.command.empty()) {
        script.open(
                menu,
                ready,
                "window.bunnyhopNativeMenu?.onRoomCommand?.("
                        + nlohmann::json({{"t", "chat"}, {"text", std::string(picker.command.view())}}).dump() + ")"
        );
        picker.command.assign("");
    }
    return true;
}
}  // namespace native
