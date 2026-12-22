// What a hand does with a knife at rest, against the website's own Viewmodel (knife-play-oracle.ts): every knife's sway
// and habits, the Bunnyfly's fan and thumb, a habit and a draw cut short by a swing, and reduced motion.
#include "first_person_weapons.hpp"
#include "knife_play.hpp"
#include "reduced_motion.hpp"
#include <nlohmann/json.hpp>
#include <cassert>
#include <cstdio>
#include <fstream>

namespace {
using Json = nlohmann::json;

constexpr double clock_tolerance = 1e-9;
constexpr double idle_tolerance = 2e-3;
// Over a swing the website adds its own angles to the swing's before turning the arm; the client turns the finished
// swing. While the last of a habit or a draw leaves the hand, a joint may be this far off (units).
constexpr double leaving_tolerance = .05;

double joint_distance(const std::vector<float> &got, const std::vector<float> &want, size_t bone) {
    const size_t at = bone * native_vm::floats_per_bone;
    return std::hypot(got[at + 3] - want[at + 3], got[at + 7] - want[at + 7], got[at + 11] - want[at + 11]);
}

double largest_difference(const std::vector<float> &got, const std::vector<float> &want, size_t bone) {
    double most = 0;
    for (size_t k = 0; k < native_vm::floats_per_bone; k++) {
        const size_t at = bone * native_vm::floats_per_bone + k;
        most = std::max(most, std::abs(double(got[at]) - want[at]));
    }
    return most;
}

struct Worst {
    double idle = 0, leaving = 0;
};

struct Run {
    Run(const Json &run, const native_vm::KnifeRig &knife_rig)
        : data(run)
        , rig(knife_rig) {}

    const Json &data;
    const native_vm::KnifeRig &rig;
    std::string name = data.at("knife").get<std::string>();
    native_vm::KnifeRest rest = native_vm::KnifeRest::from_json(name, data.at("rest"));
    native_vm::KnifeGrip grip = native_vm::KnifeGrip::from_json(data.at("grip"));
    bool reduced = data.at("reduced").get<bool>();
    native_vm::KnifeRestClock clock;
    native_vm::HandIdle hand;

    bool between_hand_and_fingers(int bone) const {
        const bool of_hand = std::ranges::find(rig.hand, bone) != rig.hand.end() && bone != rig.hand_bone;
        return of_hand && std::ranges::none_of(rig.fingers, [&](const auto &finger) {
                   return std::ranges::find(finger, bone) != finger.end();
               });
    }

    // Nothing in hand is skinned to another knife's moving parts, nor to the bones between the hand and its fingers,
    // which the website leaves behind. The spinner turns when it's drawn (knife_spinner.hpp).
    bool compares(size_t bone) const {
        constexpr uint8_t moving_part = 3;
        if (rig.cancel_group[bone] != moving_part) return !between_hand_and_fingers(int(bone));
        return name != "whirligig" && std::ranges::find(rest.joints, int(bone)) != rest.joints.end();
    }

    void check_clock(const Json &frame, size_t f) const {
        const auto want = frame.at("clock").get<std::array<double, 4>>();
        // The website also counts the time since a draw that was never cut short; only a showing one matters.
        const std::array got = {
                clock.rest_seconds, clock.rest_weight, want[3] > 0 ? clock.draw_seconds : want[2], clock.draw_weight
        };
        for (size_t k = 0; k < got.size(); k++) {
            if (std::abs(got[k] - want[k]) <= clock_tolerance) continue;
            std::fprintf(stderr, "%s frame %zu clock %zu: %f, website %f\n", name.c_str(), f, k, got[k], want[k]);
            assert(false);
        }
    }

    std::vector<float> posed(const Json &frame, bool idle) const {
        auto world = (idle ? data.at("held") : frame.at("base")).get<std::vector<float>>();
        const double amount = reduced ? native::reduced_motion_scale : 1;
        const double now = frame.at("now").get<double>();
        const auto pose = native_vm::knife_play_pose(rest, clock, {idle, now, amount, reduced});
        native_vm::apply_knife_pose(rig, world, grip, pose, rest.joints);
        native_vm::apply_hand_idle(rig, world, hand.pose(now, amount));
        return world;
    }

    void check_pose(const Json &frame, size_t f, Worst &worst) const {
        const bool idle = frame.at("action") == "idle";
        const auto got = posed(frame, idle);
        const auto want = frame.at("pose").get<std::vector<float>>();
        assert(got.size() == want.size());
        for (size_t bone = 0; bone < rig.bones(); bone++) {
            if (!compares(bone)) continue;
            const double off = idle ? largest_difference(got, want, bone) : joint_distance(got, want, bone);
            auto &most = idle ? worst.idle : worst.leaving;
            most = std::max(most, off);
            if (off <= (idle ? idle_tolerance : leaving_tolerance)) continue;
            std::fprintf(
                    stderr,
                    "%s in %s frame %zu (%s, at rest %.3f s): bone %zu is %f off\n",
                    name.c_str(),
                    data.at("glove").get<std::string>().c_str(),
                    f,
                    frame.at("action").get<std::string>().c_str(),
                    clock.rest_seconds,
                    bone,
                    off
            );
            assert(false);
        }
    }

    size_t play(Worst &worst) {
        size_t compared = 0;
        const auto &frames = data.at("frames");
        for (size_t f = 0; f < frames.size(); f++) {
            const auto &frame = frames[f];
            const double dt = frame.at("dt").get<double>(), left_draw = frame.at("leftDraw").get<double>();
            if (left_draw >= 0 && rest.own_draw) {
                clock.draw_seconds = left_draw;
                clock.draw_weight = 1;
            }
            const bool resting = frame.at("resting").get<bool>();
            clock.update(dt, resting);
            hand.update(dt, resting);
            check_clock(frame, f);
            if (!frame.contains("pose")) continue;
            check_pose(frame, f, worst);
            compared++;
        }
        return compared;
    }
};
// The knife as the bundle has it, with a draw and swings that hold still: only what the client adds moves.
struct StillKnife : native_vm::PoseSource {
    std::vector<float> skin;
    native_vm::PoseEntry entry;

    StillKnife(const native_vm::KnifeRig &rig, const std::vector<float> &held)
        : skin(held.size()) {
        native_vm::to_skin(rig, held, skin);
        entry.bones = rig.bones();
        entry.clips = {{"idle", 0, 1, 0}, {"held", 0, 1, 0}, {"draw", 1, 1, 0}, {"slash1", 1, 1, 0}};
    }

    const float *poses(size_t offset) const override { return skin.data() + offset; }
};

// The first-person weapons over the same frames, up to the first swing: their clocks, not the test's.
size_t play_in_hand(const Json &data, const Run &run) {
    const StillKnife knife(run.rig, data.at("held").get<std::vector<float>>());
    const std::string entry_name = "knife:" + run.name;
    native_vm::FirstPersonConfig config;
    config.knife_rig = run.rig;
    config.knife_rests.emplace(run.name, run.rest);
    config.knife_grips.emplace(entry_name, run.grip);
    native_vm::FirstPersonWeapons weapons(std::move(config), knife);
    native_render::InspectCueQueue cues;
    native_vm::FirstPersonInput in;
    in.weapon = native_vm::knife_weapon_id;
    in.entry = &knife.entry;
    in.entry_name = entry_name;
    in.item = run.name;
    in.movement.grounded = true;
    in.motion = run.reduced ? native::reduced_motion_scale : 1;
    weapons.frame(in, cues);
    size_t compared = 0;
    std::vector<float> got(run.rig.bones() * native_vm::floats_per_bone);
    for (const auto &frame : data.at("frames")) {
        if (frame.at("swing").get<bool>()) break;
        in.seconds += frame.at("dt").get<double>();
        const auto &shown = weapons.frame(in, cues);
        assert(shown.count == 1);
        if (!frame.contains("pose")) continue;
        native_vm::to_world(run.rig, *shown.layers[0].pose, got);
        const auto want = frame.at("pose").get<std::vector<float>>();
        for (size_t bone = 0; bone < run.rig.bones(); bone++)
            assert(!run.compares(bone) || largest_difference(got, want, bone) <= idle_tolerance);
        compared++;
    }
    return compared;
}
}  // namespace

int main(int argc, char **argv) {
    if (argc < 2) {
        std::puts("knife play: no website oracle given, parity skipped");
        return 77;
    }
    std::ifstream file(argv[1]);
    const auto oracle = Json::parse(file);
    const auto rig = native_vm::KnifeRig::from_json(oracle.at("rig"));
    Worst worst;
    size_t poses = 0;
    size_t in_hand = 0;
    for (const auto &data : oracle.at("runs")) {
        Run run(data, rig);
        poses += run.play(worst);
        in_hand += play_in_hand(data, run);
    }
    assert(poses > 500 && in_hand > 500);
    std::printf(
            "knife play matches the website in %zu poses: %.2e at rest, %.3f units while it leaves the hand\n",
            poses,
            worst.idle,
            worst.leaving
    );
    return 0;
}
