// cl_smoothstairs in the runner's eyes when watching or exporting a replay (replay_stairs.hpp), against the website
// (viewer/stair-replay-vectors.json, written from viewer/stair-smooth.ts StairReplay): playing forward, seeking back
// and on, playing backwards, scrubbing, looping and exporting from mid-run all draw the website's offsets. Then what
// a player would notice: a seek lands on what playback shows, a lift never lags the eye, a gap starts over. And room
// spectating (spectate_stairs.hpp) against the same file's sample streams.
#include "replay_stairs.hpp"
#include "spectate_stairs.hpp"
#include <nlohmann/json.hpp>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <string>
#include <vector>

namespace {
using Json = nlohmann::json;

constexpr double tick_seconds = .01;
constexpr uint32_t teleported_event = 1;

// One brush that the rows' lift rides with: it moves with the feet on every tick a row says "riding".
struct FakeBrushes {
    std::vector<double> z{0};

    void load(BhContext *) {}

    std::span<const double> read(BhContext *) const { return z; }
};

using TestStairs = native::BasicReplayStairs<FakeBrushes>;

struct Row {
    double z = 0, view_z = 64;
    bool grounded = true, riding = false, cut = false;
};

BhState player_at(uint32_t tick, const Row &row) {
    BhState state{};
    state.tick = tick;
    state.position[2] = float(row.z);
    state.view_offset_z = float(row.view_z);
    state.grounded = row.grounded ? 1 : 0;
    state.events = row.cut ? teleported_event : 0;
    return state;
}

// A replay as the client sees it: the ticks it steps through, and the brushes at each.
class Replay {
public:
    Replay(std::vector<Row> rows, double tick) : rows_(std::move(rows)), tick_(tick), brush_(rows_.size(), 0) {
        for (size_t k = 1; k < rows_.size(); k++)
            brush_[k] = brush_[k - 1] + (rows_[k].riding ? rows_[k].z - rows_[k - 1].z : 0);
    }

    uint32_t last() const { return uint32_t(rows_.size() - 1); }

    double tick() const { return tick_; }

    // The client stepping to tick `k`: the core (here the fake brushes) is at that tick when it is fed.
    void feed(TestStairs &stairs, uint32_t k) const {
        stairs.brushes.z[0] = brush_[k];
        stairs.feed(nullptr, player_at(k, rows_[k]), tick_);
    }

private:
    std::vector<Row> rows_;
    double tick_;
    std::vector<double> brush_;
};

// What the website's StairReplay.offset(track, t) does, with the client's steps: forward playback feeds each new
// tick, any other move is a seek (gather_replay_preroll: start over at the pre-roll's start and step to the tick).
double offset_at(TestStairs &stairs, const Replay &replay, double t) {
    const uint32_t end = uint32_t(std::clamp(std::ceil(t), 1., double(replay.last())));
    const uint32_t window = std::max<uint32_t>(1, uint32_t(std::lround(native::replay_stairs_seconds / replay.tick())));
    const auto fed = stairs.fed();
    if (!fed || end < *fed || end - *fed > window) {
        stairs.reset();
        for (uint32_t k = end > window ? end - window : 0; k <= end; k++)
            replay.feed(stairs, k);
    } else {
        for (uint32_t k = *fed + 1; k <= end; k++)
            replay.feed(stairs, k);
    }
    return stairs.offset(t - (end - 1), replay.tick());
}

std::vector<Row> rows_of(const Json &ticks) {
    std::vector<Row> rows;
    for (const auto &r : ticks) {
        Row row;
        row.z = r.at(0).get<double>();
        row.grounded = r.at(1).get<int>() == 1;
        row.view_z = r.at(2).get<double>();
        row.riding = r.at(3).get<int>() == 1;
        row.cut = r.at(4).get<int>() == 1;
        rows.push_back(row);
    }
    return rows;
}

void test_vectors(const Json &vectors) {
    const double tolerance = vectors.at("tolerance").get<double>();
    assert(vectors.at("rebuildSeconds").get<double>() == native::replay_stairs_seconds);
    size_t cases = 0, queries = 0;
    for (const auto &c : vectors.at("cases")) {
        const Replay replay(rows_of(c.at("ticks")), c.at("tickInterval").get<double>());
        TestStairs stairs;
        for (const auto &q : c.at("queries")) {
            const double got = offset_at(stairs, replay, q.at(0).get<double>());
            const double want = q.at(1).get<double>();
            if (std::abs(got - want) > tolerance) {
                const auto name = c.at("name").get<std::string>();
                std::fprintf(stderr, "%s t %.6f: %.9f, website %.9f\n", name.c_str(), q.at(0).get<double>(), got, want);
                assert(false);
            }
            queries++;
        }
        cases++;
    }
    assert(cases >= 11);
    std::printf("replay stair vectors: %zu cases, %zu queries match the website\n", cases, queries);
}

std::optional<native::StairSample> sample_of(const Json &samples, size_t index) {
    if (index >= samples.size()) return std::nullopt;
    const auto &r = samples.at(index);
    native::StairSample sample;
    sample.tick = r.at(0).get<uint32_t>();
    sample.z = float(r.at(1).get<double>());
    sample.grounded = r.at(2).get<int>() == 1;
    sample.view_z = float(r.at(3).get<double>());
    sample.cut = r.at(4).get<int>() == 1;
    return sample;
}

void test_spectate_vectors(const Json &vectors) {
    const double tolerance = vectors.at("tolerance").get<double>();
    size_t cases = 0, draws = 0;
    for (const auto &c : vectors.at("spectate")) {
        const auto &samples = c.at("samples");
        const double tick = c.at("tickInterval").get<double>();
        native::StairSamples stairs;
        for (const auto &d : c.at("draws")) {
            const auto i = d.at(0).get<size_t>();
            const double fraction = d.at(1).get<double>(), want = d.at(2).get<double>();
            const double got = stairs.offset(
                    *sample_of(samples, i), *sample_of(samples, i + 1), sample_of(samples, i + 2), fraction, tick
            );
            if (std::abs(got - want) > tolerance) {
                const auto name = c.at("name").get<std::string>();
                std::fprintf(
                        stderr,
                        "spectate %s span %zu at %.4f: %.9f, website %.9f\n",
                        name.c_str(),
                        i,
                        fraction,
                        got,
                        want
                );
                assert(false);
            }
            draws++;
        }
        cases++;
    }
    assert(cases >= 5);
    std::printf("spectate stair vectors: %zu cases, %zu draws match the website\n", cases, draws);
}

// Switching whom you watch carries nothing over; with the setting off nothing is drawn.
void test_spectate_switch() {
    native::SpectateStairs spectate;
    native::StairSpan walk;
    walk.from = {0, 0, true, 64, false};
    walk.to = {4, 0, true, 64, false};
    walk.fraction = 1;
    spectate.frame(3, walk, false, false);
    native::StairSpan up;
    up.from = {4, 0, true, 64, false};
    up.to = {8, 16, true, 64, false};
    up.fraction = .5;
    const double watched = spectate.frame(3, up, false, false);
    assert(watched < 0);
    assert(spectate.frame(3, std::nullopt, false, false) == 0);
    // Another player on the same span starts it fresh, as a first look at them would.
    native::SpectateStairs fresh;
    assert(spectate.frame(5, up, false, false) == fresh.frame(5, up, false, false));
    spectate.configure(false);
    assert(spectate.frame(5, up, false, false) == 0);
}

// As on the website: the watched player's model snapping starts the smoothing over, and free look leaves it alone.
void test_spectate_snap_and_free_look() {
    native::StairSpan walk;
    walk.from = {0, 0, true, 64, false};
    walk.to = {4, 0, true, 64, false};
    walk.fraction = 1;
    native::StairSpan first;
    first.from = {4, 0, true, 64, false};
    first.to = {5, 16, true, 64, false};
    first.fraction = 1;
    native::StairSpan second;
    second.from = {5, 16, true, 64, false};
    second.to = {6, 32, true, 64, false};
    second.fraction = .5;
    const auto climb = [&](native::SpectateStairs &spectate) {
        spectate.frame(3, walk, false, false);
        spectate.frame(3, first, false, false);
    };
    native::SpectateStairs watching, snapping, fresh;
    climb(watching);
    climb(snapping);
    const double glide = watching.frame(3, second, false, false);
    const double started_over = snapping.frame(3, second, true, false);
    assert(started_over == fresh.frame(3, second, false, false));
    assert(started_over != glide);
    // Free look draws nothing and keeps what it had: back in the eyes, the same glide.
    native::SpectateStairs looking;
    climb(looking);
    assert(looking.frame(4, second, true, true) == 0);
    assert(looking.frame(3, second, false, false) == glide);
}

std::vector<Row> stairs_walk() {
    std::vector<Row> rows(200);
    for (size_t i = 0; i < rows.size(); i++) {
        const double steps = i < 20 ? 0 : std::min(6., std::floor((double(i) - 20) * tick_seconds * 250 / 16) + 1);
        rows[i].z = steps * 8;
    }
    return rows;
}

// Every tick played forward against a seek straight to it: the same offset, and some of it glides.
void test_seek_matches_playback() {
    const Replay replay(stairs_walk(), tick_seconds);
    TestStairs playing;
    size_t glides = 0;
    replay.feed(playing, 0);
    for (uint32_t k = 1; k <= replay.last(); k++) {
        replay.feed(playing, k);
        for (const double alpha : {.25, .5, 1.}) {
            const double played = playing.offset(alpha, tick_seconds);
            TestStairs seeking;
            const double sought = offset_at(seeking, replay, k - 1 + alpha);
            assert(played == sought);
            if (played != 0) glides++;
        }
    }
    assert(glides > 20);
}

// On a lift the brush moves with the feet: the ride check sees it and the eye doesn't lag.
void test_lift_never_lags() {
    std::vector<Row> rows(80);
    for (size_t i = 0; i < rows.size(); i++) {
        rows[i].z = i < 10 ? 0 : (double(std::min<size_t>(i, 60)) - 10) * 3;
        rows[i].riding = i > 10 && i <= 60;
    }
    const Replay lift(rows, tick_seconds);
    TestStairs stairs;
    for (uint32_t k = 0; k <= lift.last(); k++) {
        lift.feed(stairs, k);
        assert(stairs.offset(.5, tick_seconds) == 0);
    }
    // The same climb without the brush moving is a flight of steps: it lags.
    for (auto &row : rows)
        row.riding = false;
    const Replay steps(rows, tick_seconds);
    TestStairs walking;
    double worst = 0;
    for (uint32_t k = 0; k <= steps.last(); k++) {
        steps.feed(walking, k);
        worst = std::min(worst, walking.offset(.5, tick_seconds));
    }
    assert(worst < -1);
}

// A tick fed twice is ignored; a gap (a pose placed some other way) starts over instead of carrying an offset.
void test_gaps_start_over() {
    const Replay replay(stairs_walk(), tick_seconds);
    TestStairs stairs;
    for (uint32_t k = 0; k <= 27; k++)
        replay.feed(stairs, k);
    const double glide = stairs.offset(.5, tick_seconds);
    assert(glide < 0);
    replay.feed(stairs, 27);
    assert(stairs.offset(.5, tick_seconds) == glide);
    replay.feed(stairs, 40);
    assert(stairs.fed() == 40u);
    assert(stairs.offset(.5, tick_seconds) == 0);
}

}  // namespace

int main(int argc, char **argv) {
    if (argc < 2) {
        std::fprintf(stderr, "usage: replay_stairs_tests <stair-replay-vectors.json>\n");
        return 2;
    }
    std::ifstream file(argv[1]);
    if (!file) {
        std::fprintf(stderr, "missing %s\n", argv[1]);
        return 1;
    }
    const auto vectors = Json::parse(file);
    test_vectors(vectors);
    test_spectate_vectors(vectors);
    test_spectate_switch();
    test_spectate_snap_and_free_look();
    test_seek_matches_playback();
    test_lift_never_lags();
    test_gaps_start_over();
    std::printf("replay stairs: ok\n");
    return 0;
}
