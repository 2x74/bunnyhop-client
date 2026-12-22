#pragma once
// What a hand does with a knife it holds still (web viewmodel/habits.ts, knives/bayonet.ts idleSway and the knives' own
// idle play), and the arm of a draw of its own that a swing cuts short (knives/bunnyfly.ts drawArm).
//
// The bundle holds each knife in each glove once, at rest with nothing added ("held"), and how its fingers are curled
// (export-viewmodels.ts). A frame's motion is a KnifePose laid over that, in the order of knives/hold.ts apply(): the
// arm, the wrist, the fingers, the thumb, then the knife in the hand and its moving parts. Nothing here allocates.
#include "viewmodel_inspect.hpp"
#include "viewmodel_pose.hpp"
#include <nlohmann/json.hpp>
#include <optional>
#include <string>

namespace native_vm {

inline constexpr size_t gripping_fingers = 4, knife_joints_most = 4;

// How a hold's fingers and thumb are curled round the handle, in degrees per joint from the bind pose.
struct KnifeGrip {
    std::array<Vec3, gripping_fingers> curls{};
    std::array<double, gripping_fingers> spread{};
    Vec3 thumb{};
    double thumb_spread = 0, thumb_oppose = 0;

    static KnifeGrip from_json(const nlohmann::json &raw) {
        KnifeGrip grip;
        grip.curls = raw.at("curls").get<std::array<Vec3, gripping_fingers>>();
        grip.spread = raw.at("spread").get<std::array<double, gripping_fingers>>();
        grip.thumb = raw.at("thumb").get<Vec3>();
        grip.thumb_spread = raw.at("thumbSpread").get<double>();
        grip.thumb_oppose = raw.at("thumbOppose").get<double>();
        return grip;
    }
};

// What a frame adds to a held knife (knives/types.ts KnifeState).
struct KnifePose {
    // View space: the arm's offset (forward, left, up; units) and turn (pitch, yaw, roll; degrees), then the wrist's.
    Vec3 arm_offset{}, arm_turn{}, wrist{};
    // The left arm's offset.
    Vec3 left{};
    // 0..1: how far all the fingers, or one, let go of the handle.
    double loosen = 0;
    std::array<double, gripping_fingers> fingers{};
    // Degrees added to the thumb's curl.
    Vec3 thumb{};
    // The knife moved in the hand, in its own frame.
    std::optional<Matrix34> knife;
    // The moving parts' angles, in degrees.
    std::array<double, knife_joints_most> joints{};
};

enum class Habit { regrip, roll, heft, look };

// A knife with idle play of its own, instead of the shared habits or (the Brush) beside them.
enum class OwnPlay { none, bunnyfly, snips, karrotbit, brush };

// How a knife rests in the hand.
struct KnifeRest {
    Vec3 arm_offset{}, arm_turn{}, wrist{};
    double sway = 0;
    std::vector<Habit> habits;
    OwnPlay own_play = OwnPlay::none;
    bool own_draw = false;
    std::vector<int> joints;

    static KnifeRest from_json(const std::string &knife, const nlohmann::json &raw);
};

inline KnifeRest KnifeRest::from_json(const std::string &knife, const nlohmann::json &raw) {
    KnifeRest rest;
    rest.arm_offset = raw.at("armOffset").get<Vec3>();
    rest.arm_turn = raw.at("armTurn").get<Vec3>();
    rest.wrist = raw.at("wrist").get<Vec3>();
    rest.sway = raw.at("sway").get<double>();
    rest.own_draw = raw.at("ownDraw").get<bool>();
    rest.joints = raw.at("joints").get<std::vector<int>>();
    if (rest.joints.size() > knife_joints_most) throw std::runtime_error("Too many knife joints");
    for (const auto &habit : raw.at("habits")) {
        const auto name = habit.get<std::string>();
        rest.habits.push_back(
                name == "roll"   ? Habit::roll
                : name == "heft" ? Habit::heft
                : name == "look" ? Habit::look
                                 : Habit::regrip
        );
    }
    rest.own_play = knife == "bunnyfly"    ? OwnPlay::bunnyfly
                    : knife == "snips"     ? OwnPlay::snips
                    : knife == "karrotbit" ? OwnPlay::karrotbit
                    : knife == "brush"     ? OwnPlay::brush
                                           : OwnPlay::none;
    return rest;
}

// When the idle play shows (viewmodel.ts restT, restW, drawT, drawW).
struct KnifeRestClock {
    double rest_seconds = 0, rest_weight = 0;
    double draw_seconds = 0, draw_weight = 0;

    void update(double dt, bool resting) {
        constexpr double fade_in_seconds = .25, fade_out_seconds = .09, draw_out_seconds = .16;
        draw_seconds += dt;
        draw_weight = std::max(0., draw_weight - dt / draw_out_seconds);
        if (resting) rest_seconds += dt;
        rest_weight = resting ? std::min(1., rest_weight + dt / fade_in_seconds)
                              : std::max(0., rest_weight - dt / fade_out_seconds);
        if (!resting && rest_weight == 0) rest_seconds = 0;
    }
};

namespace knife_play {

inline double clamp_unit(double x) {
    return std::clamp(x, 0., 1.);
}

inline double sine(double degrees) {
    return std::sin(degrees * radians_per_degree);
}

// 0 to 1 over [a, b], eased; and a soft bump, 1 in the middle of [a, b].
inline double rise(double t, double a, double b) {
    return smooth_step((t - a) / (b - a));
}

inline double hump(double t, double a, double b) {
    const double s = sine(180 * clamp_unit((t - a) / (b - a)));
    return s * s;
}

// 0..1 through something that starts `at` seconds into a round of `every` and lasts `length`; -1 outside it.
inline double phase(double rest, double every, double at, double length) {
    const double into = std::fmod(rest, every) - at;
    return into > 0 && into < length ? into / length : -1;
}

// The knife turned about an axis of its own through a point on it.
inline Matrix34 turn_in_hand(const Vec3 &axis, double degrees, const Vec3 &pivot) {
    return rotate_about(axis, degrees * radians_per_degree, pivot);
}

inline void regrip_or_roll(bool roll, double q, double w, KnifePose &pose) {
    const double deep = roll ? .34 : .3;
    for (size_t i = 0; i < gripping_fingers; i++) {
        const double from_little = double(gripping_fingers - 1 - i);
        pose.fingers[i] += w * deep * hump(q, .02 + .07 * from_little, .66 + .09 * from_little);
    }
    const double turn = roll ? smooth_step((q - .16) / .3) - smooth_step((q - .52) / .3) : hump(q, .14, .86);
    const double making_way = hump(q, .1, .8);
    pose.knife = turn_in_hand({0, 0, 1}, w * (roll ? 46 : -10) * turn, {});
    (*pose.knife)[11] = float(w * (roll ? .04 : .12) * making_way);
    pose.thumb[0] -= w * 9 * making_way;
    pose.thumb[1] -= w * 6 * making_way;
    pose.wrist[0] += w * 2.2 * hump(q, .1, .9);
    pose.arm_offset[2] -= w * .16 * hump(q, .05, .95);
}

inline void heft(double q, double w, KnifePose &pose) {
    const double give = hump(q, 0, .5), back = hump(q, .42, .86);
    pose.arm_offset[2] -= w * (.6 * give + .05 * back);
    pose.wrist[0] += w * (3.4 * hump(q, .06, .6) - 1.4 * back);
    pose.fingers[0] += w * .1 * give;
    pose.fingers[3] += w * .14 * give;
}

inline void look(double q, double w, KnifePose &pose) {
    const double turn = smooth_step(q / .34) - smooth_step((q - .62) / .38);
    pose.arm_turn[2] -= w * 13 * turn;
    pose.arm_turn[0] += w * 1.4 * turn;
    pose.arm_offset[2] -= w * .3 * turn;
    pose.wrist[2] += w * 9 * turn;
}

// habits.ts playHabits: the first after a few seconds at rest, then one every round, in turn.
inline void habits(std::span<const Habit> list, double rest, double w, KnifePose &pose) {
    constexpr double first_seconds = 4.5, every_seconds = 9.5;
    if (list.empty() || rest < first_seconds) return;
    const double since = rest - first_seconds;
    const Habit habit = list[size_t(since / every_seconds) % list.size()];
    constexpr std::array<double, 4> habit_seconds = {1.05, 1.2, 1.15, 1.9};
    const double length = habit_seconds[size_t(habit)];
    const double q = phase(since, every_seconds, 0, length);
    if (q < 0) return;
    if (habit == Habit::heft)
        heft(q, w, pose);
    else if (habit == Habit::look)
        look(q, w, pose);
    else
        regrip_or_roll(habit == Habit::roll, q, w, pose);
}

// balisong.ts swing: a part thrown from a to b between t0 and t1, landing with a few small bounces of `bounce` degrees.
inline double swing(double t, double t0, double t1, double a, double b, double bounce) {
    constexpr double bounce_end_seconds = .13, bounce_seconds = .055, decay_seconds = .035;
    if (t <= t0) return a;
    if (t < t1) {
        const double x = (t - t0) / (t1 - t0);
        return a + (b - a) * x * x;
    }
    const double u = t - t1;
    if (u >= bounce_end_seconds || bounce <= 0) return b;
    const double fade = 1 - (u / bounce_end_seconds) * (u / bounce_end_seconds);
    const double size = bounce * std::abs(sine(180 * u / bounce_seconds)) * std::exp(-u / decay_seconds);
    return b + (a > b ? 1 : -1) * size * fade;
}

// bunnyfly.ts flick: the wrist turned about the knife's pins.
inline void flick(KnifePose &pose, double degrees) {
    pose.wrist[2] += -.89 * degrees;
    pose.wrist[0] += .54 * degrees;
}

// bunnyfly.ts idlePlay: the fingers fan the bite handle out and pull it home, later the thumb rubs over the pin bolt.
inline void bunnyfly_fan(double f, double w, KnifePose &pose) {
    constexpr std::array<double, gripping_fingers> fan_share = {.42, .68, .76, .8};
    constexpr double handle_out_degrees = 34, latch_off_degrees = 58;
    const double open = f < .56 ? smooth_step((f - .1) / .34) : swing(f, .56, .7, 1, 0, .11);
    pose.joints[1] = handle_out_degrees * w * open;
    pose.joints[2] = w
                     * (f < .8 ? latch_off_degrees * smooth_step((f - .02) / .16) * (1 - .25 * open)
                               : swing(f, .8, .9, latch_off_degrees, 0, 5));
    const double fan = w * smooth_step((f - .02) / .27) * (1 - smooth_step((f - .6) / .2));
    for (size_t i = 0; i < gripping_fingers; i++)
        pose.fingers[i] = fan * fan_share[i];
    const double tick = sine(180 * clamp_unit((f - .5) / .4)) * w;
    pose.thumb[0] -= 3 * fan;
    flick(pose, 2.6 * fan - 3 * tick);
    pose.arm_offset[2] -= .5 * fan;
}

inline void bunnyfly(double rest, double w, KnifePose &pose) {
    constexpr double every_seconds = 17, fan_at = 4.5, fan_seconds = 1.05, thumb_at = 12.5, thumb_seconds = 1.25;
    const double fan = phase(rest, every_seconds, fan_at, fan_seconds);
    if (fan > 0) return bunnyfly_fan(fan * fan_seconds, w, pose);
    const double q = phase(rest, every_seconds, thumb_at, thumb_seconds);
    if (q <= 0) return;
    const double up = sine(180 * q), lift = w * up * up, stroke = w * sine(360 * q) * up;
    pose.thumb[0] += -7 * lift + 3 * stroke;
    pose.thumb[1] += -9 * lift;
    pose.thumb[2] += -6 * lift + 4 * stroke;
}

// snips.ts: snip, snip.
inline void snips(double rest, double w, KnifePose &pose) {
    constexpr double every_seconds = 10, at = 4.5, length = .9, second_snip = .42, loosen_degrees = 46;
    const double q = phase(rest, every_seconds, at, length) * length;
    if (q < 0) return;
    const double u = q < second_snip ? q : q - second_snip;
    const double open = w * 11 * rise(u, .02, .26) * (1 - rise(u, .28, .35));
    pose.joints[0] = open;
    pose.loosen = std::max(pose.loosen, open / loosen_degrees);
    pose.arm_offset[2] -= w * .25 * hump(q, 0, .85);
}

// karrotbit.ts: the fingers let go and it rocks on its ring, out and back, and once more, less.
inline void karrotbit(double rest, double w, KnifePose &pose) {
    constexpr double every_seconds = 11, at = 4.5, length = 1.3, ring_z = -1.42;
    const double q = phase(rest, every_seconds, at, length);
    if (q < 0) return;
    const double open = w * rise(q, 0, .2) * (1 - rise(q, .72, 1));
    pose.knife = turn_in_hand({1, 0, 0}, w * 24 * sine(360 * q) * sine(180 * q) * (1 - .35 * q), {0, 0, ring_z});
    pose.loosen = .6 * open;
    pose.arm_offset[2] -= .35 * open;
}

// bayonet.ts idleSway: a slow figure-eight of the wrist.
inline void sway(double amount, double clock, KnifePose &pose) {
    constexpr double wrap_seconds = 3600;
    const double now = std::fmod(clock, wrap_seconds);
    pose.wrist[0] += amount * std::sin(now * 1.3);
    pose.wrist[1] += amount * .6 * std::sin(now * .65 + .8);
}

// brush.ts: the bristles drift behind the sway.
inline void brush(double clock, KnifePose &pose) {
    constexpr double wrap_seconds = 3600, drift_degrees = 1.2;
    pose.joints[0] = drift_degrees * std::sin(std::fmod(clock, wrap_seconds) * 1.3 + .9);
}

// bunnyfly.ts drawArm at t seconds into the draw, by w. `k` is what reduced motion leaves of it.
inline void draw_arm(double t, double w, double k, KnifePose &pose) {
    const double low = 1 - clamp_unit(t / .2), below = low * low * low;
    const double over = hump(t, .12, .32), show = 1 - smooth_step((t - .44) / .34);
    const double landing = clamp_unit((t - .41) / (.66 - .41));
    const double land = k * sine(180 * landing) * std::exp(-2.2 * landing) * 1.9;
    const double left = 1 - smooth_step((t - .12) / .36);
    pose.arm_offset[0] += w * (.6 * show - 2.5 * below);
    pose.arm_offset[1] += w * (1.7 * show - 2 * below);
    pose.arm_offset[2] += w * (.7 * show - 11.5 * below + .36 * over - .7 * land);
    pose.arm_turn[0] += w * (-7 * show + 3 * land);
    pose.arm_turn[1] += w * 13 * show;
    pose.arm_turn[2] += w * 40 * show;
    pose.left[0] -= w * 2 * left;
    pose.left[1] += w * left;
    pose.left[2] -= w * 7.5 * left;
    flick(pose, -14 * k * w * below);
}

}  // namespace knife_play

struct KnifePlayInput {
    // In its idle; otherwise a swing is under way and only what is still leaving the hand shows.
    bool idle = true;
    // The viewmodel's clock, and how much idle play shows (Bob and reduced motion, 0..1).
    double clock = 0, amount = 1;
    bool reduced_motion = false;
};

// The pose to lay over the held knife when idle, or over a swing's own pose.
inline KnifePose knife_play_pose(const KnifeRest &rest, const KnifeRestClock &time, const KnifePlayInput &in) {
    // knives/bayonet.ts: how much of a knife's own flourish is left under reduced motion.
    constexpr double reduced_flourish = .4;
    const double flourish = in.reduced_motion ? reduced_flourish : 1;
    KnifePose pose;
    if (in.idle) {
        pose.arm_offset = rest.arm_offset;
        pose.arm_turn = rest.arm_turn;
        pose.wrist = rest.wrist;
        knife_play::sway(rest.sway * flourish, in.clock, pose);
        if (rest.own_play == OwnPlay::brush && !in.reduced_motion) knife_play::brush(in.clock, pose);
    }
    if (const double w = smooth_step(time.rest_weight) * std::min(1., in.amount); w > 0) {
        if (rest.own_play == OwnPlay::bunnyfly) knife_play::bunnyfly(time.rest_seconds, w, pose);
        if (rest.own_play == OwnPlay::snips && in.idle) knife_play::snips(time.rest_seconds, w, pose);
        if (rest.own_play == OwnPlay::karrotbit && in.idle) knife_play::karrotbit(time.rest_seconds, w, pose);
        knife_play::habits(rest.habits, time.rest_seconds, w, pose);
    }
    if (rest.own_draw && time.draw_weight > 0)
        knife_play::draw_arm(time.draw_seconds, smooth_step(time.draw_weight), flourish, pose);
    return pose;
}

inline bool moves(const Vec3 &v) {
    return v[0] || v[1] || v[2];
}

// A view-space turn (pitch, yaw, roll) about a point.
inline Matrix34 turn_about(const Vec3 &degrees, const Vec3 &pivot) {
    Matrix34 m{};
    angle_matrix(degrees[0], degrees[1], degrees[2], 0, 0, 0, m);
    for (size_t row = 0; row < 3; row++)
        m[row * 4 + 3] = float(
                pivot[row] - (m[row * 4] * pivot[0] + m[row * 4 + 1] * pivot[1] + m[row * 4 + 2] * pivot[2])
        );
    return m;
}

// The right arm moved as one (hold.ts apply): rolled about the forearm through the wrist, turned about the elbow, then
// shifted.
inline void move_arm(const KnifeRig &rig, std::span<float> world, const Vec3 &offset, const Vec3 &turn) {
    if (!moves(offset) && !moves(turn)) return;
    const Vec3 wrist = position(world, rig.hand_bone), elbow = position(world, rig.arm_bone);
    const auto roll = rotate_about(normalize(subtract(wrist, elbow)), turn[2] * radians_per_degree, wrist);
    auto swing = turn_about({turn[0], turn[1], 0}, elbow);
    for (size_t row = 0; row < 3; row++)
        swing[row * 4 + 3] += float(offset[row]);
    const auto moved = concat(swing, roll);
    move_rigidly(world, moved, rig.right_arm);
}

inline void turn_wrist(const KnifeRig &rig, std::span<float> world, const Vec3 &turn) {
    if (!moves(turn)) return;
    const Vec3 wrist = position(world, rig.hand_bone);
    const auto whole = turn_about(turn, wrist);
    move_rigidly(world, whole, rig.hand);
    move_rigidly(world, whole, rig.knife);
    // The wrist's twist bones take half the bend, so the cuff follows the hand.
    move_rigidly(world, turn_about(scale(turn, .5), wrist), rig.helper);
}

// A finger curled from the bind pose (hold.ts handFrame curl), on the hand where it is now.
inline void place_finger(
        const KnifeRig &rig, std::span<float> world, Finger finger, const Vec3 &curl, double spread, double oppose
) {
    const auto &chain = rig.fingers[size_t(finger)];
    const std::span<const float> bind = rig.bind;
    const auto hand = hand_frame(rig, bind);
    const Vec3 first = position(bind, chain[0]), along = normalize(subtract(position(bind, chain[1]), first));
    const Vec3 axis = normalize(cross(finger == Finger::thumb ? along : hand.axis, hand.normal));
    Matrix34 bent = spread ? rotate_about(hand.normal, spread * radians_per_degree, first) : identity34;
    // From the bind pose to the hand now.
    Matrix34 to_hand{};
    concat_at(
            world.data() + size_t(rig.hand_bone) * floats_per_bone,
            rig.inverse_bind.data() + size_t(rig.hand_bone) * floats_per_bone,
            to_hand.data()
    );
    for (size_t k = 0; k < chain.size(); k++) {
        bent = concat(bent, rotate_about(axis, curl[k] * radians_per_degree, position(bind, chain[k])));
        if (k == 0 && oppose) bent = concat(bent, rotate_about(along, oppose * radians_per_degree, first));
        const size_t at = size_t(chain[k]) * floats_per_bone;
        concat_at(concat(to_hand, bent).data(), bind.data() + at, world.data() + at);
    }
}

inline void open_fingers(const KnifeRig &rig, std::span<float> world, const KnifeGrip &grip, const KnifePose &pose) {
    // hold.ts LOOSE: the curl of a finger that has let go; the index goes a little less far with the others.
    constexpr Vec3 loose = {4, 14, 10};
    constexpr double index_share = .85;
    constexpr std::array order = {Finger::index, Finger::middle, Finger::ring, Finger::pinky};
    if (pose.loosen <= 0 && std::ranges::none_of(pose.fingers, [](double open) { return open != 0; })) return;
    const double all = std::min(1., pose.loosen);
    for (size_t i = 0; i < gripping_fingers; i++) {
        const double open = std::max(i == 0 ? all * index_share : all, std::min(1., pose.fingers[i]));
        const auto &held = grip.curls[i];
        place_finger(rig, world, order[i], add(held, scale(subtract(loose, held), open)), grip.spread[i], 0);
    }
}

// Lays `pose` over a held knife (bone-to-model matrices).
inline void apply_knife_pose(
        const KnifeRig &rig,
        std::span<float> world,
        const KnifeGrip &grip,
        const KnifePose &pose,
        std::span<const int> joints
) {
    move_arm(rig, world, pose.arm_offset, pose.arm_turn);
    turn_wrist(rig, world, pose.wrist);
    open_fingers(rig, world, grip, pose);
    if (moves(pose.left)) {
        const Matrix34 shift = {
                1, 0, 0, float(pose.left[0]), 0, 1, 0, float(pose.left[1]), 0, 0, 1, float(pose.left[2])
        };
        move_rigidly(world, shift, rig.left_arm);
    }
    if (moves(pose.thumb))
        place_finger(
                rig, world, Finger::thumb, add(grip.thumb, pose.thumb), grip.thumb_spread, grip.thumb_oppose
        );
    if (pose.knife) {
        float *handle = world.data() + size_t(rig.knife_handle) * floats_per_bone;
        Matrix34 before{}, moved{};
        std::copy_n(handle, floats_per_bone, before.data());
        concat_at(before.data(), pose.knife->data(), moved.data());
        // Everything on the knife follows its handle: its moving parts too.
        Matrix34 back{};
        invert_rigid(before.data(), back.data());
        move_rigidly(world, concat(moved, back), rig.knife);
    }
    if (std::ranges::any_of(pose.joints, [](double angle) { return angle != 0; }))
        apply_part_angles(rig, world, joints, std::span(pose.joints).first(joints.size()));
}

}  // namespace native_vm
