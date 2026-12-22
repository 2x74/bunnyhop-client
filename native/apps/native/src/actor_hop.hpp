#pragma once
// What a hop does to the bunny's body over the CS:S animations (web player/bunny/hop-shape.ts, carve.ts and
// knife-grip.ts, v0.1.0):
//   shape   the hop's beats, all from the vertical speed: the chest lifts and the legs trail on the way up, the body
//           folds over the knees at the top, the arms go out and the feet reach on the way down. The ears follow.
//   carve   the upper body bends further into a banked strafe than the hips, the head stays nearly level, and neither
//           arm swings out with the roll.
//   grip    the right hand's thumb and fingers closed round the knife's handle, rigid with the hand.
// Presentation only, on the skinning matrices (3x4 rows, model space, z up). Nothing here allocates per frame.
#include "actor_posture.hpp"
#include <span>

namespace native_actor_anim {

// One value per beat of a hop: open (the way up), tuck (over the top) and reach (the way down).
using HopBeats = std::array<double, 3>;

// hop-shape.ts HOP_SHAPE. Degrees for the chest, arms and toes (+ = up), units for the feet.
struct HopTable {
    double takeoff_speed = 301.993, beat_rate = 15, in_rate = 16, out_rate = 9, arms_rate = 10;
    HopBeats chest{11, -15, 3}, arms{-26, 24, 0}, arms_out{4, 6, 3};
    // How far the forearms open, toward ahead, out and up.
    HopBeats elbow{.2, 0, .12};
    std::array<double, 3> open_direction{.45, .85, -.25};
    double head_share = .75;
    HopBeats legs{-9, 1, 8}, legs_lift{-1.6, 2.4, -.6}, toes{-16, 12, 16};
    double full_trail_speed = 380;
    // + pricked up, - laid back.
    HopBeats ears{-.12, .1, .6};
    double fall_arms_out = 20, crouched_share = .35, squash_hold = .75;
};

inline constexpr HopTable hop_table{};

inline double hop_smooth01(double x) {
    const double t = std::clamp(x, 0., 1.);
    return t * t * (3 - 2 * t);
}

// The beats' weights at a vertical speed, and how far into a long fall it is (0..1).
struct HopPhase {
    HopBeats beats{};
    double fall = 0;
};

inline HopPhase hop_phase(double vertical_speed) {
    constexpr double quiet = .12, open_span = .6, reach_span = .7, fall_span = 2;
    const double u = vertical_speed / hop_table.takeoff_speed;
    HopPhase out;
    out.beats[0] = hop_smooth01((u - quiet) / open_span);
    out.beats[2] = hop_smooth01((-u - quiet) / reach_span);
    out.beats[1] = 1 - std::max(out.beats[0], out.beats[2]);
    out.fall = hop_smooth01((-u - 1) / fall_span);
    return out;
}

// A bone's posed joint (model space) from its skinning matrix (posture.ts jointOf).
inline std::array<double, 3> posed_joint(const std::vector<float> &skin, const std::vector<float> &bind, int bone) {
    const size_t o = size_t(bone) * 12;
    const double x = bind[o + 3], y = bind[o + 7], z = bind[o + 11];
    std::array<double, 3> out{};
    for (size_t r = 0; r < 3; r++) {
        const float *row = skin.data() + o + r * 4;
        out[r] = double(row[0]) * x + double(row[1]) * y + double(row[2]) * z + double(row[3]);
    }
    return out;
}

// Turns the bones `sub` about `bone`'s posed joint so the way to `child`'s joint goes `share` of the way round to the
// direction `toward` (posture.ts turnToward).
inline void turn_toward(
        std::vector<float> &skin,
        const std::vector<float> &bind,
        const std::vector<int> &sub,
        int bone,
        int child,
        const std::array<double, 3> &toward,
        double share
) {
    if (share <= 0 || bone < 0 || child < 0) return;
    constexpr double parallel = 1e-6;
    const auto pivot = posed_joint(skin, bind, bone), end = posed_joint(skin, bind, child);
    const double dx = end[0] - pivot[0], dy = end[1] - pivot[1], dz = end[2] - pivot[2];
    const double from_length = std::hypot(dx, dy, dz), to_length = std::hypot(toward[0], toward[1], toward[2]);
    if (from_length < parallel || to_length < parallel) return;
    double kx = dy * toward[2] - dz * toward[1], ky = dz * toward[0] - dx * toward[2];
    double kz = dx * toward[1] - dy * toward[0];
    const double sine = std::hypot(kx, ky, kz);
    if (sine < parallel * from_length * to_length) return;
    kx /= sine;
    ky /= sine;
    kz /= sine;
    const double angle = std::atan2(sine, dx * toward[0] + dy * toward[1] + dz * toward[2]) * share;
    const double c = std::cos(angle), s = std::sin(angle), t = 1 - c;
    std::array<float, 12> m = {
            float(t * kx * kx + c),
            float(t * kx * ky - s * kz),
            float(t * kx * kz + s * ky),
            0,
            float(t * kx * ky + s * kz),
            float(t * ky * ky + c),
            float(t * ky * kz - s * kx),
            0,
            float(t * kx * kz - s * ky),
            float(t * ky * kz + s * kx),
            float(t * kz * kz + c),
            0
    };
    for (size_t k = 0; k < 3; k++)
        m[k * 4 + 3] =
                float(pivot[k] - (m[k * 4] * pivot[0] + m[k * 4 + 1] * pivot[1] + m[k * 4 + 2] * pivot[2]));
    for (int i : sub)
        apply_turn(m.data(), skin.data() + size_t(i) * 12);
}

// The limbs the hop moves besides the upper body: the forearms toward their hands, and the feet with their toes.
struct HopLimbs {
    std::array<int, 2> forearms{-1, -1}, hands{-1, -1}, feet{-1, -1};
    std::array<std::vector<int>, 2> sub_forearms, sub_feet;

    HopLimbs() = default;

    HopLimbs(const std::vector<std::string> &names, const std::vector<int> &parents, int cs_bones) {
        const std::array<std::string, 2> sides = {"L_", "R_"};
        for (size_t i = 0; i < sides.size(); i++) {
            forearms[i] = biped_bone(names, sides[i] + "Forearm");
            hands[i] = biped_bone(names, sides[i] + "Hand");
            feet[i] = biped_bone(names, sides[i] + "Foot");
            sub_forearms[i] = bone_subtree(parents, cs_bones, forearms[i]);
            sub_feet[i] = bone_subtree(parents, cs_bones, feet[i]);
        }
    }
};

// What the hop's shape reads each frame.
struct HopInput {
    double dt = 0;
    // `on`: the CS:S animations pose the body by themselves. `ballistic`: off the ground under gravity.
    bool snap = false, on = true, ballistic = false, crouched = false;
    std::array<double, 3> velocity{};
    // The feet's yaw (degrees), for which way the legs trail.
    double yaw = 0;
    // The bounce's squash now (FollowThrough::load), which holds the opening back.
    double load = 0;
    // An inspect poses the arms, so the hop leaves them to it.
    bool arms_busy = false;
    // The reduced-motion scale.
    double motion = 1;
};

class HopShape {
public:
    // The ankles' offset in the air (model units: ahead, left, up), what the ears want on top of rest, and how much of
    // the arms the hop has.
    std::array<double, 3> air{};
    double ear_lift = 0, arms_weight = 1;

    void update(const HopInput &in) {
        const auto &h = hop_table;
        const auto ease = [&](double current, double target, double rate) {
            return posture_ease(current, target, rate, in.dt, in.snap);
        };
        const double want = in.on && in.ballistic ? in.motion : 0;
        weight = ease(weight, want, want > weight ? h.in_rate : h.out_rate);
        arms_weight = ease(arms_weight, in.arms_busy ? 0 : 1, h.arms_rate);
        auto phase = hop_phase(in.velocity[2]);
        // The bounce first, then the opening.
        phase.beats[0] *= 1 - h.squash_hold * std::clamp(in.load, 0., 1.);
        for (size_t i = 0; i < beats.size(); i++)
            beats[i] = ease(beats[i], phase.beats[i], h.beat_rate);
        fall = ease(fall, phase.fall, h.beat_rate);
        trail_legs(in, weight * (in.crouched ? h.crouched_share : 1));
        ear_lift = mix(h.ears) * weight;
    }

    // The upper body.
    void apply(
            std::vector<float> &skin, const std::vector<float> &bind, const UpperBody &body, const HopLimbs &limbs
    ) const {
        double ax = 0, ay = 0;
        if (weight < unseen || !body.valid() || !body.chest_axis(skin, ax, ay)) return;
        const auto &h = hop_table;
        const double chest = mix(h.chest) * weight;
        turn_level(skin, bind, body.sub1, body.spine1, ax, ay, chest * .5);
        turn_level(skin, bind, body.sub2, body.spine2, ax, ay, chest * .5);
        turn_level(skin, bind, body.sub_head, body.head, ax, ay, -chest * h.head_share);
        if (arms_weight <= 0) return;
        // The way ahead, across the chest's level axis.
        const double hx = -ay, hy = ax, k = weight * arms_weight;
        const double up = mix(h.arms) * k, out = (mix(h.arms_out) + h.fall_arms_out * fall) * k;
        for (size_t i = 0; i < body.arms.size(); i++) {
            const double side = i == 0 ? 1 : -1;
            turn_level(skin, bind, body.sub_arms[i], body.arms[i], ax, ay, up);
            turn_level(skin, bind, body.sub_arms[i], body.arms[i], hx, hy, out * side);
            const double ahead = h.open_direction[0], left = h.open_direction[1] * side;
            const std::array<double, 3> open = {hx * ahead - hy * left, hy * ahead + hx * left, h.open_direction[2]};
            const double elbow = mix(h.elbow) * k;
            turn_toward(skin, bind, limbs.sub_forearms[i], limbs.forearms[i], limbs.hands[i], open, elbow);
        }
    }

    // The toes, after the legs (the leg layer keeps the animation's feet).
    void apply_feet(std::vector<float> &skin, const std::vector<float> &bind, const HopLimbs &limbs) const {
        if (weight < unseen) return;
        const double degrees = mix(hop_table.toes) * weight;
        for (size_t i = 0; i < limbs.feet.size(); i++)
            turn_level(skin, bind, limbs.sub_feet[i], limbs.feet[i], 0, -1, degrees);
    }

private:
    static constexpr double unseen = 1e-3;
    double weight = 0, fall = 0;
    HopBeats beats{};

    double mix(const HopBeats &values) const {
        return values[0] * beats[0] + values[1] * beats[1] + values[2] * beats[2];
    }

    void trail_legs(const HopInput &in, double share) {
        const auto &h = hop_table;
        const double speed = std::hypot(in.velocity[0], in.velocity[1]);
        const double per_speed = speed > 1 ? std::min(1., speed / h.full_trail_speed) / speed : 0;
        const double trail = per_speed * mix(h.legs) * share;
        const double yaw = in.yaw / posture_degrees_per_radian;
        const double c = std::cos(yaw), s = std::sin(yaw);
        air = {(in.velocity[0] * c + in.velocity[1] * s) * trail,
               (-in.velocity[0] * s + in.velocity[1] * c) * trail,
               mix(h.legs_lift) * share};
    }
};

// The body bending into a strafe over the whole-body bank (carve.ts). `bank`: the body's roll (degrees, + = to its
// right); `arms_weight`: how much of the arms' part.
inline void apply_carve(
        std::vector<float> &skin, const std::vector<float> &bind, const UpperBody &body, double bank, double arms_weight
) {
    // Shares of the bank: the chest's extra roll, what the head gives back of the whole roll, and the arms (the
    // outside one hangs, the inside one drops).
    constexpr double unseen_degrees = .05, chest_share = .7, head_share = .72, outside_arm = -.6, inside_arm = .5;
    if (std::abs(bank) < unseen_degrees || !body.valid()) return;
    const double chest = bank * chest_share;
    turn_level(skin, bind, body.sub1, body.spine1, 1, 0, chest * .5);
    turn_level(skin, bind, body.sub2, body.spine2, 1, 0, chest * .5);
    turn_level(skin, bind, body.sub_head, body.head, 1, 0, -(bank + chest) * head_share);
    if (arms_weight <= 0) return;
    for (size_t i = 0; i < body.arms.size(); i++) {
        const double side = i == 0 ? 1 : -1, out = bank * side;
        const double degrees = out * (out > 0 ? outside_arm : inside_arm) * side * arms_weight;
        turn_level(skin, bind, body.sub_arms[i], body.arms[i], 1, 0, degrees);
    }
}

// The right hand's thumb, index and mitt posed as a fist on the hand (knife-grip.ts): each digit bone's matrix over the
// hand's, made once from the bind pose.
class KnifeGrip {
public:
    KnifeGrip() = default;

    KnifeGrip(const std::vector<std::string> &names, const std::vector<float> &bind) {
        hand = biped_bone(names, "R_Hand");
        if (hand < 0) return;
        // Per digit, each segment's direction root to tip in the hand's bind frame: x along the fingers, -y the palm's
        // side, -z the thumb's side.
        struct Digit {
            const char *name;
            std::array<Vec, 3> directions;
        };

        constexpr std::array<Digit, 3> fist = {
                Digit{"R_Finger1", {Vec{.95, -.3, 0}, Vec{.05, -.97, .22}, Vec{-.86, -.45, .22}}},
                Digit{"R_Finger2", {Vec{.84, -.54, 0}, Vec{-.1, -.98, .12}, Vec{-.93, -.34, .1}}},
                Digit{"R_Finger0", {Vec{.76, -.64, -.1}, Vec{.93, -.36, .05}, Vec{.96, .02, .28}}},
        };
        for (size_t digit = 0; digit < fist.size(); digit++) {
            const std::string root = fist[digit].name;
            const std::array<int, 3> chain = {
                    biped_bone(names, root), biped_bone(names, root + "1"), biped_bone(names, root + "2")
            };
            if (std::find(chain.begin(), chain.end(), -1) != chain.end()) {
                hand = -1;
                return;
            }
            close_digit(bind, chain, fist[digit].directions, digit * chain.size());
        }
    }

    // Writes the digits' skinning matrices from the hand's.
    void apply(std::vector<float> &skin) const {
        if (hand < 0) return;
        const float *h = skin.data() + size_t(hand) * 12;
        for (const auto &segment : segments) {
            std::array<float, 12> m = segment.pose;
            apply_turn(h, m.data());
            std::copy(m.begin(), m.end(), skin.begin() + long(segment.bone) * 12);
        }
    }

private:
    using Vec = std::array<double, 3>;

    struct Segment {
        int bone = 0;
        std::array<float, 12> pose{};
    };

    int hand = -1;
    std::array<Segment, 9> segments;

    static Vec unit(const Vec &v) {
        const double length = std::hypot(v[0], v[1], v[2]), by = length > 0 ? length : 1;
        return {v[0] / by, v[1] / by, v[2] / by};
    }

    static Vec minus(const Vec &a, const Vec &b) { return {a[0] - b[0], a[1] - b[1], a[2] - b[2]}; }

    // The shortest rotation taking unit a to unit b, as 3x3 rows.
    static std::array<double, 9> swing_between(const Vec &a, const Vec &b) {
        const double x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
        const double c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2], k = 1 / (1 + c);
        return {x * x * k + c,
                x * y * k - z,
                x * z * k + y,
                x * y * k + z,
                y * y * k + c,
                y * z * k - x,
                x * z * k - y,
                y * z * k + x,
                z * z * k + c};
    }

    static Vec turned(const std::array<double, 9> &r, const Vec &v) {
        return {r[0] * v[0] + r[1] * v[1] + r[2] * v[2],
                r[3] * v[0] + r[4] * v[1] + r[5] * v[2],
                r[6] * v[0] + r[7] * v[1] + r[8] * v[2]};
    }

    void close_digit(
            const std::vector<float> &bind,
            const std::array<int, 3> &chain,
            const std::array<Vec, 3> &directions,
            size_t first
    ) {
        const auto at = [&](size_t k) {
            const size_t o = size_t(chain[k]) * 12;
            return Vec{bind[o + 3], bind[o + 7], bind[o + 11]};
        };
        const float *h = bind.data() + size_t(hand) * 12;
        Vec joint = at(0);
        for (size_t k = 0; k < chain.size(); k++) {
            // The last segment runs on along the one before it, like the hand's mesh.
            const bool last = k + 1 == chain.size();
            const Vec along = last ? minus(at(k), at(k - 1)) : minus(at(k + 1), at(k));
            const Vec &d = directions[k];
            Vec wanted{};
            for (size_t r = 0; r < 3; r++)
                wanted[r] = h[r * 4] * d[0] + h[r * 4 + 1] * d[1] + h[r * 4 + 2] * d[2];
            const auto R = swing_between(unit(along), unit(wanted));
            const Vec carried = turned(R, at(k));
            auto &segment = segments[first + k];
            segment.bone = chain[k];
            for (size_t r = 0; r < 3; r++) {
                for (size_t c = 0; c < 3; c++)
                    segment.pose[r * 4 + c] = float(R[r * 3 + c]);
                segment.pose[r * 4 + 3] = float(joint[r] - carried[r]);
            }
            const Vec step = turned(R, along);
            joint = {joint[0] + step[0], joint[1] + step[1], joint[2] + step[2]};
        }
    }
};

}  // namespace native_actor_anim
