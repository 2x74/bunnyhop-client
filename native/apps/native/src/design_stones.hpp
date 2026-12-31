#pragma once

// The website's StoneShell. Stones and additive glints share a placement, a skeleton and an
// intensity. Only the first stone's transform is needed on the CPU to measure the hand's motion.
namespace design {
struct Stones {
    Instances stones, glints;
    std::array<float, 4> origin;

    Stones(Gl &gl, const nlohmann::json &raw, const native_vm::ModelData &data)
        : stones(gl, raw.at("stone"), data)
        , glints(gl, raw.at("glint"), data)
        , origin(raw.at("origin").get<std::array<float, 4>>()) {}

    void prepare(const native_vm::ModelData &data) {
        stones.prepare(data);
        glints.prepare(data);
    }
};

class StoneMotion {
    using Vec = std::array<float, 3>;
    Vec x{}, z{}, at{};
    float struck = 0, move = 0;
    const Stones *last = nullptr;

    static float distance(const Vec &a, const Vec &b) {
        return std::hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }

public:
    float sample(
            const Stones &set, const Matrix &world, const Matrix &view, float dt, float landed,
            const std::array<float, 11> &rates
    ) {
        if (dt <= 0) return move;
        const auto [start, limit, turnMin, turnRange, goMin, goRange, end, decay, rise, fall, floor] = rates;
        if (landed < 0) struck = std::max(struck, std::clamp((-landed - start) / limit, 0.f, 1.f));
        const auto axis = [&](int i) -> Vec {
            const float n = std::hypot(world[i], world[i + 1], world[i + 2]);
            if (n <= 0) return {};
            return {world[i] / n, world[i + 1] / n, world[i + 2] / n};
        };
        const auto &o = set.origin;
        const auto position = transform_point(view, transform_point(world, {o[0], o[1], o[2]}));
        const auto a = axis(0), b = axis(8);
        if (last == &set) {
            const float turn = std::max(distance(a, x), distance(b, z)) / dt;
            const float scale = std::hypot(world[0], world[1], world[2]);
            const float go = scale > 0 ? distance(position, at) / (dt * scale) : 0;
            const float amount = std::max(0.f, (turn - turnMin) / turnRange) + std::max(0.f, (go - goMin) / goRange);
            const float target = std::min(1.f, std::max(struck, amount));
            struck = struck > end ? struck * std::exp(-dt / decay) : 0;
            move += (target - move) * (1 - std::exp(-dt / (target > move ? rise : fall)));
            if (move < floor) move = 0;
        }
        x = a;
        z = b;
        at = position;
        last = &set;
        return move;
    }
};

struct StoneMatrices {
    Matrix model, view, projection{};
    std::array<float, 3> eye;

    // The glint shader reads the lens separately to keep stars clear of the crosshair. Split
    // the native view-projection into the website's Y-up view and a symmetric perspective lens.
    StoneMatrices(const Matrix &vp, const Matrix &transform, const float camera[3])
        : model(native_render::web_model(transform))
        , view(native_render::web_view(vp))
        , eye(native_render::to_web_space(camera)) {
        for (int i = 0; i < 3; ++i) {
            view[12 + i] = -(view[i] * eye[0] + view[4 + i] * eye[1] + view[8 + i] * eye[2]);
            projection[10] -= vp[i * 4 + 2] * vp[i * 4 + 3];
        }
        projection[0] = std::hypot(vp[0], vp[4], vp[8]);
        projection[5] = std::hypot(vp[1], vp[5], vp[9]);
        projection[11] = -1;
        projection[14] = vp[14] + projection[10] * vp[15];
    }
};

class GemPass {
    Gl &gl;
    GLuint id;
    GLint model, view, projection, bones, light, move, eye;

public:
    GemPass(Gl &g, const nlohmann::json &source)
        : gl(g)
        , id(program(g, source))
        , model(g.GetUniformLocation(id, "modelMatrix"))
        , view(g.GetUniformLocation(id, "viewMatrix"))
        , projection(g.GetUniformLocation(id, "projectionMatrix"))
        , bones(g.GetUniformLocation(id, "boneMatrices"))
        , light(g.GetUniformLocation(id, "uMapLight"))
        , move(g.GetUniformLocation(id, "uGemMove"))
        , eye(g.GetUniformLocation(id, "cameraPosition")) {}
    GemPass(const GemPass &) = delete;
    GemPass &operator=(const GemPass &) = delete;
    ~GemPass() { gl.DeleteProgram(id); }

    void draw(
            const Instances &mesh, const StoneMatrices &m, const std::array<float, 3> &ambient, float motion
    ) const {
        gl.UseProgram(id);
        gl.Uniform1i(bones, 0);
        gl.UniformMatrix4fv(model, 1, GL_FALSE, m.model.data());
        gl.UniformMatrix4fv(view, 1, GL_FALSE, m.view.data());
        gl.UniformMatrix4fv(projection, 1, GL_FALSE, m.projection.data());
        gl.Uniform3fv(eye, 1, m.eye.data());
        gl.Uniform3fv(light, 1, ambient.data());
        gl.Uniform1f(move, motion);
        mesh.draw();
    }
};
}  // namespace design
