#pragma once
// Cubes (viewmodel/chase/blocks.ts). The exporter covers each weapon and computes its clearances
// once. At play time the website's shader only needs the current poses and the design clock.
namespace design {
struct Blocks {
    Instances boxes;
    std::vector<float> balls;

    Blocks(Gl &gl, const nlohmann::json &raw, const native_vm::ModelData &data, size_t limit)
        : boxes(gl, raw, data) {
        if (!raw.contains("clearance")) return;
        const auto &range = raw.at("clearance");
        const size_t start = range.at("offset").get<size_t>() / sizeof(float), count = range.at("count");
        if (count > limit || !data.holds(start, count * 11)) throw std::runtime_error("Invalid block clearance");
        balls = data.mesh(start);
        if (balls.size() != count * 11) throw std::runtime_error("Incomplete block clearance");
    }
};

class BlockProgram {
    using Axes = std::array<std::array<float, 3>, 3>;
    Gl &gl;
    GLuint id;
    Axes gun, blade;
    std::array<size_t, 2> moving;
    std::array<size_t, 3> hinge;
    std::array<float, 181> heights;
    std::vector<float> spheres;
    GLint projection, model, view, eye, bones, clock, light, side, along, wave, tall, hand, count, mapLight;

    // clearance.ts Yield. A pump may carry a hand with it, so use the smaller displacement from
    // the two rest frames. Skin matrices already include the hand bones' inverse bind.
    int clearance(const Blocks &set, std::span<const float> pose) {
        int used = 0;
        for (size_t i = 0; i < set.balls.size(); i += 11) {
            const float *ball = set.balls.data() + i;
            const auto bone = size_t(ball[0]);
            if (bone >= pose.size() / 12) continue;
            const float *m = pose.data() + bone * 12;
            float xyz[3];
            for (int j = 0; j < 3; ++j, m += 4)
                xyz[j] = m[0] * ball[1] + m[1] * ball[2] + m[2] * ball[3] + m[3];
            float distance2 = 1;
            for (size_t j = 0; j < moving.size(); ++j) {
                if (moving[j] >= pose.size() / 12) return 0;
                const float *b = pose.data() + moving[j] * 12;
                float d2 = 0;
                for (int k = 0; k < 3; ++k) {
                    const float local = (xyz[0] - b[3]) * b[k] + (xyz[1] - b[7]) * b[4 + k]
                                        + (xyz[2] - b[11]) * b[8 + k];
                    const float d = local - ball[5 + 3 * j + k];
                    d2 += d * d;
                }
                distance2 = std::min(distance2, d2);
            }
            const float k = std::clamp((std::sqrt(distance2) - .06f) / .5f, 0.f, 1.f);
            if (k <= 0) continue;
            std::copy_n(xyz, 3, spheres.data() + used * 4);
            spheres[used * 4 + 3] = ball[4] * k * (2 - k);
            ++used;
        }
        return used;
    }

    // The rig exports the three hinge bones in the same bind orientation. The trace of their
    // relative rotations gives the turn in [0,180], independent of how the hand itself has turned.
    float folded_height(std::span<const float> pose) const {
        float cosine = 1;
        for (int j = 0; j < 2; ++j) {
            if (std::max(hinge[j], hinge[j + 1]) >= pose.size() / 12) return 1;
            const auto *a = pose.data() + hinge[j] * 12, *b = pose.data() + hinge[j + 1] * 12;
            float trace = 0;
            for (int k = 0; k < 12; ++k)
                if ((k & 3) != 3) trace += a[k] * b[k];
            cosine = std::min(cosine, (trace - 1) * .5f);
        }
        const float degrees = std::acos(std::max(-1.f, cosine)) / float(native::radians);
        const size_t lo = std::min(size_t(degrees), heights.size() - 2);
        return std::lerp(heights[lo], heights[lo + 1], degrees - float(lo));
    }

public:
    BlockProgram(Gl &g, const nlohmann::json &source)
        : gl(g)
        , id(program(gl, source, "#define BK_YIELD 1\n"))
        , gun(source.at("gun").get<Axes>())
        , blade(source.at("knife").get<Axes>())
        , moving(source.at("moving").get<decltype(moving)>())
        , hinge(source.at("hinge").get<decltype(hinge)>())
        , heights(source.at("heights").get<decltype(heights)>())
        , spheres(source.at("limit").get<size_t>() * 4) {
        const auto at = [&](const char *name) { return gl.GetUniformLocation(id, name); };
        projection = at("projectionMatrix");
        model = at("modelMatrix");
        view = at("viewMatrix");
        eye = at("cameraPosition");
        bones = at("boneMatrices");
        clock = at("uChT");
        light = at("uBkL");
        side = at("uBkS");
        along = at("uBkAlong");
        wave = at("uBkWave");
        tall = at("uBkTall");
        hand = at("uBkHand");
        count = at("uBkHands");
        mapLight = at("uMapLight");
    }
    BlockProgram(const BlockProgram &) = delete;
    BlockProgram &operator=(const BlockProgram &) = delete;
    ~BlockProgram() { gl.DeleteProgram(id); }

    void draw(
            const Blocks &set, const Matrix &vp, Matrix transform, const float camera[3], float mirror,
            const std::array<float, 3> &ambient, std::span<const float> pose, bool firearm, bool movingHands,
            bool folding, float seconds, bool animate
    ) {
        gl.UseProgram(id);
        const auto &axes = firearm ? gun : blade;
        const int n = movingHands ? clearance(set, pose) : 0;
        if (n) gl.Uniform4fv(hand, n, spheres.data());
        gl.Uniform1i(count, n);
        gl.Uniform1f(tall, folding ? folded_height(pose) : 1.f);
        gl.Uniform1f(clock, seconds);
        gl.Uniform1f(wave, animate ? 1.f : 0.f);
        gl.Uniform3fv(light, 1, axes[0].data());
        gl.Uniform3fv(side, 1, axes[1].data());
        gl.Uniform3fv(along, 1, axes[2].data());
        gl.Uniform3fv(mapLight, 1, ambient.data());
        gl.Uniform1i(bones, 0);
        // All light vectors are in item space. A common orthogonal rotation of model and camera
        // cancels in the shader's dot products, so use native world coordinates directly.
        for (int i = 4; i < 8; ++i)
            transform[i] *= mirror;
        gl.Uniform3fv(eye, 1, camera);
        gl.UniformMatrix4fv(projection, 1, GL_FALSE, vp.data());
        gl.UniformMatrix4fv(view, 1, GL_FALSE, native::identity().data());
        gl.UniformMatrix4fv(model, 1, GL_FALSE, transform.data());
        gl.Enable(GL_CULL_FACE);
        gl.CullFace(GL_BACK);
        set.boxes.draw();
        gl.Disable(GL_CULL_FACE);
    }
};
}  // namespace design
