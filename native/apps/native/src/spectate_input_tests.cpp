// The watched player's HUD feed (spectate_input.hpp) against the website's (net/spectate-input.ts): the block's JSON
// is the one the website's encoder turns into its test vectors' bytes (ui/room-input.test.ts checks that half), and
// the recorder and feed keep the same ticks and reports.
#include "spectate_input.hpp"
#include <cstdio>
#include <cstdlib>
#include <string>

namespace {
using native::spectate_input::Block;
using native::spectate_input::Feed;
using native::spectate_input::Recorder;
using native::spectate_input::Report;
using native::spectate_input::Settings;
using native::spectate_input::Tick;
namespace input = native::spectate_input;

void check(bool value, const std::string &message) {
    if (value) return;
    std::fprintf(stderr, "%s\n", message.c_str());
    std::exit(1);
}

// $V42/spectate/vectors.txt V1, as the website decodes it.
constexpr const char *vector_v1 =
        R"({"tickInterval":0.01,"maxSpeed":250,"airAccelerate":1000,"ticks":[{"tick":123456,"keys":24,"forward":0,)"
        R"("side":450,"gain":4,"state":4,"yaw":87.25,"vx":612.5,"vy":-40.75},{"tick":123457,"keys":37,"forward":450,)"
        R"("side":-450,"gain":2,"state":17,"yaw":86.5,"vx":600,"vy":-41}],"reports":[{"tick":123456,"kind":1,"ssj":)"
        R"({"jump":6,"speed":615,"diff":51,"height":0,"gain":79.31999969482422,"sync":98.66000366210938,)"
        R"("eff":70.33000183105469,"strafes":2,"time":3.77,"jss":0.9871}},{"tick":123457,"kind":3,"speed":null}]})";

void check_vector_round_trip() {
    const auto v1 = nlohmann::json::parse(vector_v1);
    const auto block = input::from_json(v1);
    check(block.has_value(), "V1 reads");
    check(block->ticks.size() == 2 && block->reports.size() == 2, "V1 ticks and reports");
    check(input::to_json(*block) == v1, "V1 writes back the same block: " + input::to_json(*block).dump());
    const auto &every = block->reports[0];
    const auto jhud = input::jhud_of(every);
    check(jhud && jhud->jump == 6 && jhud->speed == 615 && jhud->jss && std::abs(*jhud->jss - .9871) < 1e-12,
          "V1 JHUD");
    check(input::shown_jump(every, native::SsjMode::every).has_value(), "every jump shows the every-jump stream");
    check(!input::shown_jump(every, native::SsjMode::sixth), "6th jump reads the every-6th stream");
    check(block->reports[1].kind == input::report_start_pre && !block->reports[1].start_pre, "V1 cleared prespeed");
}

void check_refused_blocks() {
    auto v1 = nlohmann::json::parse(vector_v1);
    auto broken = v1;
    broken["ticks"][1]["yaw"] = "north";
    check(!input::from_json(broken), "a record that doesn't read refuses the block");
    broken = v1;
    broken["ticks"] = nlohmann::json::array();
    check(!input::from_json(broken), "a block needs a record");
    broken = v1;
    broken["reports"][0]["kind"] = 9;
    const auto skipped = input::from_json(broken);
    check(skipped && skipped->reports.size() == 1, "an unknown report kind is skipped");
}

void check_keys_and_bands() {
    for (unsigned keys = 0; keys < 64; ++keys)
        check(input::keys_of(input::buttons_of(keys)) == keys, "keys survive buttons");
    check(input::gain_band(NAN, 10) == input::gain_none, "no observation");
    check(input::gain_band(0, 10) == input::gain_zero, "no gain");
    check(input::gain_band(-3, 10) == input::gain_loss, "a loss");
    check(input::gain_band(10, 10) == input::gain_perfect, "all of it");
    check(std::isnan(input::band_gain(input::gain_none)) && input::band_gain(input::gain_loss) == -1, "band gains");
}

Tick held(unsigned keys) {
    Tick tick;
    tick.keys = keys;
    tick.forward = 450;
    return tick;
}

void check_recorder() {
    Recorder recorder;
    const Settings normal{.01, 250, 1000};
    recorder.record(held(1), 10, normal);
    check(!recorder.take(), "unwatched keeps nothing");
    recorder.on = true;
    recorder.reset();
    recorder.report({0, input::report_start_pre, {}, 277});
    recorder.record(held(1), 11, normal);
    recorder.record(held(5), 12, normal);
    auto block = recorder.take();
    check(block && block->ticks.size() == 2 && block->ticks[0].state & input::state_reset,
          "a restart marks one record");
    check(!(block->ticks[1].state & input::state_reset), "only the first record after it");
    check(block->reports.size() == 1 && block->reports[0].tick == 11 && block->reports[0].start_pre == 277,
          "report tick");
    recorder.record(held(1), 13, normal);
    recorder.record(held(1), 15, normal);
    block = recorder.take();
    check(block && block->ticks.size() == 1 && block->ticks[0].tick == 15, "a gap starts a new block");
    recorder.record(held(1), 16, normal);
    recorder.record(held(1), 17, {.01, 260, 1000});
    block = recorder.take();
    check(block && block->ticks.size() == 1 && block->settings.max_speed == 260, "another style starts a new block");
    for (uint32_t tick = 100; tick < 150; ++tick)
        recorder.record(held(1), tick, normal);
    block = recorder.take();
    check(block && block->ticks.size() == input::max_ticks && block->ticks.front().tick == 110, "newest 40 records");
}

// Slowed, the room's clock goes on faster than the game: the ticks in between repeat the last one, marked as held.
void check_slowed_recorder() {
    Recorder recorder;
    recorder.on = true;
    const Settings normal{.01, 250, 1000};
    constexpr double half_speed = .5;
    Tick jump = held(input::key_jump);
    jump.state = input::state_grounded | input::state_jumped;
    recorder.record(jump, 10, normal, half_speed);
    recorder.record(held(input::key_left), 12, normal, half_speed);
    auto block = recorder.take();
    check(block && block->ticks.size() == 3, "no gap while slowed");
    const auto &between = block->ticks[1];
    check(between.tick == 11 && between.keys == input::key_jump, "the last tick's keys go on");
    check(between.state == (input::state_grounded | input::state_held), "held, and no second jump");
    check(!(block->ticks[2].state & input::state_held), "the next tick is a new one");
    recorder.record(held(1), 14, normal, half_speed);
    block = recorder.take();
    check(block && block->ticks.size() == 2 && block->ticks[0].tick == 13, "goes on from the block before");
    recorder.record(held(1), 20, normal, half_speed);
    block = recorder.take();
    check(block && block->ticks.size() == 1 && block->ticks[0].tick == 20, "a longer gap isn't one tick");
}

// Their speed as their own HUD reads it: in the room it is per real second, and TAS time also stands still.
void check_tas_hold() {
    Recorder recorder;
    recorder.on = true;
    const float velocity[] = {700, -11, 0};
    recorder.record(held(input::key_left), 5, {});
    recorder.hold(6, velocity, 80);
    auto block = recorder.take();
    check(block && block->ticks.size() == 2, "one real tick, one held");
    const auto &last = block->ticks.back();
    check(last.keys == input::key_left && last.state == input::state_held, "pause holds the keys");
    check(last.vx == 700 && last.vy == -11 && last.yaw == 80, "rewind carries speed and view");
    recorder.record(held(input::key_jump), 6, {});
    recorder.hold(7, velocity, 90);
    block = recorder.take();
    check(block && block->ticks.size() == 1 && block->ticks[0].keys == input::key_jump,
          "a step after the last batch arrives at the next net tick");
    check(!(block->ticks[0].state & input::state_held), "count the single step once");
}

void check_watched_speed() {
    const auto speed_of = [](float drawn, std::optional<float> feed, double game_speed, bool tas) {
        float velocity[3] = {0, drawn, -100};
        input::to_game_speed(velocity, feed, game_speed, tas);
        return std::hypot(velocity[0], velocity[1]);
    };
    check(speed_of(300, 280, 1, false) == 300, "full speed: what the room draws");
    check(speed_of(300, std::nullopt, .5, false) == 600, "slowed without a feed");
    check(speed_of(300, 610, .5, false) == 610, "slowed with a feed");
    check(speed_of(30, 400, 1, true) == 400 && speed_of(0, 400, 1, true) == 400, "TAS, slowed and stopped");
    check(speed_of(300, std::nullopt, 1, true) == 300, "TAS without a feed");
}

std::vector<Report> reports_of(Recorder &recorder) {
    auto block = recorder.take();
    check(block.has_value(), "a block for the ticks");
    return block ? block->reports : std::vector<Report>{};
}

// As the website's itemsTick: on a change, and now and then for a spectator who comes later.
void check_items() {
    Recorder recorder;
    const Settings normal{.01, 250, 1000};
    uint32_t net_tick = 100;
    const auto tick = [&](unsigned have, unsigned of, uint32_t picks) {
        recorder.items(have, of, picks);
        recorder.record(held(1), net_tick++, normal);
    };
    recorder.on = true;
    tick(0, 0, 0);
    check(reports_of(recorder).empty(), "nothing to say before the room");
    tick(4, 11, 4);
    auto reports = reports_of(recorder);
    check(reports.size() == 1 && reports[0].kind == input::report_items && reports[0].items.have == 4
                  && reports[0].items.of == 11 && !reports[0].items.landed,
          "the count someone starts watching at doesn't land");
    tick(5, 11, 5);
    reports = reports_of(recorder);
    check(reports.size() == 1 && reports[0].items.landed, "an item picked up lands");
    tick(4, 11, 5);
    reports = reports_of(recorder);
    check(reports.size() == 1 && !reports[0].items.landed, "a loaded checkpoint only counts");
    size_t repeats = 0;
    for (unsigned i = 0; i < 2 * input::items_every_ticks; ++i) {
        tick(4, 11, 5);
        repeats += reports_of(recorder).size();
    }
    check(repeats == 2, "unchanged, it is sent every hundred ticks");
    tick(0, 0, 5);
    reports = reports_of(recorder);
    check(reports.size() == 1 && reports[0].items.of == 0, "behind the door it goes");
    tick(0, 0, 5);
    check(reports_of(recorder).empty(), "once");

    tick(3, 3, 6);
    const input::Block sent{normal, {held(1)}, reports_of(recorder)};
    const auto back = input::from_json(input::to_json(sent));
    check(back && back->reports.size() == 1 && back->reports[0].items.have == 3 && back->reports[0].items.of == 3,
          "the count crosses as JSON");
    check(!input::shown_jump(back->reports[0], native::SsjMode::every) && !input::jhud_of(back->reports[0]),
          "and is no jump");
}

void check_feed() {
    Feed feed;
    const auto v1 = *input::from_json(nlohmann::json::parse(vector_v1));
    check(!feed.live(5), "no block yet");
    feed.push(v1, 5);
    check(feed.live(5.9) && !feed.live(6), "live for a second");
    std::vector<uint32_t> order;
    feed.take(
            123456,
            [&](const Tick &tick, const Settings &) { order.push_back(tick.tick); },
            [&](const Report &report) { order.push_back(1000000 + report.kind); }
    );
    check(order == std::vector<uint32_t>{123456, 1000001}, "the camera's tick and its report");
    feed.take(
            200000,
            [&](const Tick &tick, const Settings &) { order.push_back(tick.tick); },
            [&](const Report &report) { order.push_back(1000000 + report.kind); }
    );
    check(order == std::vector<uint32_t>{123456, 1000001, 123457, 1000003}, "the next tick and its report, in order");
}
}  // namespace

int main() {
    check_vector_round_trip();
    check_refused_blocks();
    check_keys_and_bands();
    check_recorder();
    check_slowed_recorder();
    check_tas_hold();
    check_watched_speed();
    check_items();
    check_feed();
    return 0;
}
