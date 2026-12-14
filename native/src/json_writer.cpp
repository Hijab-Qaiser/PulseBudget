// PulseBudget native engine - minimal streaming JSON writer (portable).
#include "pulsebudget/json_writer.hpp"

#include <cmath>
#include <cstdio>

namespace pb {

std::string JsonWriter::escape(const std::string& s) {
    std::string o;
    o.reserve(s.size() + 2);
    for (unsigned char c : s) {
        switch (c) {
            case '"': o += "\\\""; break;
            case '\\': o += "\\\\"; break;
            case '\n': o += "\\n"; break;
            case '\r': o += "\\r"; break;
            case '\t': o += "\\t"; break;
            case '\b': o += "\\b"; break;
            case '\f': o += "\\f"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof buf, "\\u%04x", c);
                    o += buf;
                } else {
                    o += static_cast<char>(c);
                }
        }
    }
    return o;
}

void JsonWriter::before_value() {
    if (after_key_) {
        after_key_ = false;
        return;
    }
    if (!first_.empty()) {
        if (!first_.back()) out_ += ',';
        first_.back() = false;
    }
}

void JsonWriter::begin_object() {
    before_value();
    out_ += '{';
    first_.push_back(true);
}

void JsonWriter::end_object() {
    out_ += '}';
    first_.pop_back();
}

void JsonWriter::begin_array() {
    before_value();
    out_ += '[';
    first_.push_back(true);
}

void JsonWriter::end_array() {
    out_ += ']';
    first_.pop_back();
}

void JsonWriter::key(const char* k) {
    before_value();
    out_ += '"';
    out_ += escape(k);
    out_ += "\":";
    after_key_ = true;
}

void JsonWriter::value(const std::string& v) {
    before_value();
    out_ += '"';
    out_ += escape(v);
    out_ += '"';
}

void JsonWriter::value(const char* v) {
    if (v == nullptr) {
        null();
        return;
    }
    value(std::string(v));
}

void JsonWriter::value(bool v) {
    before_value();
    out_ += v ? "true" : "false";
}

void JsonWriter::value(int v) { value(static_cast<long long>(v)); }
void JsonWriter::value(unsigned v) { value(static_cast<unsigned long long>(v)); }
void JsonWriter::value(long v) { value(static_cast<long long>(v)); }
void JsonWriter::value(unsigned long v) { value(static_cast<unsigned long long>(v)); }

void JsonWriter::value(long long v) {
    before_value();
    char buf[32];
    std::snprintf(buf, sizeof buf, "%lld", v);
    out_ += buf;
}

void JsonWriter::value(unsigned long long v) {
    before_value();
    char buf[32];
    std::snprintf(buf, sizeof buf, "%llu", v);
    out_ += buf;
}

void JsonWriter::value(double v) {
    if (!std::isfinite(v)) {
        null();
        return;
    }
    before_value();
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.9g", v);
    out_ += buf;
}

void JsonWriter::null() {
    before_value();
    out_ += "null";
}

}  // namespace pb
