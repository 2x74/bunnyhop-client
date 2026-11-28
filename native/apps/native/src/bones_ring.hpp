#pragma once
// Skinned bunnies read their pose from a bones texture: three RGBA32F texels (a 3x4 matrix) per bone. Re-specifying
// one shared texture for every actor and pass made the driver wait for the GPU each time, because earlier draws in
// the same frame still read it. Each upload here goes to the next texture of a ring instead, written in place with
// TexSubImage2D. The ring keeps at least two frames' worth of uploads, so a texture is rewritten only after the frame
// that drew with it has been submitted, and grows when a frame needs more (a full room with reflections).
#include <SDL3/SDL_opengl.h>
#include <cstddef>
#include <vector>

namespace native {

template <class Gl>
class BonesRing {
public:
    static constexpr size_t initial_textures = 64;
    static constexpr size_t max_textures = 256;
    static constexpr size_t floats_per_bone = 12;
    static constexpr size_t texels_per_bone = 3;
    // Rows each texture is first allocated with; a taller pose reallocates that one texture once.
    static constexpr size_t initial_bone_rows = 256;

    explicit BonesRing(Gl &gl) : gl_(gl) {
        for (size_t i = 0; i < initial_textures; ++i)
            add_texture(textures_.size());
        current_ = textures_.size() - 1;
    }

    BonesRing(const BonesRing &) = delete;
    BonesRing &operator=(const BonesRing &) = delete;

    ~BonesRing() {
        for (const auto &texture : textures_)
            gl_.DeleteTextures(1, &texture.name);
    }

    // Called once per rendered frame. Owners that never call it keep a fixed ring.
    void begin_frame() {
        frames_counted_ = true;
        uploads_last_frame_ = uploads_this_frame_;
        uploads_this_frame_ = 0;
    }

    // Uploads a pose (12 floats per bone) into a texture no earlier draw of this frame or the last one reads, binds it
    // on texture unit 0 and returns it.
    GLuint upload(const float *pose, size_t float_count) {
        const size_t bones = float_count / floats_per_bone;
        gl_.ActiveTexture(GL_TEXTURE0);
        // The next texture in line is the least recently written; it must not be one of the last two frames'.
        const size_t recent = uploads_last_frame_ + uploads_this_frame_;
        const bool room_to_grow = textures_.size() < max_textures;
        if (frames_counted_ && recent >= textures_.size() && room_to_grow) add_texture(current_ + 1);
        current_ = (current_ + 1) % textures_.size();
        ++uploads_this_frame_;
        auto &texture = textures_[current_];
        gl_.BindTexture(GL_TEXTURE_2D, texture.name);
        // An empty pose leaves an empty texture, as re-specifying the shared one did.
        if (bones > texture.rows || bones == 0) {
            texture.rows = bones;
            gl_.TexImage2D(
                    GL_TEXTURE_2D, 0, GL_RGBA32F, GLsizei(texels_per_bone), GLsizei(bones), 0, GL_RGBA, GL_FLOAT, pose
            );
        } else {
            gl_.TexSubImage2D(
                    GL_TEXTURE_2D, 0, 0, 0, GLsizei(texels_per_bone), GLsizei(bones), GL_RGBA, GL_FLOAT, pose
            );
        }
        return texture.name;
    }

    // The texture holding the latest pose.
    GLuint current() const { return textures_[current_].name; }

    size_t size() const { return textures_.size(); }

private:
    struct Texture {
        GLuint name = 0;
        size_t rows = 0;
    };

    Gl &gl_;
    std::vector<Texture> textures_;
    size_t current_ = 0;
    size_t uploads_last_frame_ = 0;
    size_t uploads_this_frame_ = 0;
    bool frames_counted_ = false;

    // A new texture goes in just ahead of the write position, so the oldest textures stay last in line for reuse.
    void add_texture(size_t at) {
        Texture texture;
        gl_.GenTextures(1, &texture.name);
        gl_.BindTexture(GL_TEXTURE_2D, texture.name);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        gl_.TexImage2D(
                GL_TEXTURE_2D,
                0,
                GL_RGBA32F,
                GLsizei(texels_per_bone),
                GLsizei(initial_bone_rows),
                0,
                GL_RGBA,
                GL_FLOAT,
                nullptr
        );
        texture.rows = initial_bone_rows;
        textures_.insert(textures_.begin() + std::ptrdiff_t(at), texture);
    }
};

}  // namespace native
