#pragma once
#include "band_view.hpp"
#include "race_content.hpp"
#include "room_mode_action.hpp"
#include "room_styles.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>
#include <optional>
#include <string>

namespace native {
// What a racer sees (web net/race.ts, research/ROOM-RACE.md "What racers see"). Observers see nothing: they read chat.
struct RoomRaceDisplay {
    bool visible = false, countdown = false, entered = false, joining = false, live = false, over = false;
    double go_at = 0, join_until = 0, until = 0, go_until = 0, finish_until = 0, over_at = 0;
    unsigned place = 0;
    size_t racers = 0, finished = 0;
    // Settling, or no GO time yet: the clock reads "checking".
    bool checking = false;
    // The countdown banner's second line: "2 racers, Bonus 1".
    HudLabel<96> board;
    // Your place as it came in ("2nd") and your race time under it; the live line says them too.
    HudLabel<16> place_label;
    HudLabel<48> place_time;
    // The live line's own part when you have no place: "forfeited", "left", "time limit" or "checking".
    HudLabel<32> mine;
    // The standings: place order, DNFs last, four rows and yours.
    std::array<RaceStanding, 5> rows;
    size_t row_count = 0;
    HudLabel<64> verdict;
    bool won = false;
};

inline void race_ordinal(HudLabel<16> &out, unsigned n) {
    const unsigned tens = n % 100, ones = n % 10;
    const char *suffix = tens >= 11 && tens <= 13 ? "th"
                         : ones == 1              ? "st"
                         : ones == 2              ? "nd"
                         : ones == 3              ? "rd"
                                                  : "th";
    out.format("%u%s", n, suffix);
}

inline std::string_view race_dnf_text(std::string_view dnf) {
    return dnf == "forfeit" ? "forfeited" : dnf == "left" ? "left" : "time limit";
}

// The menu transports views; the host owns the hold, reset and GO effects, even
// when its page is hidden. No local deadline can release a racer.
class RoomRaceModes {
    using J = nlohmann::json;
    std::optional<J> race_;
    std::string prepared_, went_;
    bool pending_go_ = false, frozen_ = false, participating_ = false;
    bool over_ = false;
    double offset_ = 0, result_until_ = 0, go_until_ = 0, finish_until_ = 0;
    int last_second_ = -1;
    RoomRaceDisplay display_;
    static constexpr double result_ms = 8000;
    static constexpr double go_ms = 650;

    static bool number(const J &j) { return j.is_number() && std::isfinite(j.get<double>()) && j.get<double>() >= 0; }

    static bool integer(const J &j, int low, int high) {
        return j.is_number_integer() && j.get<int64_t>() >= low && j.get<int64_t>() <= high;
    }

    static bool valid_racer(const J &p) {
        if (!p.is_object() || !p.contains("name") || !p["name"].is_string()
            || p["name"].get_ref<const std::string &>().size() > 512)
            return false;
        for (const char *key : {"slot", "place", "dnf", "finish", "checking"})
            if (!p.contains(key)) return false;
        return (p["slot"].is_null() || integer(p["slot"], 0, 255))
               && (p["place"].is_null() || integer(p["place"], 1, 64))
               && (p["dnf"].is_null() || p["dnf"] == "forfeit" || p["dnf"] == "left" || p["dnf"] == "timeout")
               && p["checking"].is_boolean()
               && (p["finish"].is_null()
                   || (p["finish"].is_object() && p["finish"].contains("time") && number(p["finish"]["time"])
                       && p["finish"].contains("real") && number(p["finish"]["real"])));
    }

    static bool valid(const J &r) {
        if (!r.is_object()) return false;
        for (const char *key : {"id", "state", "map", "style"})
            if (!r.contains(key) || !r[key].is_string()) return false;
        const auto &id = r["id"].get_ref<const std::string &>();
        const auto state = r["state"].get<std::string>();
        if (id.size() != 10 || id.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789") != std::string::npos
            || (state != "joining" && state != "countdown" && state != "live" && state != "settling" && state != "over")
            || r["style"] == "tas" || !wire_style_playable(r["style"].get<std::string>()) || !r.contains("track")
            || !integer(r["track"], 0, 64) || !r.contains("racers") || !r["racers"].is_array()
            || r["racers"].size() > 64 || !r.contains("you") || !integer(r["you"], -1, int(r["racers"].size()) - 1))
            return false;
        for (const char *key : {"joinUntil", "goAt", "endsAt"})
            if (!r.contains(key) || (!r[key].is_null() && !number(r[key]))) return false;
        if (!number(r["joinUntil"])) return false;
        return std::all_of(r["racers"].begin(), r["racers"].end(), valid_racer);
    }

    const J *me() const {
        if (!race_ || race_->at("you").get<int>() < 0) return nullptr;
        return &race_->at("racers").at(race_->at("you").get<size_t>());
    }

    bool eligible() const {
        const auto *p = me();
        return p && p->at("place").is_null() && p->at("finish").is_null() && p->at("dnf").is_null();
    }

    RoomModeAction restart(bool spectating, bool go) const {
        RoomModeAction action;
        action.restart = action.canonical_start = true;
        action.stop_spectating = spectating;
        action.track = race_->at("track").get<uint32_t>();
        if (!action.track) action.style = race_->at("style").get<std::string>();
        action.room_race_go = go;
        return action;
    }

    RoomModeAction prepare(const std::string &map, bool spectating) {
        if (!race_ || !eligible() || race_->at("map") != map) return {};
        const auto id = race_->at("id").get<std::string>();
        if (race_->at("state") == "live" && pending_go_ && went_ != id) {
            pending_go_ = false;
            prepared_ = went_ = id;
            return restart(spectating, true);
        }
        if (race_->at("state") == "countdown" && prepared_ != id) {
            prepared_ = id;
            return restart(spectating, false);
        }
        return {};
    }

    void render(double now) {
        display_ = {};
        const auto *mine = me();
        if (!race_ || !mine) return;
        const auto state = race_->at("state").get<std::string>();
        if (state == "over" && now > result_until_) return;
        const auto &racers = race_->at("racers");
        display_.visible = display_.entered = true;
        display_.joining = state == "joining";
        display_.live = state == "live" || state == "settling";
        display_.over = state == "over";
        display_.checking = state == "settling" || race_->at("goAt").is_null();
        display_.join_until = race_->at("joinUntil").get<double>() - offset_;
        display_.go_until = go_until_;
        display_.finish_until = finish_until_;
        display_.countdown = state == "countdown" && eligible();
        display_.until = display_.over ? result_until_ : INFINITY;
        display_.over_at = display_.over ? result_until_ - result_ms : 0;
        display_.go_at = race_->at("goAt").is_null() ? now : race_->at("goAt").get<double>() - offset_;
        display_.racers = racers.size();
        display_.finished = size_t(std::count_if(racers.begin(), racers.end(), [](const J &p) {
            return !p.at("place").is_null();
        }));
        const auto track = race_->at("track").get<unsigned>();
        HudLabel<48> what;
        if (track)
            what.format("Bonus %u", track);
        else
            what.assign(wire_style_name(race_->at("style").get<std::string>()));
        display_.board.format(
                "%zu %s, %s", display_.racers, display_.racers == 1 ? "racer" : "racers", what.bytes.data()
        );
        if (!mine->at("place").is_null()) {
            display_.place = mine->at("place").get<unsigned>();
            race_ordinal(display_.place_label, display_.place);
            if (!mine->at("finish").is_null())
                format_hud_time(display_.place_time, mine->at("finish").at("real").get<double>());
        } else if (!mine->at("dnf").is_null())
            display_.mine.assign(race_dnf_text(mine->at("dnf").get<std::string>()));
        else if (mine->at("checking").get<bool>())
            display_.mine.assign("checking");
        if (display_.over) standings();
    }

    void standings() {
        const auto &racers = race_->at("racers");
        const size_t you = race_->at("you").get<size_t>();
        std::vector<size_t> order(racers.size());
        for (size_t i = 0; i < order.size(); ++i)
            order[i] = i;
        const auto place = [&](size_t i) {
            const auto &p = racers[i].at("place");
            return p.is_null() ? std::numeric_limits<unsigned>::max() : p.get<unsigned>();
        };
        std::stable_sort(order.begin(), order.end(), [&](size_t a, size_t b) { return place(a) < place(b); });
        constexpr size_t shown_rows = 4;
        std::vector<size_t> shown(order.begin(), order.begin() + std::min(shown_rows, order.size()));
        if (std::find(shown.begin(), shown.end(), you) == shown.end()) shown.push_back(you);
        for (size_t k = 0; k < shown.size(); ++k) {
            const auto &p = racers[shown[k]];
            auto &row = display_.rows[display_.row_count++];
            row.lit = shown[k] == you;
            row.top = k == 0 && !p.at("place").is_null();
            if (!p.at("place").is_null())
                race_ordinal(row.place, p.at("place").get<unsigned>());
            else
                row.place.assign(p.at("dnf").is_null() ? "\xE2\x80\x94" : "DNF");
            row.name.assign(row.lit ? "you" : p.at("name").get_ref<const std::string &>());
            if (!p.at("finish").is_null())
                format_hud_time(row.time, p.at("finish").at("real").get<double>());
            else
                row.time.assign(p.at("dnf").is_null() ? "no finish" : race_dnf_text(p.at("dnf").get<std::string>()));
        }
        display_.won = display_.place == 1;
        if (display_.place) {
            if (display_.won)
                display_.verdict.assign("You won");
            else
                display_.verdict.format("%s of %zu", display_.place_label.bytes.data(), display_.racers);
        } else if (json_value(*race_, "outcome", std::string()) == "cancelled")
            display_.verdict.assign("Race cancelled");
        else if (!display_.finished)
            display_.verdict.assign("Nobody finished");
        else
            display_.verdict.assign("You didn't finish");
    }

public:
    void clear() { *this = {}; }

    bool participating() const { return participating_; }

    bool frozen() const { return frozen_; }

    const RoomRaceDisplay &display() const { return display_; }

    RoomModeAction
    apply(const J &next, const std::string &map, bool spectating, double now, double offset, bool welcome = false) {
        if (next.is_null()) {
            clear();
            return {};
        }
        if (!valid(next)) return {};
        const bool same = race_ && race_->at("id") == next.at("id");
        const bool from_countdown = same && race_->at("state") == "countdown";
        const bool was_over = same && race_->at("state") == "over";
        const bool had_place = same && me() && !me()->at("place").is_null();
        if (!same) clear();
        race_ = next;
        offset_ = offset;
        RoomModeAction effects;
        effects.room_race_finish = me() && !me()->at("place").is_null() && !had_place;
        const auto state = next.at("state").get<std::string>();
        if (state == "over") {
            if (!was_over) result_until_ = now + result_ms;
            effects.room_race_over = me() && !was_over;
            pending_go_ = false;
        } else if (!eligible() || state != "live")
            pending_go_ = false;
        else if (state == "live") {
            // A welcome restores an attempt already in progress, even after a lost countdown socket.
            if (welcome) {
                pending_go_ = false;
                went_ = next.at("id").get<std::string>();
            } else if (from_countdown && went_ != next.at("id").get<std::string>())
                pending_go_ = true;
        }
        auto action = prepare(map, spectating);
        action.room_race_finish = effects.room_race_finish;
        action.room_race_over = effects.room_race_over;
        if (action.room_race_go) go_until_ = now + go_ms;
        if (action.room_race_finish && state != "over") finish_until_ = now + result_ms;
        participating_ = race_ && eligible() && race_->at("state") != "over";
        frozen_ = participating_ && (race_->at("state") == "countdown" || pending_go_);
        over_ = race_ && race_->at("state") == "over";
        render(now);
        return action;
    }

    RoomModeAction map_loaded(const std::string &map, bool spectating, double now) {
        auto action = prepare(map, spectating);
        if (action.room_race_go) go_until_ = now + go_ms;
        participating_ = race_ && eligible() && race_->at("state") != "over";
        frozen_ = participating_ && (race_->at("state") == "countdown" || pending_go_);
        over_ = race_ && race_->at("state") == "over";
        render(now);
        return action;
    }

    // Returns a countdown cue only once per nonzero numeral. Runs on the host frame clock.
    bool refresh(double now) {
        if (over_ && now > result_until_) clear();
        if (!display_.countdown) return false;
        const int seconds = int(std::clamp(std::ceil((display_.go_at - now) / 1000), 0., 999.));
        if (seconds == last_second_) return false;
        last_second_ = seconds;
        return seconds > 0 && seconds <= 3;
    }
};

// "Room race" over the board while the numerals count down, in the room's band.
inline bool fill_room_race_band(BandContent &band, const RoomRaceDisplay &race) {
    if (!race.visible || !race.countdown) return false;
    band.title.assign("Room race");
    band.sub.assign(race.board.view());
    return true;
}

// 3, 2, 1 for a GO at `go_at`: which numeral is up and for how long.
inline void fill_race_numeral(RaceContent &content, double now, double go_at) {
    constexpr double milliseconds_per_second = 1000;
    content.numeral = int(std::clamp(std::ceil((go_at - now) / milliseconds_per_second), 1., 99.));
    content.numeral_age = std::max(0., now - (go_at - content.numeral * milliseconds_per_second));
}

inline void fill_room_race_line(RaceContent &content, const RoomRaceDisplay &race, double now) {
    HudLabel<48> label;
    content.add("Room race");
    if (race.joining) {
        label.format("%zu %s", race.racers, race.racers == 1 ? "racer" : "racers");
        content.add_apart(label.view());
        content.add_apart("starts in ", RaceInk::dim);
        label.format("%d s", int(std::clamp(std::ceil((race.join_until - now) / 1000), 0., 999.)));
        content.add(label.view()).strong = true;
        return;
    }
    if (race.checking)
        content.add_clock("checking");
    else
        content.add_clock((now - race.go_at) / 1000);
    if (race.place) {
        content.add_apart("you ", RaceInk::dim);
        HudLabel<96> mine;
        mine.assign(race.place_label.view());
        if (!race.place_time.empty()) {
            mine.append(" ");
            mine.append(race.place_time.view());
        }
        content.add(mine.view());
    } else if (!race.mine.empty()) {
        content.add_apart("you ", RaceInk::dim);
        content.add(race.mine.view());
    }
    label.format("%zu of %zu finished", race.finished, race.racers);
    content.add_apart(label.view(), RaceInk::dim);
}

// What a racer sees of a room race at `now` (the room's clock, milliseconds).
inline void fill_room_race(RaceContent &content, const RoomRaceDisplay &race, double now) {
    constexpr double go_ms = 650, result_ms = 8000;
    content = {};
    if (!race.visible || now > race.until) return;
    if (race.joining || race.live) fill_room_race_line(content, race, now);
    if (race.countdown)
        fill_race_numeral(content, now, race.go_at);
    else if (race.go_until > 0 && now < race.go_until)
        content.go_age = std::max(0., now - (race.go_until - go_ms));
    if (race.over) content.over_age = std::max(0., now - race.over_at);
    if (race.place && race.finish_until > 0) {
        content.place = race.place_label;
        content.place_time = race.place_time;
        content.place_age = std::max(0., now - (race.finish_until - result_ms));
    }
    if (!race.over) return;
    content.rows = race.rows;
    content.row_count = race.row_count;
    content.verdict.assign(race.verdict.view());
    content.won = race.won;
    content.columns = true;
}
}  // namespace native
