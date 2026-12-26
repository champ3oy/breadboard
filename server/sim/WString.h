#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

class __FlashStringHelper;
#define PSTR(s) (s)
#define F(s) (reinterpret_cast<const __FlashStringHelper *>(PSTR(s)))

/** Arduino's String. No standard library in here, so its names stay free for the sketch. */
class String {
  char *p = nullptr;
  unsigned n = 0, cap = 0;
  void put(const char *s, unsigned len);
  void number(unsigned long long v, bool negative, unsigned char base);

public:
  String(const char *s = "") { if (s) put(s, (unsigned)strlen(s)); else put("", 0); }
  String(const char *s, unsigned len) { put(s, len); }
  String(const String &s) { put(s.c_str(), s.n); }
  String(String &&s) noexcept : p(s.p), n(s.n), cap(s.cap) { s.p = nullptr; s.n = s.cap = 0; }
  String(const __FlashStringHelper *s) : String(reinterpret_cast<const char *>(s)) {}
  explicit String(char c) { put(&c, 1); }
  explicit String(unsigned char v, unsigned char base = 10) { number(v, false, base); }
  explicit String(int v, unsigned char base = 10) : String((long long)v, base) {}
  explicit String(unsigned v, unsigned char base = 10) { number(v, false, base); }
  explicit String(long v, unsigned char base = 10) : String((long long)v, base) {}
  explicit String(unsigned long v, unsigned char base = 10) { number(v, false, base); }
  explicit String(long long v, unsigned char base = 10);
  explicit String(unsigned long long v, unsigned char base = 10) { number(v, false, base); }
  explicit String(float v, unsigned decimals = 2) : String((double)v, decimals) {}
  explicit String(double v, unsigned decimals = 2);
  ~String() { free(p); }

  String &operator=(const String &s) { if (this != &s) { n = 0; put(s.c_str(), s.n); } return *this; }
  String &operator=(String &&s) noexcept { if (this != &s) { free(p); p = s.p; n = s.n; cap = s.cap; s.p = nullptr; s.n = s.cap = 0; } return *this; }
  String &operator=(const char *s) { String t(s); return *this = static_cast<String &&>(t); }
  String &operator=(const __FlashStringHelper *s) { return *this = reinterpret_cast<const char *>(s); }

  const char *c_str() const { return p ? p : ""; }
  char *begin() { return p; }
  char *end() { return p + n; }
  const char *begin() const { return c_str(); }
  const char *end() const { return c_str() + n; }
  unsigned length() const { return n; }
  bool isEmpty() const { return !n; }
  void clear() { n = 0; if (p) *p = 0; }
  bool reserve(unsigned size);
  explicit operator bool() const { return true; }

  bool concat(const char *s, unsigned len) { put(s, len); return true; }
  bool concat(const char *s) { if (s) put(s, (unsigned)strlen(s)); return s; }
  bool concat(const String &s) { String t(s); put(t.c_str(), t.n); return true; }
  bool concat(const __FlashStringHelper *s) { return concat(reinterpret_cast<const char *>(s)); }
  bool concat(char c) { put(&c, 1); return true; }
  template <class T> bool concat(T v) { return concat(String(v)); }
  template <class T> String &operator+=(const T &v) { concat(v); return *this; }
  String &operator+=(const char *s) { concat(s); return *this; }

  int compareTo(const String &s) const { return strcmp(c_str(), s.c_str()); }
  bool equals(const String &s) const { return n == s.n && !compareTo(s); }
  bool equals(const char *s) const { return !strcmp(c_str(), s ? s : ""); }
  bool equalsIgnoreCase(const String &s) const { return n == s.n && !strcasecmp(c_str(), s.c_str()); }
  bool operator==(const String &s) const { return equals(s); }
  bool operator==(const char *s) const { return equals(s); }
  bool operator!=(const String &s) const { return !equals(s); }
  bool operator!=(const char *s) const { return !equals(s); }
  bool operator<(const String &s) const { return compareTo(s) < 0; }
  bool operator>(const String &s) const { return compareTo(s) > 0; }
  bool operator<=(const String &s) const { return compareTo(s) <= 0; }
  bool operator>=(const String &s) const { return compareTo(s) >= 0; }

  char charAt(unsigned i) const { return i < n ? p[i] : 0; }
  void setCharAt(unsigned i, char c) { if (i < n) p[i] = c; }
  char operator[](unsigned i) const { return charAt(i); }
  char &operator[](unsigned i) { static char none; if (i >= n) { none = 0; return none; } return p[i]; }
  void getBytes(unsigned char *buf, unsigned size, unsigned from = 0) const;
  void toCharArray(char *buf, unsigned size, unsigned from = 0) const { getBytes((unsigned char *)buf, size, from); }

  bool startsWith(const String &s, unsigned from = 0) const { return from + s.n <= n && !strncmp(c_str() + from, s.c_str(), s.n); }
  bool endsWith(const String &s) const { return s.n <= n && !strcmp(c_str() + n - s.n, s.c_str()); }
  int indexOf(char c, unsigned from = 0) const { const char *f = from < n ? strchr(p + from, c) : nullptr; return f ? (int)(f - p) : -1; }
  int indexOf(const String &s, unsigned from = 0) const { const char *f = from < n ? strstr(p + from, s.c_str()) : nullptr; return f ? (int)(f - p) : -1; }
  int lastIndexOf(char c) const { const char *f = n ? strrchr(p, c) : nullptr; return f ? (int)(f - p) : -1; }
  int lastIndexOf(char c, unsigned from) const { for (int i = (int)(from < n ? from + 1 : n) - 1; i >= 0; i--) if (p[i] == c) return i; return -1; }
  int lastIndexOf(const String &s) const { for (int i = (int)n - (int)s.n; i >= 0; i--) if (startsWith(s, (unsigned)i)) return i; return -1; }
  String substring(unsigned from) const { return substring(from, n); }
  String substring(unsigned from, unsigned to) const { if (from > to) { unsigned t = from; from = to; to = t; } if (to > n) to = n; return from >= to ? String() : String(p + from, to - from); }

  void replace(char a, char b) { for (unsigned i = 0; i < n; i++) if (p[i] == a) p[i] = b; }
  void replace(const String &a, const String &b);
  void remove(unsigned from) { remove(from, n); }
  void remove(unsigned from, unsigned count);
  void toLowerCase();
  void toUpperCase();
  void trim();
  long toInt() const { return atol(c_str()); }
  float toFloat() const { return (float)atof(c_str()); }
  double toDouble() const { return atof(c_str()); }
};
typedef String StringSumHelper;

template <class T> inline String operator+(const String &a, const T &b) { String r(a); r += b; return r; }
inline String operator+(const String &a, const char *b) { String r(a); r += b; return r; }
template <class T> inline String operator+(String &&a, const T &b) { a += b; return static_cast<String &&>(a); }
inline String operator+(String &&a, const char *b) { a += b; return static_cast<String &&>(a); }
inline String operator+(const char *a, const String &b) { String r(a); r += b; return r; }
inline String operator+(const __FlashStringHelper *a, const String &b) { String r(a); r += b; return r; }
inline bool operator==(const char *a, const String &b) { return b == a; }
