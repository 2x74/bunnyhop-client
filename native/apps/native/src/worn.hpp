#pragma once
// What else the bunny wears (web player/bunny/wear.ts, loadout.ts "worn"): a tail, a sock on an ear, slippers, a scarf
// or leg warmers. The meshes and their hanging bones come from the website at build time (export-worn.ts); this is
// which one a loadout draws, and the springs those bones hang on. Nothing here allocates per frame.
#include "actor_springs.hpp"
#include "back_slot.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <nlohmann/json.hpp>
#include <optional>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace native_worn {

using Vec = std::array<double, 3>;

// The most hanging bones one item has (the scarf's six), with a little room.
inline constexpr size_t max_bones = 8;
inline constexpr size_t floats_per_bone = 12;

// One hanging bone (wear.ts Dangle): where it is hinged, which way it points at rest, and what pulls it.
struct Dangle {
    // The rig bone it hangs from, or (from the rig's count on) an earlier bone of the same item.
    size_t carrier = 0;
    // Hinge and unit rest direction, bind space.
    Vec at{}, direction{};
    // Its spring's angular frequency (rad/s) and damping ratio.
    double omega = 0, zeta = 0;
    // Gravity's pull and the wind's, and how far a sudden vertical speed change throws it.
    double gravity = 0, wind = 0, jolt = 0;
    // Where it points in the air instead.
    std::optional<Vec> in_air;
    // The largest angle from rest (rad).
    double max_angle = 0;

    // Kept on this side of the body: dot(direction, normal) >= least, bind space.
    struct Stop {
        Vec normal{};
        double least = 0;
    };

    std::optional<Stop> stop;

    // Samples of the shirt under the chain, skinned by the body rather than by the pendant.
    struct Clearance {
        double length;
        Vec point, normal;
        std::vector<std::pair<size_t, double>> weights;
    };
    std::vector<Clearance> clear;

    // A ripple in the wind: angle (rad) at 1000 u/s, turns a second, phase along the chain.
    std::optional<Vec> flutter;
};

inline Dangle parse_dangle(const nlohmann::json &raw) {
    Dangle out;
    out.carrier = raw.at("carrier");
    out.at = raw.at("at");
    out.direction = raw.at("dir");
    out.omega = raw.at("w");
    out.zeta = raw.at("z");
    out.gravity = raw.at("g");
    out.wind = raw.at("wind");
    out.jolt = raw.at("jolt");
    out.max_angle = raw.at("max");
    if (raw.contains("air")) out.in_air = raw["air"].get<Vec>();
    if (raw.contains("stop")) out.stop = Dangle::Stop{raw["stop"].at("n"), raw["stop"].at("min")};
    if (raw.contains("clear")) {
        for (const auto &sample : raw.at("clear")) {
            Dangle::Clearance c{sample.at("l"), sample.at("p"), sample.at("n"), {}};
            if (c.length <= 0) throw std::runtime_error("Invalid chain clearance");
            for (const auto &w : sample.at("w"))
                c.weights.emplace_back(w.at(0).get<size_t>(), w.at(1).get<double>());
            out.clear.push_back(std::move(c));
        }
    }
    if (raw.contains("flutter")) out.flutter = raw["flutter"].get<Vec>();
    return out;
}

// A mesh with its hanging bones. Its vertices name them from the pose's bone `first_bone` on.
struct Item {
    std::string mesh;
    std::vector<Dangle> bones;
};

// What the exported viewmodels.json holds of them: every item at every fit it is drawn at.
class Catalog {
public:
    void load(const nlohmann::json &raw) {
        first_bone = raw.at("firstBone");
        for (const auto &[mesh, bones] : raw.at("bones").items()) {
            Item item{mesh, {}};
            for (const auto &bone : bones)
                item.bones.push_back(parse_dangle(bone));
            if (item.bones.size() > max_bones) throw std::runtime_error("Worn item with too many bones: " + mesh);
            items_.emplace(mesh, std::move(item));
        }
        for (const auto &[key, mesh] : raw.at("fits").items())
            fits_.emplace(key, &items_.at(mesh.get<std::string>()));
    }

    // The item at a fit (fit_key), or null for one this build doesn't have or that isn't drawn there.
    const Item *find(const std::string &key) const {
        const auto found = fits_.find(key);
        return found == fits_.end() ? nullptr : found->second;
    }

    // Where the hanging bones start in a pose: after the bunny's rig and the gun's two.
    size_t first_bone = 0;

private:
    std::unordered_map<std::string, Item> items_;
    std::unordered_map<std::string, const Item *> fits_;
};

// What else is on the back (wear.ts wearOver): an item there, the Robe (over the seat too), or the medal (on the
// chest).
inline std::string_view over_of(std::string_view back) {
    if (back.empty()) return "none";
    if (back == native_back::robe_item) return "robe";
    return back == native_back::medal_item ? "medal" : "back";
}

// wear.ts wearKey. The build only tells the standard bunny apart, as with its body mesh.
inline std::string
fit_key(std::string_view id, std::string_view look, std::string_view body, bool hood_down, std::string_view back) {
    std::string key(id);
    key += '|';
    key += look;
    key += '|';
    key += look == "bunny" ? body : "classic";
    key += hood_down ? "|down|" : "|up|";
    key += over_of(back);
    return key;
}

// How the Loadout's tile frames an accessory (web notify/item3d-scenes.ts WORN_AT with the tile's three-quarter turn):
// the way the feet point, and the height, the step forward and the half size of what is shown, in units.
struct CloseUp {
    std::string_view id;
    float yaw_degrees, height, forward, radius;
};

inline constexpr std::array<CloseUp, 5> close_ups{{
        {"wear-cottontail", 21.4f, 38, -10, 13},
        {"wear-odd-sock", 261.4f, 81, 8, 13},
        {"wear-slippers", 271.4f, 6, 10, 11.5f},
        {"wear-scarf", 261.4f, 56.5f, 0, 13.5f},
        {"wear-relay", 271.4f, 11, 8, 13},
}};

inline const CloseUp *close_up(std::string_view id) {
    const auto found = std::ranges::find(close_ups, id, &CloseUp::id);
    return found == close_ups.end() ? nullptr : &*found;
}

// The worn item of a loadout's continuation (loadout.ts unpackLoadoutExt): "<charm>;<charm options>;<worn>", with empty
// fields before it when there is no charm.
inline std::string_view worn_id(std::string_view continuation) {
    constexpr size_t longest = 200;
    if (continuation.size() > longest) return {};
    for (int field = 0; field < 2; ++field) {
        const auto split = continuation.find(';');
        if (split == std::string_view::npos) return {};
        continuation.remove_prefix(split + 1);
    }
    return continuation.substr(0, continuation.find(';'));
}

// What the hanging parts read each frame.
struct MotionInput {
    double dt = 0;
    // `still`: Potato holds them at rest.
    bool snap = false, still = false, grounded = true;
    // The body's yaw (degrees), its velocity and the visual clock.
    double yaw = 0;
    std::array<double, 3> velocity{};
    double seconds = 0;
    // The reduced-motion scale.
    double motion = 1;
};

// The springs of a worn item (wear.ts WearMotion).
class Motion {
public:
    // The hanging bones' skinning matrices (3x4 rows), as many as the item has.
    std::array<float, max_bones * floats_per_bone> skin{};

    void reset() { has_ = false; }

    // `rig`: the posed body's skinning matrices.
    void update(const std::vector<Dangle> &bones, std::span<const float> rig, const MotionInput &in) {
        const Frame frame = begin(in);
        const size_t rig_bones = rig.size() / floats_per_bone;
        for (size_t i = 0; i < std::min(bones.size(), max_bones); ++i) {
            const auto &bone = bones[i];
            const bool on_rig = bone.carrier < rig_bones;
            const float *carrier = on_rig ? rig.data() + bone.carrier * floats_per_bone
                                          : skin.data() + (bone.carrier - rig_bones) * floats_per_bone;
            swing(springs_[i], bone, frame, target_of(bone, carrier, frame, in), in.dt);
            auto direction = held_direction(springs_[i], bone, carrier, frame);
            if (!bone.clear.empty()) clear_shirt(direction, bone, carrier, rig);
            turn(carrier, bone, direction, skin.data() + i * floats_per_bone);
        }
    }

private:
    struct Spring {
        Vec at{}, speed{}, target{};
    };

    // What every bone of the item shares this frame.
    struct Frame {
        bool first = false;
        double cos_yaw = 1, sin_yaw = 0, jolt = 0, scale = 1;
        Vec wind{};
        double level_wind = 0;
    };

    std::array<Spring, max_bones> springs_{};
    double last_vertical_ = 0, air_ = 0;
    bool has_ = false;

    Frame begin(const MotionInput &in) {
        // Vertical speed changes under this are gravity's and the ground's, not a bounce's.
        constexpr double least_jolt = 60, air_rate = 9, land_rate = air_rate * 1.4;
        constexpr double fastest = 1100, wind_speed = 1000;
        Frame out;
        out.first = in.snap || !has_ || in.still;
        out.scale = in.still ? 0 : in.motion;
        const double yaw = in.yaw * native_back::pi / 180;
        out.cos_yaw = std::cos(yaw);
        out.sin_yaw = std::sin(yaw);
        out.jolt = out.first ? 0 : in.velocity[2] - last_vertical_;
        if (std::abs(out.jolt) < least_jolt) out.jolt = 0;
        last_vertical_ = in.velocity[2];
        const double airborne = in.grounded || in.still ? 0 : 1;
        air_ = out.first ? airborne
                         : air_ + (airborne - air_) * (1 - std::exp(-in.dt * (airborne ? air_rate : land_rate)));
        has_ = true;
        const double speed = std::hypot(in.velocity[0], in.velocity[1], in.velocity[2]);
        const double cap = speed > fastest ? fastest / speed : 1;
        for (size_t k = 0; k < 3; ++k)
            out.wind[k] = -in.velocity[k] * cap / wind_speed;
        out.level_wind = std::hypot(out.wind[0], out.wind[1]);
        return out;
    }

    // Where a bone wants to point, in the world: its rest direction, leaned toward its place in the air, then the
    // wind, gravity and a ripple.
    Vec target_of(const Dangle &bone, const float *carrier, const Frame &frame, const MotionInput &in) const {
        constexpr double least_ripple_wind = .02, side_rate = .73, side_phase = .8, side_share = .6;
        const double lift = bone.in_air ? air_ * (frame.scale < 1 ? .5 + .5 * frame.scale : 1) : 0;
        const Vec &rest = bone.direction, &up = bone.in_air ? *bone.in_air : rest;
        Vec leaned{};
        for (size_t k = 0; k < 3; ++k)
            leaned[k] = rest[k] + (up[k] - rest[k]) * lift;
        Vec model{};
        for (size_t r = 0; r < 3; ++r)
            model[r] = carrier[r * 4] * leaned[0] + carrier[r * 4 + 1] * leaned[1] + carrier[r * 4 + 2] * leaned[2];
        const double wind = bone.wind * frame.scale, gravity = bone.gravity * (1 - .85 * air_ * frame.scale);
        Vec out = {
                frame.cos_yaw * model[0] - frame.sin_yaw * model[1] + frame.wind[0] * wind,
                frame.sin_yaw * model[0] + frame.cos_yaw * model[1] + frame.wind[1] * wind,
                model[2] + frame.wind[2] * wind * .5 - gravity
        };
        if (bone.flutter && frame.level_wind > least_ripple_wind) {
            const auto &[angle, rate, phase] = *bone.flutter;
            const double size = angle * frame.level_wind * frame.scale, turn = native_back::pi * 2;
            const double up_down = std::sin((in.seconds * rate - phase) * turn) * size;
            const double sideways =
                    std::sin((in.seconds * rate * side_rate - phase * side_phase) * turn) * size * side_share;
            out[0] += -frame.wind[1] / frame.level_wind * sideways;
            out[1] += frame.wind[0] / frame.level_wind * sideways;
            out[2] += up_down;
        }
        return unit(out);
    }

    static void swing(Spring &spring, const Dangle &bone, const Frame &frame, const Vec &target, double dt) {
        if (frame.first) {
            spring.at = target;
            spring.speed = {};
        } else {
            spring.speed[2] -= frame.jolt * bone.jolt * bone.omega * frame.scale;
            for (size_t k = 0; k < 3; ++k)
                native_actor_anim::spring_ramp(
                        spring.at[k], spring.speed[k], spring.target[k], target[k], bone.omega, bone.zeta, dt
                );
            spring.at = unit(spring.at);
        }
        spring.target = target;
    }

    // The spring's direction back in the carrier's bind space, kept off the body.
    static Vec held_direction(const Spring &spring, const Dangle &bone, const float *carrier, const Frame &frame) {
        const Vec model = {
                frame.cos_yaw * spring.at[0] + frame.sin_yaw * spring.at[1],
                -frame.sin_yaw * spring.at[0] + frame.cos_yaw * spring.at[1],
                spring.at[2]
        };
        Vec out{};
        for (size_t c = 0; c < 3; ++c)
            out[c] = carrier[c] * model[0] + carrier[4 + c] * model[1] + carrier[8 + c] * model[2];
        if (!bone.stop) return out;
        const auto &[normal, least] = *bone.stop;
        const double side = out[0] * normal[0] + out[1] * normal[1] + out[2] * normal[2];
        if (side < least)
            for (size_t k = 0; k < 3; ++k)
                out[k] += (least - side) * normal[k];
        return out;
    }

    static Vec posed(const float *matrix, const Vec &v, bool point) {
        Vec result{};
        for (size_t r = 0; r < 3; ++r) {
            const float *a = matrix + 4 * r;
            result[r] = v[0] * a[0] + v[1] * a[1] + v[2] * a[2] + (point ? a[3] : 0);
        }
        return result;
    }

    static void clear_shirt(Vec &to, const Dangle &bone, const float *carrier, std::span<const float> rig) {
        const auto hinge = posed(carrier, bone.at, true);
        for (const auto &c : bone.clear) {
            Vec point{}, normal{};
            for (const auto &[joint, weight] : c.weights) {
                if (joint >= rig.size() / floats_per_bone) continue;
                const float *skin = rig.data() + joint * floats_per_bone;
                const auto p = posed(skin, c.point, true), n = posed(skin, c.normal, false);
                for (size_t k = 0; k < 3; ++k) {
                    point[k] += weight * p[k];
                    normal[k] += weight * n[k];
                }
            }
            const double length = std::hypot(to[0], to[1], to[2]);
            if (length > 0)
                for (double &v : to)
                    v /= length;
            const auto dir = posed(carrier, to, false);
            double depth = 0;
            for (size_t k = 0; k < 3; ++k)
                depth += (point[k] - hinge[k] - c.length * dir[k]) * normal[k];
            if (depth <= 0) continue;
            for (size_t k = 0; k < 3; ++k) {
                const double n = carrier[k] * normal[0] + carrier[4 + k] * normal[1] + carrier[8 + k] * normal[2];
                to[k] += depth / c.length * n;
            }
        }
    }

    // out = carrier * (the turn about the hinge taking the rest direction to `to`, at most the bone's largest angle).
    static void turn(const float *carrier, const Dangle &bone, const Vec &to, float *out) {
        constexpr double parallel = 1e-6;
        const Vec &d = bone.direction, &at = bone.at;
        Vec axis = {d[1] * to[2] - d[2] * to[1], d[2] * to[0] - d[0] * to[2], d[0] * to[1] - d[1] * to[0]};
        const double sine = std::hypot(axis[0], axis[1], axis[2]);
        double angle = std::atan2(sine, d[0] * to[0] + d[1] * to[1] + d[2] * to[2]);
        if (sine < parallel) {
            axis = {1, 0, 0};
            angle = 0;
        } else
            for (auto &value : axis)
                value /= sine;
        angle = std::min(angle, bone.max_angle);
        const auto &[x, y, z] = axis;
        const double c = std::cos(angle), s = std::sin(angle), t = 1 - c;
        const std::array<double, 9> r = {
                t * x * x + c,
                t * x * y - s * z,
                t * x * z + s * y,
                t * x * y + s * z,
                t * y * y + c,
                t * y * z - s * x,
                t * x * z - s * y,
                t * y * z + s * x,
                t * z * z + c
        };
        Vec p{};
        for (size_t row = 0; row < 3; ++row)
            p[row] = at[row] - (r[row * 3] * at[0] + r[row * 3 + 1] * at[1] + r[row * 3 + 2] * at[2]);
        for (size_t row = 0; row < 3; ++row) {
            const float *a = carrier + row * 4;
            for (size_t col = 0; col < 3; ++col)
                out[row * 4 + col] = float(a[0] * r[col] + a[1] * r[3 + col] + a[2] * r[6 + col]);
            out[row * 4 + 3] = float(a[0] * p[0] + a[1] * p[1] + a[2] * p[2] + a[3]);
        }
    }

    static Vec unit(const Vec &v) {
        const double length = std::hypot(v[0], v[1], v[2]), by = length > 0 ? length : 1;
        return {v[0] / by, v[1] / by, v[2] / by};
    }
};

}  // namespace native_worn
