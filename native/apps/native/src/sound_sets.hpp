#pragma once
#include "audio_cue_mix.hpp"
#include <array>

namespace native {
// What a set plays for a cue it has no file for: another cue of that set at a level and pitch.
struct SoundStandIn {
    std::string id;
    float gain = 1;
    double rate = 1;
};

// The game's New and Old sounds (Settings -> Audio -> Game sounds), as the website's audio/catalog.ts lists them. The
// Old set is the shipped bank itself; the New one brings its own files and levels for some cues. Everything else is
// the same in both.
class SoundSets {
public:
    SoundSets() = default;

    // audio.json's "mixNew" and "standIns". Without them both sets sound the same.
    explicit SoundSets(const nlohmann::json &manifest)
        : new_mix_(manifest.value("mixNew", nlohmann::json::object())) {
        const auto stand_ins = manifest.value("standIns", nlohmann::json::object());
        read_stand_ins(stand_ins.value("new", nlohmann::json::object()), stand_ins_[new_set]);
        read_stand_ins(stand_ins.value("old", nlohmann::json::object()), stand_ins_[old_set]);
    }

    void use_old(bool old) { set_ = old ? old_set : new_set; }

    bool old() const { return set_ == old_set; }

    const SoundStandIn *stand_in(const std::string &id) const {
        const auto found = stand_ins_[set_].find(id);
        return found == stand_ins_[set_].end() ? nullptr : &found->second;
    }

    // Level and voice rules of a cue in the set in use; `shipped` holds everything the New set doesn't change.
    const CueMix &mix(const std::string &id, const CueMixTable &shipped) const {
        return !old() && new_mix_.has(id) ? new_mix_.find(id) : shipped.find(id);
    }

private:
    static constexpr size_t new_set = 0;
    static constexpr size_t old_set = 1;
    using StandIns = std::unordered_map<std::string, SoundStandIn>;

    CueMixTable new_mix_;
    std::array<StandIns, 2> stand_ins_;
    size_t set_ = new_set;

    static void read_stand_ins(const nlohmann::json &entries, StandIns &out) {
        for (const auto &[id, entry] : entries.items())
            out[id] = {entry.at("id").get<std::string>(), entry.value("gain", 1.f), entry.value("rate", 1.)};
    }
};
}  // namespace native
