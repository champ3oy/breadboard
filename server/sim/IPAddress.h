#pragma once
#include "Arduino.h"
class IPAddress : public Printable {
  uint8_t b[4];

public:
  IPAddress(uint8_t a = 0, uint8_t c = 0, uint8_t d = 0, uint8_t e = 0) : b{a, c, d, e} {}
  IPAddress(uint32_t v) { memcpy(b, &v, 4); }
  operator uint32_t() const { uint32_t v; memcpy(&v, b, 4); return v; }
  uint8_t operator[](int i) const { return b[i]; }
  uint8_t &operator[](int i) { return b[i]; }
  bool fromString(const char *s) { unsigned a, c, d, e; if (sscanf(s, "%u.%u.%u.%u", &a, &c, &d, &e) != 4) return false; b[0] = (uint8_t)a; b[1] = (uint8_t)c; b[2] = (uint8_t)d; b[3] = (uint8_t)e; return true; }
  bool fromString(const String &s) { return fromString(s.c_str()); }
  String toString() const { char t[16]; snprintf(t, sizeof t, "%u.%u.%u.%u", b[0], b[1], b[2], b[3]); return String(t); }
  size_t printTo(Print &p) const override { return p.print(toString()); }
};
#define INADDR_NONE IPAddress(0, 0, 0, 0)
