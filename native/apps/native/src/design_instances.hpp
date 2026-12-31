#pragma once

// A shared primitive (a quad for Wireframe), repeated with the site's per-instance attributes.
// Included inside namespace native, alongside NativeViewmodel.
namespace design {

struct Rows {
    size_t offset = 0;
    GLsizei count = 0;
    std::array<int, 12> sizes{};
    size_t stride = 0;

    Rows(const nlohmann::json &raw, const native_vm::ModelData &data) {
        offset = raw.at("offset").get<size_t>() / sizeof(float);
        count = raw.at("count");
        if (!raw.contains("sizes")) {
            stride = 1;
        } else {
            size_t field = 0;
            for (int size : raw.at("sizes")) {
                if (size < 1 || size > 4 || field == sizes.size()) throw std::runtime_error("Invalid design attribute");
                sizes[field++] = size;
                stride += size;
            }
        }
        if (count <= 0 || !stride || !data.holds(offset, stride * size_t(count)))
            throw std::runtime_error("Invalid design mesh range");
    }

    void buffer(Gl &gl, const native_vm::ModelData &data, GLuint id, GLenum target, GLuint location = 0) const {
        gl.BindBuffer(target, id);
        const auto values = data.mesh(offset);
        gl.BufferData(target, GLsizeiptr(count * stride * sizeof(float)), values.data(), GL_STATIC_DRAW);
        const bool perInstance = location != 0;
        size_t column = 0;
        for (int size : sizes) {
            if (!size) break;
            gl.EnableVertexAttribArray(location);
            gl.VertexAttribPointer(
                    location, size, GL_FLOAT, GL_FALSE, GLsizei(stride * sizeof(float)),
                    reinterpret_cast<void *>(column * sizeof(float))
            );
            if (perInstance) gl.VertexAttribDivisor(location, 1);
            column += size;
            ++location;
        }
    }
};

class Instances {
    Gl &gl;
    GLuint vao = 0;
    std::array<GLuint, 3> buffers{};
    Rows vertices, indices, instances;

public:
    Instances(Gl &g, const nlohmann::json &raw, const native_vm::ModelData &data)
        : gl(g)
        , vertices(raw.at("vertices"), data)
        , indices(raw.at("indices"), data)
        , instances(raw.at("instances"), data) {}

    Instances(const Instances &) = delete;
    Instances &operator=(const Instances &) = delete;

    ~Instances() {
        if (!vao) return;
        gl.DeleteBuffers(GLsizei(buffers.size()), buffers.data());
        gl.DeleteVertexArrays(1, &vao);
    }

    void prepare(const native_vm::ModelData &data) {
        if (vao) return;
        gl.GenVertexArrays(1, &vao);
        gl.BindVertexArray(vao);
        gl.GenBuffers(GLsizei(buffers.size()), buffers.data());
        vertices.buffer(gl, data, buffers[0], GL_ARRAY_BUFFER);
        indices.buffer(gl, data, buffers[1], GL_ELEMENT_ARRAY_BUFFER);
        instances.buffer(gl, data, buffers[2], GL_ARRAY_BUFFER, vertices.sizes[2] ? 3 : 2);
    }

    void draw() const {
        gl.BindVertexArray(vao);
        gl.DrawElementsInstanced(GL_TRIANGLES, indices.count, GL_UNSIGNED_INT, nullptr, instances.count);
    }
};

inline GLuint program(Gl &gl, const nlohmann::json &source, std::string defines = {}) {
    const std::string prelude = "#version 330 core\n" + defines;
    const auto vertex = prelude + source.at("vertex").get<std::string>();
    const auto fragment = prelude + source.at("fragment").get<std::string>();
    return link_program(gl, vertex.c_str(), fragment.c_str());
}

struct WireLook {
    bool gun = false, knife = false, handle = false, gloves = false, sleeves = false;

    bool any() const { return gun || knife || gloves; }
};

enum class Part { gun, knife, hands, body };

struct Lines {
    Part part;
    size_t cut;
    std::optional<Instances> primary, other;

    Lines(Gl &gl, const native_vm::ModelData &data, const std::string &name, const nlohmann::json &raw)
        : part(name.starts_with("body:")    ? Part::body
               : name.starts_with("hands:") ? Part::hands
               : name.substr(2, 6) == "knife:" ? Part::knife
                                                : Part::gun)
        , cut(raw.at("cut")) {
        if (!raw.at("primary").is_null()) primary.emplace(gl, raw.at("primary"), data);
        if (!raw.at("other").is_null()) other.emplace(gl, raw.at("other"), data);
    }

    bool visible(const WireLook &look) const {
        return part == Part::gun ? look.gun : part == Part::knife ? look.knife : look.gloves;
    }

    bool both(const WireLook &look) const {
        return (part == Part::knife && look.handle) || (part == Part::hands && look.sleeves);
    }

    void prepare(const native_vm::ModelData &data) {
        if (primary) primary->prepare(data);
        if (other) other->prepare(data);
    }

    void draw(const WireLook &look) const {
        if (primary) primary->draw();
        if (other && both(look)) other->draw();
    }
};

class WireProgram {
    Gl &gl;
    GLuint id;
    GLint projection, transform, viewport, bones;

public:
    WireProgram(Gl &g, const nlohmann::json &source)
        : gl(g)
        , id(program(gl, source))
        , projection(gl.GetUniformLocation(id, "projectionMatrix"))
        , transform(gl.GetUniformLocation(id, "modelViewMatrix"))
        , viewport(gl.GetUniformLocation(id, "uWire"))
        , bones(gl.GetUniformLocation(id, "boneMatrices")) {}

    WireProgram(const WireProgram &) = delete;
    WireProgram &operator=(const WireProgram &) = delete;
    ~WireProgram() { gl.DeleteProgram(id); }

    void bind(const Matrix &vp, Matrix model, float mirror) const {
        gl.UseProgram(id);
        for (int i = 4; i < 8; ++i)
            model[i] *= mirror;
        gl.Uniform1i(bones, 0);
        gl.UniformMatrix4fv(projection, 1, GL_FALSE, vp.data());
        gl.UniformMatrix4fv(transform, 1, GL_FALSE, model.data());
        GLint rect[4];
        gl.GetIntegerv(GL_VIEWPORT, rect);
        constexpr float single_pixel_height = 1080;
        const float width = std::max(1.f, std::round(float(rect[3]) / single_pixel_height));
        gl.Uniform3f(viewport, float(rect[2]), float(rect[3]), width);
    }
};
}  // namespace design
