// What else the bunny wears against the website's own (worn-oracle.ts): the mesh each loadout draws, and the hanging
// parts' springs frame by frame.
#include "base64.hpp"
#include "reduced_motion.hpp"
#include "worn.hpp"
#include <cmath>
#include <cstring>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

using J = nlohmann::json;
constexpr double skin_tolerance = 2e-5;

void check(bool ok, const std::string &what) {
    if (!ok) throw std::runtime_error("worn: " + what);
}

std::vector<float> decode_floats(const std::string &text) {
    const auto bytes = native::base64_decode(text);
    check(bytes && bytes->size() % sizeof(float) == 0, "a malformed oracle");
    std::vector<float> out(bytes->size() / sizeof(float));
    std::memcpy(out.data(), bytes->data(), bytes->size());
    return out;
}

// Every loadout draws the website's mesh, or nothing where the website draws nothing.
size_t check_looks(const J &looks, const native_worn::Catalog &catalog) {
    size_t drawn = 0;
    for (const auto &look : looks) {
        const auto id = native_worn::worn_id(look.at("continuation").get_ref<const std::string &>());
        check(id == look.at("worn").get<std::string>(), "read another item from " + look.at("continuation").dump());
        if (id.empty()) continue;
        const auto key = native_worn::fit_key(
                id,
                look.at("look").get<std::string>(),
                look.at("body").get<std::string>(),
                look.at("hoodDown"),
                look.at("back").get<std::string>()
        );
        const auto *item = catalog.find(key);
        const std::string mesh = item ? item->mesh : "", want = look.at("mesh").is_null() ? "" : look.at("mesh");
        check(mesh == want, key + " draws '" + mesh + "', the website '" + want + "'");
        drawn += item != nullptr;
    }
    return drawn;
}

void check_texts() {
    check(native_worn::worn_id("").empty() && native_worn::worn_id("charm-bun").empty(), "an item from no text");
    check(native_worn::worn_id("charm-bun;IB").empty(), "a charm's options read as an item");
    check(native_worn::worn_id(";;wear-scarf") == "wear-scarf", "an item without a charm");
    check(native_worn::worn_id("charm-bun;;wear-relay") == "wear-relay", "an item after a default charm");
    check(native_worn::worn_id("charm-bun;IB;wear-relay;later") == "wear-relay", "an item before a later field");
    check(native_worn::worn_id(";;" + std::string(200, 'x')).empty(), "a text past the longest");
}

double check_run(const J &run, const J &oracle, const native_worn::Item &item, const std::vector<float> &bodies) {
    const size_t rig_floats = oracle.at("rigBones").get<size_t>() * native_worn::floats_per_bone;
    const size_t skin_floats = item.bones.size() * native_worn::floats_per_bone;
    const auto skins = decode_floats(run.at("skins").get<std::string>());
    native_worn::Motion motion;
    double worst = 0;
    size_t at = 0;
    for (const auto &frame : oracle.at("frames")) {
        native_worn::MotionInput in;
        in.dt = frame.at("dt");
        in.snap = frame.at("snap");
        in.still = frame.at("still");
        in.grounded = frame.at("grounded");
        in.yaw = frame.at("yaw");
        in.velocity = frame.at("velocity");
        in.seconds = frame.at("time");
        in.motion = native::motion_scale(frame.at("reduced"));
        motion.update(item.bones, std::span(bodies).subspan(at * rig_floats, rig_floats), in);
        for (size_t i = 0; i < skin_floats; ++i)
            worst = std::max(worst, std::abs(double(motion.skin[i]) - skins.at(at * skin_floats + i)));
        check(worst <= skin_tolerance, item.mesh + " swings differently at frame " + std::to_string(at));
        ++at;
    }
    return worst;
}

}  // namespace

int main(int argc, char **argv) {
    try {
        check(argc == 2, "usage: worn_tests ORACLE");
        J oracle;
        std::ifstream(argv[1]) >> oracle;
        native_worn::Catalog catalog;
        catalog.load(oracle.at("worn"));
        check_texts();
        const size_t drawn = check_looks(oracle.at("looks"), catalog);
        const auto bodies = decode_floats(oracle.at("bodies").get<std::string>());
        double worst = 0;
        for (const auto &run : oracle.at("runs")) {
            const auto key = run.at("mesh").get<std::string>().substr(std::string("worn:").size());
            const auto *item = catalog.find(key);
            check(item != nullptr, "no item at " + key);
            worst = std::max(worst, check_run(run, oracle, *item, bodies));
        }
        std::cout << drawn << " dressed loadouts and " << oracle.at("runs").size()
                  << " swinging items like the website's, bones within " << worst << '\n';
        return 0;
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
