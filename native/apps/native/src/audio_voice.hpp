#pragma once
#include "spatial_audio.hpp"
#include <cmath>
#include <cstddef>
#include <string>
#include <vector>

namespace native {
// One sound playing in the mixer. `samples` points into a bank the mixer owns.
struct AudioVoice {
    const std::vector<float> *samples = nullptr;
    double cursor = 0;
    float gain = 0;
    bool loop = false;
    double rate = 1;
    int bus = 0;
    float pan = 0;
    std::string id;
    float cutoff = 0, filtered = 0;
    // Level on top of `gain`, gliding to `fade_to` (soften_voice).
    float fade = 1, fade_to = 1;
    bool positional = false;
};

// Turns a playing voice down to `to` of its level, over a few milliseconds so it doesn't click.
inline void soften_voice(AudioVoice &voice, float to) {
    voice.fade_to = to;
}

// Adds `count` frames of `voice` to the interleaved stereo `output`, scaled by its gain, the master `volume` and its
// bus's volume, and advances it. A voice that runs out stops (its samples become null) unless it loops.
// The gain, low-pass coefficient and pan are the same for the whole block: the main thread changes them only under
// the stream lock, which the mixer holds.
inline void mix_voice(AudioVoice &v, float *output, size_t count, float volume, float bus_volume, int mixer_rate) {
    constexpr float two_pi = 6.2831853f;
    if (!v.samples || v.samples->empty()) return;
    const auto &samples = *v.samples;
    const float low_pass = v.cutoff > 0 ? 1 - std::exp(-two_pi * v.cutoff / mixer_rate) : 0;
    const float level = v.gain * volume * bus_volume;
    const auto pan = pan_gains(v.pan);
    constexpr float fade_seconds = .004f;
    const bool fading = v.fade != v.fade_to;
    const float fade_step = fading ? 1 - std::exp(-1 / (fade_seconds * mixer_rate)) : 0;
    for (size_t i = 0; i < count; ++i) {
        if (v.cursor >= samples.size()) {
            if (!v.loop) {
                v.samples = nullptr;
                return;
            }
            v.cursor = std::fmod(v.cursor, double(samples.size()));
        }
        const size_t at = size_t(v.cursor), next = at + 1 < samples.size() ? at + 1 : v.loop ? 0 : at;
        float sample = samples[at] + (samples[next] - samples[at]) * float(v.cursor - at);
        if (v.cutoff > 0) {
            v.filtered += low_pass * (sample - v.filtered);
            sample = v.filtered;
        }
        sample *= level;
        if (fading) v.fade += fade_step * (v.fade_to - v.fade);
        if (v.fade != 1) sample *= v.fade;
        output[2 * i] += sample * pan[0];
        output[2 * i + 1] += sample * pan[1];
        v.cursor += v.rate;
    }
}
}  // namespace native
