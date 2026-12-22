// mix_voice works out the gain, low-pass coefficient and pan once per block. Its output and the voice it leaves must
// be bit-identical to the mixer that worked them out for every sample, because video exports replay this mixer.
#include "audio_voice.hpp"
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <iterator>
#include <stdexcept>

namespace {
constexpr int mixer_rate = 22050;

// The mixer's inner loop for one voice, per sample, as it was.
void mix_voice_per_sample(native::AudioVoice &v, float *output, size_t count, float volume, float bus_volume) {
    if (!v.samples || v.samples->empty()) return;
    for (size_t i = 0; i < count; ++i) {
        if (v.cursor >= v.samples->size()) {
            if (v.loop)
                v.cursor = std::fmod(v.cursor, double(v.samples->size()));
            else {
                v.samples = nullptr;
                break;
            }
        }
        const size_t at = size_t(v.cursor), next = at + 1 < v.samples->size() ? at + 1 : v.loop ? 0 : at;
        float sample = (*v.samples)[at] + ((*v.samples)[next] - (*v.samples)[at]) * float(v.cursor - at);
        if (v.cutoff > 0) {
            const float a = 1 - std::exp(-6.2831853f * v.cutoff / mixer_rate);
            v.filtered += a * (sample - v.filtered);
            sample = v.filtered;
        }
        sample *= v.gain * volume * bus_volume;
        const auto pan = native::pan_gains(v.pan);
        output[2 * i] += sample * pan[0];
        output[2 * i + 1] += sample * pan[1];
        v.cursor += v.rate;
    }
}

std::vector<float> noise_samples(size_t count, uint32_t seed) {
    std::vector<float> samples(count);
    for (auto &sample : samples) {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        sample = float(double(seed) / 4294967296. * 2 - 1);
    }
    return samples;
}

bool same_bits(const void *left, const void *right, size_t bytes) {
    return std::memcmp(left, right, bytes) == 0;
}

bool same_voice(const native::AudioVoice &left, const native::AudioVoice &right) {
    return left.samples == right.samples && same_bits(&left.cursor, &right.cursor, sizeof(double))
           && same_bits(&left.filtered, &right.filtered, sizeof(float));
}

// Several blocks of one voice through both mixers, over a shared starting output so the sums are compared too.
size_t compare_voice(const native::AudioVoice &start, float volume, float bus_volume) {
    constexpr size_t block_sizes[] = {1, 7, 128, 512};
    constexpr int blocks = 40;
    native::AudioVoice per_sample = start;
    native::AudioVoice per_block = start;
    size_t frames = 0;
    for (int block = 0; block < blocks; ++block) {
        const size_t count = block_sizes[size_t(block) % std::size(block_sizes)];
        auto expected = noise_samples(count * 2, uint32_t(block + 1));
        auto actual = expected;
        mix_voice_per_sample(per_sample, expected.data(), count, volume, bus_volume);
        native::mix_voice(per_block, actual.data(), count, volume, bus_volume, mixer_rate);
        if (!same_bits(expected.data(), actual.data(), expected.size() * sizeof(float)))
            throw std::runtime_error("mixed samples differ");
        if (!same_voice(per_sample, per_block)) throw std::runtime_error("the voice was left in another state");
        frames += count;
    }
    return frames;
}
}  // namespace

// A softened voice glides to its new level without a step, and ends up exactly there.
void check_softened_voice() {
    const std::vector<float> samples(mixer_rate, 1.f);
    native::AudioVoice voice;
    voice.samples = &samples;
    voice.gain = 1;
    std::vector<float> output(mixer_rate / 10 * 2);
    native::soften_voice(voice, .7f);
    native::mix_voice(voice, output.data(), output.size() / 2, 1, 1, mixer_rate);
    float previous = output[0], largest_step = 0;
    for (size_t frame = 1; frame < output.size() / 2; ++frame) {
        largest_step = std::max(largest_step, std::abs(output[2 * frame] - previous));
        previous = output[2 * frame];
    }
    if (std::abs(previous / output[0] - .7f) > .02f) throw std::runtime_error("softened voice: wrong level");
    if (largest_step > .01f) throw std::runtime_error("softened voice: a step in the level");
}

int main() {
    try {
        check_softened_voice();
        const auto short_sound = noise_samples(300, 7);
        const auto long_sound = noise_samples(5000, 11);
        const std::vector<float> one_sample{.5f};
        size_t voices = 0;
        size_t frames = 0;
        for (const auto *sound : {&short_sound, &long_sound, &one_sample})
            for (const bool loop : {false, true})
                for (const double rate : {.25, 1., 1.37, 4.})
                    for (const float cutoff : {0.f, 450.f, 1234.567f, 3000.f, 5321.1f, 7950.f})
                        for (const float pan : {-1.f, -.3f, 0.f, .7f, 1.f}) {
                            native::AudioVoice voice{sound, 0, .83f, loop, rate, 2, pan, "wind", cutoff, .1f};
                            frames += compare_voice(voice, .65f, .9f);
                            voice.gain = .3713f;
                            frames += compare_voice(voice, .1234f, .77f);
                            voice.cursor = double(sound->size()) - 1.5;
                            frames += compare_voice(voice, 1, 1);
                            voices += 3;
                        }
        std::printf("%zu voices, %zu frames: per-block mixing matches per-sample mixing exactly\n", voices, frames);
        return 0;
    } catch (const std::exception &error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
}
