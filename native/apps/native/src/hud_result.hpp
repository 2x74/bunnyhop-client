#pragma once
#include "hud_geometry.hpp"
#include "hud_scoreboard.hpp"
#include "hud_text.hpp"
#include "medal_moment.hpp"
#include "name_tags.hpp"
#include "tick_pacer.hpp"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

// The end of a run (web hud/result.ts): the HUD's timer becomes the result, a new medal lands under it at once from
// what the game knows, and the place, the points and the XP come once the server has checked the run. This is what the
// card knows and when each thing happens; result_view.hpp draws it, result_pops.hpp tells the rest of what a run
// earned. Every moment is on the HUD's clock, in seconds.
namespace native {

// A map's medal times in the style being played, and the medal you hold there (ui/map-medals.ts).
struct MapMedals {
    MedalTimes times;
    Medal mine = Medal::none;
};

// The last map and style the menu page sent the medals of.
class KnownMedals {
public:
    void receive(const nlohmann::json &message) {
        map_ = json_text(message, "map", 128);
        style_ = json_text(message, "style", 32);
        medals_.reset();
        const auto times = message.find("times");
        if (times == message.end() || !times->is_array() || times->size() != medal_ids.size()) return;
        MapMedals medals;
        for (size_t i = 0; i < medal_ids.size(); ++i)
            if ((*times)[i].is_number_unsigned()) medals.times.ms[i] = (*times)[i].get<uint32_t>();
        medals.mine = medal_named(json_text(message, "mine"));
        medals_ = medals;
    }

    // None on a bonus: medals are for the main course.
    std::optional<MapMedals> of(std::string_view map, std::string_view style, uint32_t track) const {
        return track == 0 && map == map_ && style == style_ ? medals_ : std::nullopt;
    }

private:
    std::string map_;
    std::string style_;
    std::optional<MapMedals> medals_;
};

struct ResultRun {
    uint64_t attempt = 0;
    double seconds = 0;
    // Your best before it, and the record as it was known at the finish.
    std::optional<double> best;
    std::optional<double> record;
    // It goes to the server: not practice, not a finish that is too short.
    bool counts = false;
    // Slow-Mo's and TAS's: the best time on its board is a place, never a world record (room_styles.hpp fun_style).
    bool fun = false;
    bool tool_strafed = false;
    std::optional<MapMedals> medals;
    unsigned jumps = 0;
    unsigned strafes = 0;
    float sync = 0;
    // On this map so far, this run included; 0: not known.
    unsigned attempts = 0;
    double played_seconds = 0;
    // Where the HUD drew its timer, in pixels: the time flies from there. Without a size it just lands.
    HudRect timer = {};
};

// What to press now (web hud/result.ts setNext): go again, with who is just ahead when that's known, and the next map.
struct ResultNext {
    bool offered = false;
    // The map Enter goes to; emptied once Enter was pressed. Its name stays.
    HudLabel<96> map;
    HudLabel<96> name;
    HudLabel<16> tier;
    NameColor tier_color = {.72f, .69f, .64f, 1};
    HudLabel<112> behind;
};

// Why a run isn't on the board, in the server's or the run service's own words (ui/run-service.ts), short enough for
// the card and a toast.
inline std::string unranked_line(std::string_view status, const nlohmann::json &message) {
    constexpr unsigned longest_columns = 110;
    auto reason = json_text(message, "message", 400);
    // The first sentence says why; what follows is where the replay is and when it is sent again.
    if (const auto end = reason.find(". "); end != std::string::npos) reason.resize(end);
    while (reason.ends_with('.'))
        reason.pop_back();
    if (status == "rejected") {
        const bool checked = !json_text(message, "id").empty();
        if (reason.empty()) return checked ? "Not accepted: the replay didn't check out." : "Not submitted.";
        reason = (checked ? "Not accepted: " : "Not submitted: ") + reason;
    } else if (reason.empty())
        return status == "kept" ? "Saved on this device." : "Couldn't submit. Saved on this device.";
    auto shown = text_prefix(reason, longest_columns);
    shown += shown.size() < reason.size() ? "…" : ".";
    return json_flag(message, "sendsLater") ? shown + " It uploads by itself later." : shown;
}

namespace result_times {
// The digits lock in three groups, a tick each.
inline constexpr std::array<double, 3> locks = {.11, .195, .28};
inline constexpr double delta = .32, card = .34, word = .43, note = .52, hint = 2;
// How long after a word starts to stamp it touches.
inline constexpr double stamp_touches = .045;
// After the numbers may come: the place stamps, a top-10 one rings, the points and the XP count up.
inline constexpr double rank = .08, ring = .3, count = .2, count_lasts = .7;
// The popups wait this long after the numbers, after a record's, and when the server says nothing.
inline constexpr double pops = 1.5, pops_after_record = 2.6, pops_anyway = 5;
// A record without a medal stamps the time, then the words.
inline constexpr double slam_word = .14;
// A medal that only comes with the verdict starts this soon after it.
inline constexpr double late_medal = .12;
}  // namespace result_times

class HudResult {
public:
    enum class Tone : uint8_t { quiet, waiting, checking, bad };

    static constexpr double never = MedalMoment::never;

    ResultNext next;
    // The Daily Challenge's line of a verified run (ui/daily-native.ts): its place, or why it didn't count.
    HudLabel<128> daily_line;
    HudLabel<16> restart_key;

    uint64_t generation() const { return run_.attempt; }

    const ResultRun &run() const { return run_; }

    double started() const { return started_; }

    std::optional<double> delta() const { return delta_; }

    const MedalMoment &medal() const { return medal_; }

    bool personal_best() const { return personal_best_ && !rejected_; }

    bool rejected() const { return rejected_; }

    bool too_short() const { return too_short_; }

    // Reduced motion: everything is there at once.
    bool still() const { return still_; }

    // Faster than the record known at the finish, and the server hasn't said yet.
    bool may_be_record() const { return may_be_record_; }

    // The confirmed record shows on the time from here on: as the crown lands, or at once without a medal.
    double record_from() const { return medal_.shown() ? medal_.crown_lands() : slams_at_; }

    double word_from() const { return word_from_; }

    // The place, the points and the XP take over from the status line.
    double numbers_from() const { return numbers_from_; }

    std::string_view status() const { return status_.view(); }

    Tone tone() const { return tone_; }

    unsigned rank() const { return rank_; }

    // Where the run moved you up from, or 0.
    unsigned rank_before() const { return rank_before_; }

    unsigned rank_of() const { return rank_of_; }

    unsigned points() const { return points_; }

    unsigned xp() const { return xp_; }

    // Up until the next attempt, as on the website: reset() takes it down.
    bool visible(double now) const { return started_ > -100 && now >= started_; }

    // Everything goes at once, sounds too.
    void reset() {
        if (started_ <= -100) return;
        started_ = -100;
        next = {};
        medal_.stop();
        sounds_.cut_all();
        pops_from_ = never;
    }

    // The hint and the key box name the restart bind; neither shows when it is unbound.
    void restart_bind(std::string_view code) {
        if (code.starts_with("Key"))
            code.remove_prefix(3);
        else if (code.starts_with("Digit"))
            code.remove_prefix(5);
        restart_key.assign(code.starts_with("Numpad") ? "Num " + std::string(code.substr(6)) : std::string(code));
    }

    void finish(const ResultRun &run, double now, bool still) {
        if (run_.attempt == run.attempt && started_ > -100) return;
        clear();
        run_ = run;
        started_ = now;
        still_ = still;
        if (run.best) delta_ = (std::round(run.seconds * 1000) - std::round(*run.best * 1000)) / 1000;
        personal_best_ = run.counts && (!delta_ || *delta_ < 0);
        may_be_record_ = personal_best_ && run.record && !run.fun && milliseconds(run.seconds) < milliseconds(*run.record);
        say(run.counts ? "Submitting…" : "Not submitted.", run.counts ? Tone::waiting : Tone::quiet);
        pops_from_ = now + result_times::pops_anyway;
        const auto medal = run.counts ? medal_result() : std::nullopt;
        play_finish(medal);
        if (personal_best_) stamp_word(now + result_times::word);
        if (medal) medal_.show(*medal, now, medal_times::lead / 1000., still, sounds_);
    }

    // A finish under the leaderboard's minimum length (run_length.hpp): no PB, no upload, the reason on the card.
    void too_short(std::string_view line) {
        too_short_ = true;
        delta_.reset();
        refuse(line, started_);
    }

    // Nothing could be submitted: the replay itself failed. Without this the card would say "Submitting…" for good.
    void failed(std::string_view line, double now) { refuse(line, now); }

    // The card takes the answers for the run it shows, also once the next attempt is on.
    bool shows(const nlohmann::json &message) const {
        return message.value("generation", ~uint64_t(0)) == run_.attempt && started_ > -100;
    }

    // What the menu says a run earned and where to go next.
    void message(std::string_view type, const nlohmann::json &message, double now) {
        if (!shows(message)) return;
        if (type == "runEarned") {
            points_ = message.value("points", 0u);
            xp_ = message.value("xp", 0u);
            counts_from_ = std::max(now, numbers_from_ == never ? now : numbers_from_) + result_times::count;
        } else if (type == "runNext") {
            next = {};
            next.offered = true;
            next.map.assign(json_text(message, "map", 95));
            next.name = next.map;
            next.tier.assign(json_text(message, "tier", 15));
            next.tier_color = name_color(json_text(message, "tierColor"), next.tier_color);
            next.behind.assign(json_text(message, "behind", 111));
        }
    }

    // Enter on the card: to the next map, once.
    bool press_next(std::string_view code, double now) {
        if (!visible(now) || next.map.empty() || (code != "Enter" && code != "NumpadEnter")) return false;
        next.map.assign("");
        return true;
    }

    void service(const nlohmann::json &message, double now) {
        if (!shows(message)) return;
        const auto status = json_text(message, "status");
        if (status == "rejected")
            refuse(unranked_line(status, message), now);
        else if (status == "error" || status == "kept") {
            may_be_record_ = false;
            say(unranked_line(status, message), status == "error" ? Tone::bad : Tone::quiet);
        } else if (status == "verified")
            verified(message, now);
        else if (status == "checking")
            wait("Submitting…");
        else if (status == "uploading")
            wait(json_flag(message, "held") ? "No connection. This run counts once it uploads." : "Verifying replay…");
        else if (status == "pending")
            wait("Waiting for verification…");
    }

    // Plays the sounds that are due and ticks along with the numbers that count up.
    template <class Play>
    void tick(double now, Play &&play) {
        sounds_.tick(now, play);
        if (!visible(now) || still_ || (!points_ && !xp_)) return;
        const unsigned shown = points_shown(now) + xp_shown(now);
        if (shown == counted_) return;
        counted_ = shown;
        if (const auto rate = pacer_.next(now)) play("count_tick", 1.f, *rate);
    }

    ResultSounds::Cut take_cut() { return sounds_.take_cut(); }

    unsigned points_shown(double now) const { return counted(points_, now); }

    unsigned xp_shown(double now) const { return counted(xp_, now); }

    // How long the music stays down for it.
    double music_down_seconds() const {
        constexpr double plain = 1.2, best = 2.5, medal = 3;
        if (medal_.shown() && medal_.plan().kind == MedalKind::fresh) return medal;
        return personal_best_ ? best : plain;
    }

    // From here on the popups in the corner may tell the rest.
    double pops_from() const { return pops_from_; }

private:
    ResultRun run_;
    double started_ = -100;
    bool still_ = false;
    std::optional<double> delta_;
    bool personal_best_ = false;
    bool may_be_record_ = false;
    bool rejected_ = false;
    bool too_short_ = false;
    bool verified_ = false;
    MedalMoment medal_;
    ResultSounds sounds_;
    HudLabel<160> status_;
    Tone tone_ = Tone::quiet;
    double word_from_ = never;
    double numbers_from_ = never;
    double counts_from_ = never;
    double slams_at_ = never;
    double pops_from_ = never;
    unsigned rank_ = 0;
    unsigned rank_before_ = 0;
    unsigned rank_of_ = 0;
    unsigned points_ = 0;
    unsigned xp_ = 0;
    unsigned counted_ = 0;
    TickPacer pacer_;

    static uint32_t milliseconds(double seconds) { return uint32_t(std::lround(seconds * 1000)); }

    void clear() {
        const auto key = restart_key;
        *this = {};
        restart_key = key;
    }

    void say(std::string_view text, Tone tone) {
        status_.assign(text);
        tone_ = tone;
    }

    // With a medal the status line has the news that a gold time has without one.
    void wait(std::string_view text) {
        if (verified_) return;
        const bool checking = may_be_record_ && medal_.shown();
        say(checking ? "Faster than the world record. Checking it…" : text, checking ? Tone::checking : Tone::waiting);
    }

    std::optional<MedalResult> medal_result() const {
        if (!run_.medals || run_.medals->times == MedalTimes{}) return std::nullopt;
        MedalResult result;
        result.times = run_.medals->times;
        result.ms = milliseconds(run_.seconds);
        if (run_.best) result.best = milliseconds(*run_.best);
        if (run_.record) result.record = milliseconds(*run_.record);
        result.before = run_.medals->mine;
        if (result.best) result.before = std::max(result.before, medal_for(*result.best, result.times));
        result.now = std::max(result.before, medal_for(result.ms, result.times));
        return result;
    }

    void play_finish(const std::optional<MedalResult> &medal) {
        // A best that brings no new medal is softer on a map with medals, so that a Bronze is more than that.
        constexpr float best_beside_medals = .45f;
        const bool fresh = medal && medal->now > medal->before;
        if (personal_best_ && !fresh)
            sounds_.add("finish_pb", started_, medal ? best_beside_medals : 1);
        else
            sounds_.add("finish", started_);
        constexpr float rate_step = .12f;
        if (still_) {
            sounds_.add("count_tick", started_, 1, 1 + rate_step);
            return;
        }
        // Seconds, then milliseconds; minutes before them on a longer run.
        constexpr uint32_t minute = 60'000;
        const size_t groups = result_times::locks.size() - (milliseconds(run_.seconds) < minute ? 1 : 0);
        for (size_t i = 0; i < groups; ++i)
            sounds_.add("count_tick", started_ + result_times::locks[i], 1, 1 + rate_step * float(i));
    }

    void stamp_word(double at) {
        word_from_ = at;
        sounds_.add("stamp", at + (still_ ? 0 : result_times::stamp_touches));
    }

    void refuse(std::string_view line, double now) {
        rejected_ = true;
        may_be_record_ = false;
        say(line, Tone::bad);
        medal_.refuse(now, sounds_);
        pops_from_ = now;
    }

    void verified(const nlohmann::json &message, double now) {
        if (message.contains("daily")) daily_line.assign(json_text(message, "daily", 127));
        if (verified_) return;
        verified_ = true;
        rank_ = message.value("rank", 0u);
        rank_of_ = message.value("rankOf", 0u);
        // A PB that moved up the board (web hud/rank-change.ts).
        const auto before = message.value("prevRank", 0u);
        rank_before_ = rank_ && before > rank_ ? before : 0;
        const auto event = json_text(message, "announcer");
        const bool record = !run_.fun && (event == "wr" || (event.empty() && rank_ == 1 && personal_best_));
        if (!personal_best_ && (record || event == "pb" || json_flag(message, "pb"))) {
            personal_best_ = true;
            stamp_word(now);
        }
        read_medal(message, now);
        double pops_after = result_times::pops;
        if (record) {
            confirm_record(now);
            pops_after = result_times::pops_after_record;
        } else
            may_be_record_ = false;
        numbers_from_ = std::max(now, medal_.shown() ? medal_.numbers() : now);
        if (counts_from_ != never) counts_from_ = std::max(counts_from_, numbers_from_ + result_times::count);
        pops_from_ = numbers_from_ + pops_after;
        if (rank_) {
            const double touches = still_ ? 0 : result_times::stamp_touches;
            sounds_.add("stamp", numbers_from_ + result_times::rank + touches);
        }
    }

    // The verdict has its own reading of the medal; it's right where the two differ.
    void read_medal(const nlohmann::json &message, double now) {
        const auto medal = message.find("medal");
        if (medal == message.end() || !medal->is_object() || too_short_) return;
        MapMedals read;
        for (const auto id : medal_ids)
            if (const auto time = medal->find(medal_keys[medal_index(id)]);
                time != medal->end() && time->is_number_unsigned())
                read.times.ms[medal_index(id)] = time->get<uint32_t>();
        const Medal before = medal_named(json_text(*medal, "before")), held = medal_named(json_text(*medal, "now"));
        if (medal_.shown()) {
            medal_.verdict(read.times, before, held, now, sounds_);
            return;
        }
        run_.medals = read;
        if (auto result = medal_result()) {
            result->before = before;
            result->now = held;
            medal_.show(*result, now, result_times::late_medal, still_, sounds_);
        }
    }

    void confirm_record(double now) {
        double tune_at = now;
        if (medal_.shown())
            tune_at = medal_.record(now, sounds_);
        else {
            slams_at_ = now;
            may_be_record_ = false;
            if (!still_) {
                sounds_.add("stamp", now + result_times::stamp_touches);
                stamp_word(now + result_times::slam_word);
            }
        }
        sounds_.add("finish_wr", tune_at);
    }

    unsigned counted(unsigned total, double now) const {
        if (counts_from_ == never || !total) return 0;
        const double time = still_ ? 1 : (now - counts_from_) / result_times::count_lasts;
        if (time >= 1) return total;
        return unsigned(std::lround(total * (1 - std::pow(1 - std::max(0., time), 4))));
    }
};

// What the menu is told when Enter was pressed on the card (ui/main.ts).
inline constexpr const char *result_next_script = "window.bunnyhopNativeMenu?.onResultNext?.()";

// A run that isn't on the card any more would otherwise miss the board without a word.
inline std::optional<std::string> earlier_run_toast(const HudResult &card, const nlohmann::json &message, double now) {
    const auto status = json_text(message, "status");
    if (status != "rejected" && status != "error" && status != "kept") return std::nullopt;
    if (card.shows(message) && card.visible(now)) return std::nullopt;
    return "Earlier run. " + unranked_line(status, message);
}

}  // namespace native
