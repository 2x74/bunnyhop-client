// The end of a run as a player sees and hears it: when each thing comes, what a restart cuts off, what the verdict
// changes, and the popups in the corner.
#include "result_pops.hpp"
#include "result_view.hpp"
#include "hud_result_fixture.hpp"
#include "kit_probe.hpp"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <new>

namespace {
size_t allocations = 0;
}  // namespace

void *operator new(size_t size) {
    ++allocations;
    if (void *memory = std::malloc(size ? size : 1)) return memory;
    throw std::bad_alloc();
}

void operator delete(void *memory) noexcept {
    std::free(memory);
}

void operator delete(void *memory, size_t) noexcept {
    std::free(memory);
}

namespace {
using Json = nlohmann::json;
using native::Medal;
using native::MedalPicture;
constexpr double finish_at = 100, never = native::HudResult::never;

struct Heard {
    std::string_view id;
    double at = 0;
    float gain = 1;
};

// A finish on a screen of 1600 by 900 HUD units, with what was heard since.
struct Finish {
    native::KitProbe probe;
    native::HudResult result;
    native::ResultView view;
    std::vector<Heard> heard;
    double now = finish_at;
    bool plain = false;

    explicit Finish(const native::ResultRun &run, bool still = false) {
        heard.reserve(64);
        result.restart_bind("KeyR");
        result.finish(run, now, still);
    }

    void until(double seconds) {
        constexpr double step = .001;
        const auto play = [&](std::string_view id, float gain, float) {
            heard.push_back({id, now - finish_at, gain});
        };
        for (; now < finish_at + seconds; now += step)
            result.tick(now, play);
    }

    void draw() {
        const native::ResultFrame frame{.width = 1600, .height = 900, .now = now, .plain = plain};
        probe.clear();
        native::ResultView::draw_dark(probe, result, frame);
        view.draw(probe, result, frame);
    }

    const Heard *sound(std::string_view id) const {
        for (const auto &one : heard)
            if (one.id == id) return &one;
        return nullptr;
    }

    size_t sounds(std::string_view id) const {
        return size_t(std::count_if(heard.begin(), heard.end(), [&](const Heard &one) { return one.id == id; }));
    }

    bool at(std::string_view id, double seconds) const {
        const auto *one = sound(id);
        return one && std::abs(one->at - seconds) < .003;
    }

    float width(MedalPicture medal) const {
        const auto *picture = probe.picture(medal);
        return picture ? picture->width : 0;
    }
};

using Owner = std::unique_ptr<Finish>;

Owner finished(const native::ResultRun &run, bool still = false) {
    return std::make_unique<Finish>(run, still);
}

native::ResultRun record_run() {
    auto run = native::sample_run();
    run.seconds = 14.106;
    return run;
}

Json record_verdict() {
    auto verdict = native::sample_verdict();
    verdict["announcer"] = "wr";
    verdict["rank"] = 1u;
    return verdict;
}

void test_a_new_medal_lands_with_its_sound() {
    const auto card = finished(native::sample_run());
    const double hit = card->result.medal().hit() - finish_at;
    card->until(.3);
    card->draw();
    assert(card->probe.has("16.731") && !card->probe.has("New PB") && !card->probe.picture_count);
    card->until(.65);
    card->draw();
    assert(card->width(MedalPicture::bronze) > 0 && card->probe.has("New PB"));
    card->until(hit - .01);
    card->draw();
    assert(!card->sound("medal_gold") && !card->probe.shards);
    card->until(hit + .05);
    card->draw();
    // The carrot, its sound, the shards and the rings are one moment.
    assert(card->at("medal_gold", hit) && card->probe.shards && card->probe.rings && card->probe.lights);
    assert(card->width(MedalPicture::gold) > 0 && card->probe.has("New PB") && card->probe.has("16.731"));
    // Silver on the way there has its small sound, the one that lands only the big one.
    assert(card->sound("medal_pass_silver")->at < hit && !card->sound("medal_pass_gold"));
    assert(card->at("finish", 0) && !card->sound("finish_pb") && card->sounds("count_tick") == 2);
    assert(card->at("stamp", .475));
    card->until(6);
    card->draw();
    assert(!card->probe.shards && !card->probe.rings && card->probe.has("Submitting…"));
    assert(card->probe.has("Diamond at ") && card->probe.has("R to go again"));
}

void test_a_restart_cuts_everything() {
    const auto card = finished(native::sample_run());
    card->until(1);
    card->result.reset();
    assert(card->result.take_cut() == native::ResultSounds::Cut::all);
    assert(card->result.take_cut() == native::ResultSounds::Cut::none);
    card->heard.clear();
    card->until(5);
    card->draw();
    assert(card->heard.empty() && !card->probe.texts && !card->probe.picture_count);
    assert(card->result.medal().push(card->now) == 1 && !card->result.visible(card->now));
    // The verdict of a card that is gone brings nothing back.
    card->result.service(native::sample_verdict(), card->now);
    card->until(8);
    assert(card->heard.empty() && !card->result.visible(card->now));
}

void test_the_numbers_come_after_the_medal() {
    const auto card = finished(native::sample_run());
    card->until(.4);
    // Another run's verdict changes nothing.
    card->result.service(native::sample_verdict(9), card->now);
    assert(card->result.numbers_from() == never);
    card->result.service(native::sample_verdict(), card->now);
    card->result.message("runEarned", native::sample_earned(), card->now);
    card->result.message("runNext", native::sample_next(), card->now);
    const double hit = card->result.medal().hit();
    assert(std::abs(card->result.numbers_from() - hit - .28) < 1e-6);
    card->until(hit - finish_at + .1);
    card->draw();
    assert(!card->probe.has("+120") && !card->result.points_shown(card->now));
    card->until(hit - finish_at + .28 + .2 + .35);
    const unsigned halfway = card->result.points_shown(card->now);
    assert(halfway > 60 && halfway < 120);
    card->until(5);
    card->draw();
    for (const auto *text : {"#3", "120", "450", "0.120 s behind Rose, #2", "bhop_easyhop", "T1"})
        assert(card->probe.has(text));
    assert(card->sounds("stamp") == 2 && card->sounds("count_tick") > 4);
    // The next row says what to press, so the line under the card is gone.
    assert(!card->probe.has("to go again"));
    // Enter works once and the map's name stays.
    assert(!card->result.press_next("KeyE", card->now) && card->result.press_next("Enter", card->now));
    assert(!card->result.press_next("Enter", card->now));
    card->draw();
    assert(card->probe.has("bhop_easyhop"));
}

void test_a_record_brings_the_crown() {
    const auto card = finished(record_run());
    card->until(card->result.medal().leaves() - finish_at + .55);
    card->draw();
    assert(card->probe.dim > .3f && card->at("medal_swell", .7));
    card->until(2.4);
    assert(card->sounds("medal_diamond") == 1 && card->result.status() == "Submitting…");
    card->result.service({{"generation", 1}, {"status", "uploading"}}, card->now);
    assert(card->result.status() == "Faster than the world record. Checking it…");
    card->draw();
    assert(!card->probe.dim && !card->probe.has("World record") && !card->width(MedalPicture::crown));
    card->result.service(record_verdict(), card->now);
    const double lands = card->result.medal().crown_lands() - finish_at;
    card->until(lands - .05);
    card->draw();
    assert(!card->probe.has("World record"));
    card->until(lands + .1);
    card->draw();
    assert(card->probe.has("World record") && card->width(MedalPicture::crown) > 0 && card->probe.shards);
    assert(card->at("medal_crown", lands) && card->at("finish_wr", lands - .35));
    // The popups leave the record its time.
    assert(card->result.pops_from() > finish_at + lands + 1);
}

void test_a_record_without_a_medal_is_stamped() {
    auto run = record_run();
    run.medals.reset();
    const auto card = finished(run);
    card->until(1);
    card->draw();
    assert(!card->probe.picture_count && card->at("finish_pb", 0) && card->sound("finish_pb")->gain == 1);
    card->result.service(record_verdict(), card->now);
    card->until(1.4);
    card->draw();
    assert(card->probe.has("World record") && card->at("finish_wr", 1) && card->probe.shards);
}

void test_the_server_is_right_about_the_medal() {
    const auto card = finished(native::sample_run());
    card->until(3);
    auto verdict = native::sample_verdict();
    verdict["medal"] = {
            {"bronze", 22000u}, {"silver", 18500u}, {"gold", 16700u}, {"before", "bronze"}, {"now", "silver"}
    };
    card->result.service(verdict, card->now);
    assert(card->result.medal().held() == Medal::silver);
    card->until(4);
    card->draw();
    // No second hit for it.
    assert(card->sounds("medal_silver") == 0 && card->probe.has("Silver"));
    assert(card->width(MedalPicture::silver) > card->width(MedalPicture::gold));
    // One the page didn't know about comes with the verdict.
    auto unknown = native::sample_run(2);
    unknown.medals.reset();
    const auto late = finished(unknown);
    late->until(1);
    verdict["generation"] = 2;
    late->result.service(verdict, late->now);
    late->until(5);
    assert(late->sounds("medal_silver") == 1);
}

void test_a_refused_run_keeps_the_old_medal() {
    const auto card = finished(native::sample_run());
    card->until(.9);
    card->result.service(
            {{"generation", 1}, {"status", "rejected"}, {"id", "r1"}, {"message", "start zone left at 412 u/s"}},
            card->now
    );
    assert(card->result.take_cut() == native::ResultSounds::Cut::medal);
    card->until(4);
    card->draw();
    assert(!card->sound("medal_gold") && !card->probe.has("New PB"));
    assert(card->width(MedalPicture::bronze) > card->width(MedalPicture::gold));
    assert(card->probe.has("Not accepted: start zone left at 412 u/s."));
}

void test_bests_and_slower_runs_sound_different() {
    auto run = native::sample_run();
    run.medals->mine = Medal::gold;
    const auto beside_medals = finished(run);
    beside_medals->until(4);
    assert(beside_medals->sound("finish_pb")->gain < .5f && !beside_medals->sound("medal_gold"));
    beside_medals->draw();
    assert(!beside_medals->probe.shards && beside_medals->probe.has("New PB"));
    run.best = 17.421;
    run.seconds = 18.2;
    const auto slower = finished(run);
    slower->until(4);
    slower->draw();
    assert(slower->at("finish", 0) && !slower->sound("finish_pb") && !slower->sound("stamp"));
    assert(!slower->probe.has("New PB") && slower->probe.has("+0.779"));
    // Practice: no medal and no word that it was sent.
    run.counts = false;
    run.seconds = 15;
    const auto practice = finished(run);
    practice->until(4);
    practice->draw();
    assert(!practice->probe.picture_count && !practice->probe.has("New PB") && practice->probe.has("Not submitted."));
    const auto short_run = finished(native::sample_run());
    short_run->result.too_short("Under 0.1 s, too short to count");
    short_run->until(4);
    short_run->draw();
    assert(short_run->probe.has("Under 0.1 s, too short to count") && !short_run->probe.has("New PB"));
    assert(!short_run->sound("medal_gold"));
}

void test_reduced_motion_and_potato() {
    const auto still = finished(record_run(), true);
    still->until(.5);
    still->draw();
    assert(still->width(MedalPicture::diamond) > 0 && !still->probe.shards && !still->probe.rings);
    assert(!still->probe.dim && still->sounds("medal_diamond") == 1 && !still->sound("medal_swell"));
    assert(still->result.medal().push(still->result.medal().hit() + .05) == 1);
    const auto count_at_hit = [](bool plain) {
        const auto card = finished(record_run());
        card->plain = plain;
        card->until(card->result.medal().hit() - finish_at + .1);
        card->draw();
        return std::pair{card->probe.shards, card->probe.lights};
    };
    const auto full = count_at_hit(false), plain = count_at_hit(true);
    // The dot on the rail keeps its own small light.
    assert(full.first == 64 && plain.first < 24 && full.second > 1 && plain.second == 1);
}

void test_the_card_fits_and_takes_no_memory() {
    auto run = record_run();
    const auto card = finished(run);
    card->result.service(record_verdict(), card->now);
    card->result.message("runNext", native::sample_next(), card->now);
    card->result.message("runEarned", native::sample_earned(), card->now);
    card->result.daily_line.assign("Daily Challenge: 1st of 40");
    card->draw();
    for (double at = .05; at < 6; at += .05) {
        card->until(at);
        const size_t before = allocations;
        card->draw();
        assert(allocations == before);
    }
    assert(card->probe.has("Daily Challenge: 1st of 40"));
    for (const auto &[width, height] : {std::pair{1280, 720}, std::pair{1920, 1080}, std::pair{2560, 1440}})
        for (const float percent : {50.f, 100.f, 175.f}) {
            const native::ResultFrame frame{.width = width, .height = height, .percent = percent, .now = card->now};
            assert(card->view.bottom(card->result, frame) <= native::HudGeometry(width, height, percent).height);
        }
    // It stays until the next attempt.
    assert(card->result.visible(finish_at + 600));
}

void test_the_reason_a_run_is_not_on_the_board() {
    auto run = native::sample_run(7);
    const auto card = finished(run);
    auto &result = card->result;
    const auto line = [&](Json message) {
        message["generation"] = 7;
        result.service(message, finish_at + 3);
        return result.status();
    };
    assert(line({{"status", "rejected"}, {"id", "r1"}}) == "Not accepted: the replay didn't check out.");
    assert(line({{"status", "rejected"}, {"message", "run is 7 ticks, under the 10-tick minimum"}})
           == "Not submitted: run is 7 ticks, under the 10-tick minimum.");
    assert(line({{"status", "kept"},
                 {"message",
                  "The server refused this run: this map build has been superseded. Replay remains in your local "
                  "native archive."}})
           == "The server refused this run: this map build has been superseded.");
    assert(line({{"status", "kept"},
                 {"sendsLater", true},
                 {"message", "The replay could not reach the server. It uploads by itself once the server answers."}})
           == "The replay could not reach the server. It uploads by itself later.");
    assert(line({{"status", "kept"}}) == "Saved on this device.");
    assert(line({{"status", "rejected"}, {"message", std::string(300, 'x')}}).ends_with("x…"));
    // The next attempt doesn't take the card's verdict away. Once the card is gone, a run that didn't make it says so.
    const Json refused{{"generation", 7}, {"status", "rejected"}, {"id", "r1"}, {"message", "bad clock"}};
    assert(!native::earlier_run_toast(result, refused, finish_at + 4));
    result.reset();
    assert(native::earlier_run_toast(result, refused, finish_at + 60) == "Earlier run. Not accepted: bad clock.");
    run.attempt = 8;
    result.finish(run, finish_at + 61, false);
    assert(native::earlier_run_toast(result, refused, finish_at + 62) == "Earlier run. Not accepted: bad clock.");
    assert(!native::earlier_run_toast(result, {{"generation", 7}, {"status", "verified"}}, finish_at + 62));
    result.failed("Not submitted: this run's replay couldn't be made.", finish_at + 62);
    assert(result.rejected() && !result.personal_best());
}

void test_medals_are_for_one_map_and_style() {
    native::KnownMedals known;
    known.receive(
            {{"map", "bhop_eazy"},
             {"style", "autohop"},
             {"times", Json::array({22000u, 18500u, 16800u, nullptr})},
             {"mine", "silver"}}
    );
    const auto here = known.of("bhop_eazy", "autohop", 0);
    assert(here && here->mine == Medal::silver && here->times.at(Medal::gold) == 16800);
    assert(!here->times.at(Medal::diamond));
    assert(!known.of("bhop_eazy", "sideways", 0) && !known.of("bhop_eazy", "autohop", 1));
    assert(!known.of("bhop_badges", "autohop", 0));
    known.receive({{"map", "bhop_eazy"}, {"style", "autohop"}, {"times", nullptr}});
    assert(!known.of("bhop_eazy", "autohop", 0));
}

struct Pops {
    using Gate = native::ResultPops::Gate;
    native::ResultPops pops;
    size_t sounds = 0;
    double now = 10;

    Pops() { pops.receive(native::sample_pops()); }

    void run(double seconds, Gate gate) {
        constexpr double step = .01;
        for (const double end = now + seconds; now < end; now += step)
            pops.step(now, gate, [&](std::string_view id, float, float) { sounds += id == "medal_pop"; });
    }

    // What the menu hears, in order: a popup's id, negative when it had to go before it was read.
    std::vector<int> told() {
        std::vector<int> ids;
        while (const auto told = pops.take_told())
            ids.push_back(told->shown ? int(told->id) : -int(told->id));
        return ids;
    }
};

void test_popups_take_turns() {
    using Gate = Pops::Gate;
    Pops corner;
    corner.run(5, Gate::no);
    assert(!corner.pops.up() && !corner.sounds);
    corner.run(.1, Gate::result);
    assert(corner.pops.up() && corner.sounds == 1 && corner.told() == std::vector{1});
    // The second one comes once the first had its time.
    corner.run(2.5, Gate::result);
    assert(corner.sounds == 1);
    corner.run(.6, Gate::result);
    assert(corner.sounds == 2 && corner.told() == std::vector{2});
    // A restart now: this one wasn't read, so it comes again, after standing still for a while.
    corner.run(.1, Gate::no);
    assert(corner.told() == std::vector{-2});
    corner.run(2, Gate::still);
    assert(corner.sounds == 2);
    corner.run(.6, Gate::still);
    assert(corner.sounds == 3 && corner.told() == std::vector{3});
    // An item's key works while its popup is up, once.
    assert(!corner.pops.press("KeyE"));
    corner.run(3, Gate::still);
    assert(corner.told() == std::vector{4});
    // Off the result E is the game's own, so it has another.
    assert(!corner.pops.press("KeyE") && corner.pops.press("KeyJ") == 4u && !corner.pops.press("KeyJ"));
    native::KitProbe probe;
    const auto draw = [&] {
        probe.clear();
        corner.pops.draw(probe, 1600, 900, 100, corner.now, {}, 0);
    };
    draw();
    assert(probe.has("Nebula") && probe.has("Equipped"));
    corner.pops.worn({{"id", 4u}, {"ok", false}});
    const size_t before = allocations;
    draw();
    assert(allocations == before && probe.has("Couldn't equip it"));
    corner.run(8, Gate::still);
    draw();
    assert(corner.sounds == 4 && !corner.pops.up() && !probe.texts);
}

void test_the_item_key_is_the_games_again_after_the_result() {
    using Gate = Pops::Gate;
    Pops kept;
    kept.pops.receive({{"pops", Json::array({native::sample_pops()["pops"][3]})}});
    kept.run(.1, Gate::result);
    assert(kept.pops.up());
    // A restart: the popup stays, its key doesn't.
    kept.run(.1, Gate::still);
    assert(kept.pops.up() && !kept.pops.press("KeyE"));
    Pops pressed;
    pressed.pops.receive({{"pops", Json::array({native::sample_pops()["pops"][3]})}});
    pressed.run(.1, Gate::result);
    assert(pressed.pops.press("KeyE") == 4u);
}

void test_popups_keep_off_the_hud() {
    constexpr float width = 300, height = 60, view_width = 1600, view_height = 900;
    const auto spot = [&](std::span<const native::HudRect> taken, size_t never_count) {
        return native::pop_spot(width, height, view_width, view_height, taken, never_count);
    };
    const auto free = spot({}, 0);
    assert(free.right && free.x + width < view_width && free.y + height < view_height);
    // The ammunition in the right corner: it goes left. Chat there too: over the lower of the two.
    const std::array corner{native::HudRect{1350, 820, 230, 60}, native::HudRect{20, 600, 400, 280}};
    assert(!spot(std::span(corner).first(1), 0).right);
    const auto above = spot(corner, 0);
    assert(above.right && above.y + height <= 820);
    // With no free place it may cover the rest, never the speed.
    const std::array full{native::HudRect{1200, 700, 400, 200}, native::HudRect{0, 0, 1600, 900}};
    const auto last = spot(full, 1);
    assert(!last.right || last.y + height <= 700);
}
}  // namespace

int main() {
    test_a_new_medal_lands_with_its_sound();
    test_a_restart_cuts_everything();
    test_the_numbers_come_after_the_medal();
    test_a_record_brings_the_crown();
    test_a_record_without_a_medal_is_stamped();
    test_the_server_is_right_about_the_medal();
    test_a_refused_run_keeps_the_old_medal();
    test_bests_and_slower_runs_sound_different();
    test_reduced_motion_and_potato();
    test_the_card_fits_and_takes_no_memory();
    test_the_reason_a_run_is_not_on_the_board();
    test_medals_are_for_one_map_and_style();
    test_popups_take_turns();
    test_the_item_key_is_the_games_again_after_the_result();
    test_popups_keep_off_the_hud();
    std::puts("result card: medal, record, verdict, restart and popups");
}
