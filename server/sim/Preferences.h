#pragma once
#include "Arduino.h"
/** Settings that survive a restart on a real board. Here they last for one run. */
class Preferences {
  String space; bool open = false, fixed = false;
  size_t put(const char *k, const void *d, size_t n);
  size_t get(const char *k, void *d, size_t n);

public:
  bool begin(const char *name, bool readOnly = false, const char * = nullptr) { space = name; fixed = readOnly; return open = true; }
  void end() { open = false; }
  bool clear();
  bool remove(const char *k);
  bool isKey(const char *k) { return getBytesLength(k) > 0; }
  size_t getBytesLength(const char *k) { return get(k, nullptr, 0); }
  size_t putBytes(const char *k, const void *d, size_t n) { return put(k, d, n); }
  size_t getBytes(const char *k, void *d, size_t n) { return get(k, d, n); }
#define BB_PREF(NAME, T) size_t put##NAME(const char *k, T v) { return put(k, &v, sizeof v); } T get##NAME(const char *k, T other = (T)0) { T v; return get(k, &v, sizeof v) == sizeof v ? v : other; }
  BB_PREF(Char, int8_t) BB_PREF(UChar, uint8_t) BB_PREF(Short, int16_t) BB_PREF(UShort, uint16_t) BB_PREF(Int, int32_t) BB_PREF(UInt, uint32_t) BB_PREF(Long, int32_t) BB_PREF(ULong, uint32_t) BB_PREF(Long64, int64_t) BB_PREF(ULong64, uint64_t) BB_PREF(Float, float) BB_PREF(Double, double) BB_PREF(Bool, bool)
#undef BB_PREF
  size_t putString(const char *k, const String &v) { size_t n = put(k, v.c_str(), v.length() + 1); return n ? n - 1 : 0; }
  String getString(const char *k, const String &other = String()) { size_t n = getBytesLength(k); if (!n) return other; char *b = (char *)malloc(n + 1); get(k, b, n); b[n] = 0; String s(b); free(b); return s; }
};
