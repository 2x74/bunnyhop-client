// cl_smoothstairs against the website (viewer/stair-smooth-vectors.json, written from viewer/stair-smooth.ts), then
// what a player would notice: bhops draw exactly as without it, the lag stops at a step, a lift never lags the eye,
// and anything that places you between ticks starts the glide over.
#include "stair_camera.hpp"
#include <nlohmann/json.hpp>
#include <array>
#include <cassert>
#include <cstdio>
#include <fstream>
#include <string>

namespace {
using Json = nlohmann::json;
using native::stair_chase;
using native::stair_draw;
using native::stair_tick;
using native::StairState;
using native::StairTick;

constexpr double tick_seconds = .01;
constexpr double exact = 1e-12;
constexpr int tick_row = 0;
constexpr int draw_row = 1;

bool near(double got, double want, double tolerance = exact) {
    return std::abs(got - want) <= tolerance;
}

StairTick tick_of(const Json &row) {
    StairTick tick;
    tick.z = row.at(1).get<double>();
    tick.grounded = row.at(2).get<int>() == 1;
    tick.view_z = row.at(3).get<double>();
    tick.riding = row.at(4).get<int>() == 1;
    tick.cut = row.at(5).get<int>() == 1;
    return tick;
}

// Replays a case's rows on a fresh state; every draw's offset. `eye_override`: 1 or 0 instead of the rows' eye.
std::vector<double> replay(const Json &rows, double interval, int eye_override = -1) {
    StairState state;
    std::vector<double> offsets;
    for (const auto &row : rows) {
        if (row.at(0).get<int>() == tick_row) {
            stair_tick(state, tick_of(row), interval);
            continue;
        }
        const bool eye = eye_override >= 0 ? eye_override == 1 : row.at(2).get<int>() == 1;
        offsets.push_back(stair_draw(state, row.at(1).get<double>(), eye, interval));
    }
    return offsets;
}

const Json &case_named(const Json &vectors, const std::string &name) {
    for (const auto &c : vectors.at("cases"))
        if (c.at("name") == name) return c.at("frames");
    std::fprintf(stderr, "no case %s\n", name.c_str());
    assert(false);
    std::abort();
}

void test_vectors(const Json &vectors) {
    const double tolerance = vectors.at("tolerance").get<double>();
    const double interval = vectors.at("constants").at("tickInterval").get<double>();
    const auto &constants = vectors.at("constants");
    assert(constants.at("speed") == native::stair_speed_units_per_second);
    assert(constants.at("step") == native::stair_step_units);
    assert(constants.at("jump") == native::stair_jump_units);
    assert(constants.at("viewEpsilon") == native::stair_view_epsilon_units);
    size_t cases = 0, draws = 0;
    for (const auto &c : vectors.at("cases")) {
        const auto &rows = c.at("frames");
        const auto offsets = replay(rows, interval);
        size_t at = 0;
        for (const auto &row : rows) {
            if (row.at(0).get<int>() != draw_row) continue;
            const double want = row.at(4).get<double>();
            if (!near(offsets[at], want, tolerance)) {
                const auto name = c.at("name").get<std::string>();
                std::fprintf(stderr, "%s draw %zu: %.9f, website %.9f\n", name.c_str(), at, offsets[at], want);
                assert(false);
            }
            assert(std::abs(offsets[at]) <= native::stair_step_units);
            at++;
        }
        assert(at == offsets.size());
        draws += at;
        cases++;
    }
    assert(cases == 18);
    std::printf("stair vectors: %zu cases, %zu draws\n", cases, draws);
}

// One ground tick per hop is never two in a row, so the eye is the same float with it on or off.
void test_bhop_chain_unchanged(const Json &vectors) {
    const auto &rows = case_named(vectors, "bhop-chain");
    const double interval = vectors.at("constants").at("tickInterval").get<double>();
    const auto on = replay(rows, interval, 1);
    const auto off = replay(rows, interval, 0);
    assert(on.size() == off.size() && !on.empty());
    for (size_t i = 0; i < on.size(); i++) {
        assert(on[i] == 0 && off[i] == 0);
    }
}

void test_chase() {
    assert(near(stair_chase(-6, 0, .01), -4.5));
    assert(near(stair_chase(6, 0, .01), 4.5));
    assert(stair_chase(-1, 0, .1) == 0 && stair_chase(1, 0, .1) == 0);
    assert(near(stair_chase(0, 800, .01), -6.5));
    assert(near(stair_chase(0, -800, .01), 6.5));
    assert(stair_chase(-17, 1800, .01) == -native::stair_step_units);
    assert(stair_chase(17, -1800, .01) == native::stair_step_units);
    assert(stair_chase(0, 100, 1) == 0);
    // 2 above, feet rising at 400: closes at 550 u/s, then lags at 250 u/s for the rest.
    assert(near(stair_chase(2, 400, .01), -(.01 - 2. / 550) * 250));
}

struct Walk {
    StairState state;

    void to(double z, bool grounded = true, double view_z = 64) {
        StairTick tick;
        tick.z = z;
        tick.grounded = grounded;
        tick.view_z = view_z;
        stair_tick(state, tick, tick_seconds);
    }

    double draw(double alpha, bool eye = true) { return stair_draw(state, alpha, eye, tick_seconds); }
};

void test_steps_by_hand() {
    Walk up;
    up.to(0);
    up.to(0);
    up.to(8);
    // 8 up in one tick: through that tick the feet rise at 800 u/s and the eye at 150.
    assert(near(up.draw(.5), -3.25));
    assert(near(up.draw(1), -6.5));
    const std::array<double, 5> glide = {-6.5, -5, -3.5, -2, -.5};
    for (const double want : glide) {
        up.to(8);
        assert(near(up.draw(0), want, 1e-9));
    }
    up.to(8);
    assert(up.draw(0) == 0);
    Walk down;
    down.to(0);
    down.to(0);
    down.to(-8);
    assert(near(down.draw(1), 6.5));
    Walk flight;
    flight.to(0);
    flight.to(0);
    flight.to(18);
    flight.to(36);
    assert(flight.draw(1) == -native::stair_step_units);
}

void test_unsmoothed_spans() {
    Walk landing;
    landing.to(20, false);
    landing.to(4);
    landing.to(4);
    assert(landing.draw(.5) == 0);
    Walk ducking;
    ducking.to(0);
    ducking.to(0);
    ducking.to(8, true, 46);
    assert(ducking.draw(.5) == 0);
    Walk pushed;
    pushed.to(0);
    pushed.to(0);
    pushed.to(40);
    assert(pushed.draw(.5) == 0);
    // Another camera mid-glide: 0 for the rest of that span, smoothing again from the next.
    Walk other;
    other.to(0);
    other.to(0);
    other.to(16);
    assert(other.draw(.5) < 0);
    assert(other.draw(.7, false) == 0);
    assert(other.draw(.9) == 0);
    other.to(16);
    assert(other.draw(.5) == 0);
    other.to(24);
    assert(near(other.draw(1), -6.5));
}

void test_ride_check() {
    native::StairRideCheck ride;
    std::array<double, 2> brushes = {100, 0};
    assert(!ride.update(1, 100, brushes));
    brushes[0] = 103;
    assert(ride.update(2, 103, brushes));
    assert(!ride.needs(2) && ride.update(2, 103, brushes));
    // A step while the lift stopped, then the lift moving under feet that stay.
    assert(!ride.update(3, 111, brushes));
    brushes[0] = 106;
    assert(!ride.update(4, 111, brushes));
}

struct FakeBrushes {
    std::vector<double> z;
    mutable int reads = 0;

    void load(BhContext *) {}

    std::span<const double> read(BhContext *) const {
        reads++;
        return z;
    }
};

using TestCamera = native::BasicStairCamera<FakeBrushes>;

BhState player(uint32_t tick, double z, bool ladder = false) {
    BhState state{};
    state.tick = tick;
    state.position[2] = float(z);
    state.view_offset_z = 64;
    state.grounded = 1;
    state.on_ladder = ladder ? 1 : 0;
    return state;
}

// 400 u/s up, on a lift or as a quick flight of steps: the worst offset drawn mid-tick.
double climb(bool on_lift) {
    TestCamera camera;
    camera.brushes.z = {0};
    BhState before = player(0, 0);
    double worst = 0;
    for (uint32_t k = 1; k < 40; k++) {
        const double z = k < 5 ? 0 : (k - 5) * 4.;
        if (on_lift) camera.brushes.z[0] = z;
        const BhState after = player(k, z);
        camera.tick(nullptr, before, after, true, tick_seconds);
        worst = std::min(worst, camera.frame(nullptr, after, .5, true, tick_seconds));
        before = after;
    }
    return worst;
}

void test_camera() {
    assert(climb(true) == 0);
    assert(climb(false) < -1);
    // A ladder is off the ground.
    TestCamera ladder;
    BhState before = player(0, 0, true);
    for (uint32_t k = 1; k < 5; k++) {
        const BhState after = player(k, k * 8., true);
        ladder.tick(nullptr, before, after, true, tick_seconds);
        assert(ladder.frame(nullptr, after, 1, true, tick_seconds) == 0);
        before = after;
    }
}

// The brush transforms are read once a tick while a step could be smoothed, and not at all otherwise.
int brush_reads(bool enabled, bool walking_eye, bool grounded) {
    TestCamera camera;
    camera.configure(enabled);
    camera.brushes.z = {0};
    BhState before = player(0, 0);
    before.grounded = grounded;
    for (uint32_t k = 1; k <= 20; k++) {
        // Level ground or level flight, two frames a tick.
        BhState after = player(k, 0);
        after.grounded = grounded;
        camera.tick(nullptr, before, after, true, tick_seconds);
        camera.frame(nullptr, after, .25, walking_eye, tick_seconds);
        camera.frame(nullptr, after, .75, walking_eye, tick_seconds);
        before = after;
    }
    return camera.brushes.reads;
}

void test_camera_reads_brushes_only_when_walking() {
    assert(brush_reads(true, true, true) == 20);
    assert(brush_reads(true, true, false) == 0);
    assert(brush_reads(true, false, true) == 0);
    assert(brush_reads(false, true, true) == 0);
    // The setting off: a walked step reads nothing either.
    TestCamera off;
    off.configure(false);
    off.brushes.z = {0};
    BhState before = player(0, 0);
    for (uint32_t k = 1; k <= 5; k++) {
        const BhState after = player(k, k * 8.);
        off.tick(nullptr, before, after, true, tick_seconds);
        assert(off.frame(nullptr, after, .5, true, tick_seconds) == 0);
        before = after;
    }
    assert(off.brushes.reads == 0);
}

// A step drawn half way: the camera after ticks 0 -> 0 -> 8.
TestCamera mid_step(BhState &last) {
    TestCamera camera;
    BhState before = player(0, 0);
    for (uint32_t k = 1; k <= 2; k++) {
        last = player(k, k == 2 ? 8 : 0);
        camera.tick(nullptr, before, last, true, tick_seconds);
        before = last;
    }
    return camera;
}

void test_camera_starts_over() {
    BhState last;
    auto walking = mid_step(last);
    assert(near(walking.frame(nullptr, last, .5, true, tick_seconds), -3.25));
    // The setting off, practice noclip or the replay viewer, a teleport, a player placed between ticks.
    auto off = mid_step(last);
    off.configure(false);
    assert(off.frame(nullptr, last, .5, true, tick_seconds) == 0);
    auto noclip = mid_step(last);
    BhState next = player(3, 16);
    noclip.tick(nullptr, last, next, false, tick_seconds);
    assert(noclip.frame(nullptr, next, .5, true, tick_seconds) == 0);
    auto teleported = mid_step(last);
    next.events = 1;
    teleported.tick(nullptr, last, next, true, tick_seconds);
    assert(teleported.frame(nullptr, next, .5, true, tick_seconds) == 0);
    auto placed = mid_step(last);
    const BhState checkpoint = player(40, 0);
    next = player(41, 8);
    placed.tick(nullptr, checkpoint, next, true, tick_seconds);
    assert(placed.frame(nullptr, next, .5, true, tick_seconds) == 0);
    // ... and the next step after it glides again.
    const BhState after = player(42, 16);
    placed.tick(nullptr, next, after, true, tick_seconds);
    assert(near(placed.frame(nullptr, after, .5, true, tick_seconds), -3.25));
}
}  // namespace

int main(int argc, char **argv) {
    if (argc < 2) {
        std::fprintf(stderr, "usage: %s stair-smooth-vectors.json\n", argv[0]);
        return 2;
    }
    std::ifstream file(argv[1]);
    if (!file) {
        std::fprintf(stderr, "cannot read %s\n", argv[1]);
        return 1;
    }
    const auto vectors = Json::parse(file);
    test_vectors(vectors);
    test_bhop_chain_unchanged(vectors);
    test_chase();
    test_steps_by_hand();
    test_unsmoothed_spans();
    test_ride_check();
    test_camera();
    test_camera_starts_over();
    test_camera_reads_brushes_only_when_walking();
    std::puts("stair smoothing: ok");
}
