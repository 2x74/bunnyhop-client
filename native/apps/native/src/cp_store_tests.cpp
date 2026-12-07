// Differential test: the website's kept-checkpoint store and the C++ port take the same steps (the cases of the
// website's test/practice-cp-store.test.ts, corrupt items, a full storage and awkward numbers) and must give the same
// answers and leave the same bytes stored after every step. src/cp-store-oracle.ts produces the website's side.
#include "cp_store.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <fstream>
#include <iostream>
#include <string>

namespace {
using Json = nlohmann::json;

int failures = 0;
long compared = 0;

void fail(const std::string &where, const std::string &what) {
    if (++failures <= 20) std::cerr << "MISMATCH " << where << ": " << what << '\n';
}

// The oracle's storage refuses a new item past `cap` items (the index doesn't count), like a full localStorage.
class CappedStore : public native::MemoryKeyValueStore {
public:
    std::optional<size_t> cap;

    bool set_item(const std::string &key, const std::string &value) override {
        const bool index = key == "bh.cps.v1.index";
        if (cap && !index && !get_item(key) && items() >= *cap) return false;
        return MemoryKeyValueStore::set_item(key, value);
    }

private:
    size_t items() const {
        size_t n = 0;
        for (const auto &key : keys())
            n += key != "bh.cps.v1.index";
        return n;
    }
};

native::StoredCheckpoints stored_from(const Json &step) {
    native::StoredCheckpoints out;
    out.at = step.at("at").get<size_t>();
    for (const auto &item : step.at("list")) {
        native::StoredCheckpoint checkpoint;
        for (size_t k = 0; k < 3; ++k) {
            checkpoint.position[k] = item.at("position")[k].get<double>();
            checkpoint.velocity[k] = item.at("velocity")[k].get<double>();
        }
        checkpoint.yaw = item.at("yaw").get<double>();
        checkpoint.pitch = item.at("pitch").get<double>();
        checkpoint.style = item.at("style").get<std::string>();
        out.list.push_back(std::move(checkpoint));
    }
    return out;
}

Json plain(const std::optional<native::StoredCheckpoints> &stored) {
    if (!stored) return nullptr;
    Json list = Json::array();
    for (const auto &c : stored->list)
        list.push_back(
                {{"position", c.position},
                 {"velocity", c.velocity},
                 {"yaw", c.yaw},
                 {"pitch", c.pitch},
                 {"style", c.style}}
        );
    return {{"at", stored->at}, {"list", list}};
}

Json run_step(const Json &step, native::CheckpointStore &store, CappedStore &storage) {
    const auto op = step.at("op").get<std::string>();
    const auto map = step.value("map", std::string());
    const auto style = step.value("style", std::string());
    const auto track = step.value("track", 0u);
    if (op == "save") return store.save(map, style, track, stored_from(step));
    if (op == "load") return plain(store.load(map, style, track));
    if (op == "clear") store.clear(map, style, track);
    if (op == "poke") storage.MemoryKeyValueStore::set_item(step.at("key"), step.at("value"));
    if (op == "cap") {
        const auto &items = step.at("items");
        storage.cap = items.is_null() ? std::nullopt : std::optional<size_t>(items.get<size_t>());
    }
    if (op == "encode") {
        const auto text = native::encode_stored(stored_from(step));
        return text ? Json(*text) : Json(nullptr);
    }
    if (op == "parse") {
        const auto &text = step.at("text");
        return plain(native::parse_stored(text.is_null() ? std::nullopt : std::optional(text.get<std::string>())));
    }
    return nullptr;
}

void replay_case(const Json &item) {
    const auto name = item.at("name").get<std::string>();
    CappedStore storage;
    double now = 0;
    native::CheckpointStore store(&storage, [&now] { return ++now; });
    const auto &steps = item.at("steps");
    const auto &results = item.at("results");
    for (size_t i = 0; i < steps.size(); ++i) {
        const auto where = name + " step " + std::to_string(i) + " (" + steps[i].at("op").get<std::string>() + ")";
        const auto result = run_step(steps[i], store, storage);
        ++compared;
        if (result != results[i].at("result"))
            fail(where,
                 "answered " + result.dump().substr(0, 300) + ", expected "
                         + results[i].at("result").dump().substr(0, 300));
        if (storage.to_json() != results[i].at("stored"))
            fail(where,
                 "stored " + storage.to_json().dump().substr(0, 400) + ", expected "
                         + results[i].at("stored").dump().substr(0, 400));
    }
}

// Not in the oracle: no storage at all stores nothing and never throws.
void no_storage() {
    native::CheckpointStore store(nullptr, [] { return 1.0; });
    native::StoredCheckpoints one;
    one.list.push_back({{1, 2, 3}, {0, 0, 0}, 0, 0, "autohop"});
    assert(!store.save("bhop_a", "autohop", 0, one));
    assert(!store.load("bhop_a", "autohop", 0));
    store.clear("bhop_a", "autohop", 0);
}

}  // namespace

int main(int argc, char **argv) {
    if (argc != 2) {
        std::cerr << "usage: bunnyhop-native-cp-store-tests <cp-store-oracle.json>\n";
        return 2;
    }
    std::ifstream file(argv[1]);
    const auto oracle = Json::parse(file);
    for (const auto &item : oracle.at("cases"))
        replay_case(item);
    no_storage();
    if (failures) {
        std::cerr << failures << " of " << compared << " steps differ from the website's store\n";
        return 1;
    }
    std::cout << "Kept checkpoint store matches the website: " << oracle.at("cases").size() << " cases, " << compared
              << " steps\n";
    return 0;
}
