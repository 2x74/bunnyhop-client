// The bones ring against a recording GL: no texture is rewritten while a draw of this frame or the last could still
// read it, poses are written in place, and the ring stays bounded.
#include "bones_ring.hpp"
#include <cassert>
#include <map>
#include <set>

namespace {

struct RecordingGl {
    GLuint next_name = 1, bound = 0;
    GLenum active_unit = 0;
    int respecified = 0, written_in_place = 0, deleted = 0;
    std::map<GLuint, GLsizei> heights;
    std::vector<float> last_pose;

    void GenTextures(GLsizei count, GLuint *names) {
        for (GLsizei i = 0; i < count; ++i)
            names[i] = next_name++;
    }

    void DeleteTextures(GLsizei count, const GLuint *) { deleted += count; }

    void ActiveTexture(GLenum unit) { active_unit = unit; }

    void BindTexture(GLenum, GLuint name) { bound = name; }

    void TexParameteri(GLenum, GLenum, GLint) {}

    void TexImage2D(GLenum, GLint, GLint, GLsizei width, GLsizei height, GLint, GLenum, GLenum, const void *data) {
        assert(width == 3);
        heights[bound] = height;
        if (data) {
            ++respecified;
            record(data, height);
        }
    }

    void TexSubImage2D(GLenum, GLint, GLint, GLint, GLsizei width, GLsizei height, GLenum, GLenum, const void *data) {
        assert(width == 3);
        assert(height <= heights.at(bound));
        ++written_in_place;
        record(data, height);
    }

    void record(const void *data, GLsizei height) {
        const auto *floats = static_cast<const float *>(data);
        last_pose.assign(floats, floats + size_t(height) * 12);
    }
};

using Ring = native::BonesRing<RecordingGl>;

std::vector<float> pose_of(size_t bones, float mark) {
    std::vector<float> pose(bones * Ring::floats_per_bone, 0.f);
    if (!pose.empty()) pose[0] = mark;
    return pose;
}

// Frames of `uploads` poses each: within any two consecutive frames every upload has its own texture.
void two_frames_never_share(Ring &ring, RecordingGl &gl, size_t uploads, int frames) {
    std::set<GLuint> previous;
    for (int frame = 0; frame < frames; ++frame) {
        ring.begin_frame();
        std::set<GLuint> current;
        for (size_t i = 0; i < uploads; ++i) {
            const auto pose = pose_of(40, float(i));
            const GLuint texture = ring.upload(pose.data(), pose.size());
            assert(gl.active_unit == GL_TEXTURE0);
            assert(gl.bound == texture);
            assert(ring.current() == texture);
            assert(gl.last_pose == pose);
            assert(current.insert(texture).second);
            assert(!previous.contains(texture));
        }
        previous = current;
    }
}

void ordinary_frames_write_in_place() {
    RecordingGl gl;
    Ring ring(gl);
    assert(ring.size() == Ring::initial_textures);
    two_frames_never_share(ring, gl, 5, 100);
    assert(ring.size() == Ring::initial_textures);
    assert(gl.respecified == 0);
    assert(gl.written_in_place == 500);
}

void full_room_grows_once() {
    RecordingGl gl;
    Ring ring(gl);
    // Twenty players and three ghosts, drawn in the scene and the water reflection, plus the viewmodel.
    constexpr size_t uploads = 23 * 2 + 2;
    two_frames_never_share(ring, gl, uploads, 50);
    assert(ring.size() == uploads * 2);
    const size_t settled = ring.size();
    two_frames_never_share(ring, gl, uploads, 50);
    assert(ring.size() == settled);
    assert(gl.respecified == 0);
}

void ring_stays_bounded() {
    RecordingGl gl;
    Ring ring(gl);
    ring.begin_frame();
    for (size_t i = 0; i < 1000; ++i) {
        const auto pose = pose_of(10, float(i));
        ring.upload(pose.data(), pose.size());
        assert(gl.last_pose == pose);
    }
    assert(ring.size() == Ring::max_textures);
}

void owners_without_frames_keep_a_fixed_ring() {
    RecordingGl gl;
    Ring ring(gl);
    for (size_t i = 0; i < 1000; ++i) {
        const auto pose = pose_of(10, float(i));
        ring.upload(pose.data(), pose.size());
    }
    assert(ring.size() == Ring::initial_textures);
}

void tall_and_empty_poses_respecify() {
    RecordingGl gl;
    Ring ring(gl);
    const auto tall = pose_of(Ring::initial_bone_rows + 64, 1);
    const GLuint first = ring.upload(tall.data(), tall.size());
    assert(gl.respecified == 1);
    assert(gl.heights.at(first) == GLsizei(Ring::initial_bone_rows + 64));
    assert(gl.last_pose == tall);
    const GLuint empty = ring.upload(nullptr, 0);
    assert(gl.heights.at(empty) == 0);
    for (size_t i = 0; i < Ring::initial_textures; ++i) {
        const auto pose = pose_of(20, float(i));
        ring.upload(pose.data(), pose.size());
    }
    // Back at the emptied texture: it is allocated again rather than written past its zero rows.
    assert(ring.current() == empty);
    assert(gl.heights.at(empty) == 20);
}

void destroys_every_texture() {
    RecordingGl gl;
    {
        Ring ring(gl);
        ring.begin_frame();
        for (size_t i = 0; i < 100; ++i) {
            const auto pose = pose_of(10, 0);
            ring.upload(pose.data(), pose.size());
        }
        assert(ring.size() > Ring::initial_textures);
    }
    assert(GLuint(gl.deleted) == gl.next_name - 1);
}

}  // namespace

int main() {
    ordinary_frames_write_in_place();
    full_room_grows_once();
    ring_stays_bounded();
    owners_without_frames_keep_a_fixed_ring();
    tall_and_empty_poses_respecify();
    destroys_every_texture();
    return 0;
}
