// PulseBudget native engine - minimal streaming JSON writer (portable).
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace pb {

class JsonWriter {
public:
    explicit JsonWriter(std::string& out) : out_(out) {}

    void begin_object();
    void end_object();
    void begin_array();
    void end_array();
    void key(const char* k);

    void value(const std::string& v);
    void value(const char* v);
    void value(bool v);
    void value(int v);
    void value(unsigned v);
    void value(long v);
    void value(unsigned long v);
    void value(long long v);
    void value(unsigned long long v);
    void value(double v);  // non-finite values are written as null
    void null();

    template <typename T>
    void kv(const char* k, const T& v) {
        key(k);
        value(v);
    }
    void kv_null(const char* k) {
        key(k);
        null();
    }

    static std::string escape(const std::string& s);

private:
    void before_value();
    std::string& out_;
    std::vector<bool> first_;  // per open container: no element written yet
    bool after_key_ = false;
};

}  // namespace pb
