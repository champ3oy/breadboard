#pragma once
#include "WString.h"
#include <stdarg.h>
#define DEC 10
#define HEX 16
#define OCT 8
#define BIN 2

class Print;
class Printable { public: virtual ~Printable() {} virtual size_t printTo(Print &p) const = 0; };

class Print {
  int failed = 0;
  size_t number(unsigned long long v, bool negative, int base);

protected:
  void setWriteError(int e = 1) { failed = e; }

public:
  virtual ~Print() {}
  int getWriteError() { return failed; }
  void clearWriteError() { failed = 0; }
  virtual size_t write(uint8_t) = 0;
  virtual size_t write(const uint8_t *buf, size_t size) { size_t n = 0; while (size--) n += write(*buf++); return n; }
  size_t write(const char *s) { return s ? write((const uint8_t *)s, strlen(s)) : 0; }
  size_t write(const char *s, size_t n) { return write((const uint8_t *)s, n); }
  virtual int availableForWrite() { return 0; }
  virtual void flush() {}

  size_t print(const __FlashStringHelper *s) { return write(reinterpret_cast<const char *>(s)); }
  size_t print(const String &s) { return write(s.c_str(), s.length()); }
  size_t print(const char *s) { return write(s); }
  size_t print(char c) { return write((uint8_t)c); }
  size_t print(unsigned char v, int base = DEC) { return number(v, false, base); }
  size_t print(int v, int base = DEC) { return print((long long)v, base); }
  size_t print(unsigned v, int base = DEC) { return number(v, false, base); }
  size_t print(long v, int base = DEC) { return print((long long)v, base); }
  size_t print(unsigned long v, int base = DEC) { return number(v, false, base); }
  size_t print(long long v, int base = DEC);
  size_t print(unsigned long long v, int base = DEC) { return number(v, false, base); }
  size_t print(double v, int digits = 2);
  size_t print(const Printable &p) { return p.printTo(*this); }

  size_t println() { return write("\r\n"); }
  template <class T> size_t println(const T &v) { size_t n = print(v); return n + println(); }
  template <class T> size_t println(const T &v, int how) { size_t n = print(v, how); return n + println(); }
#ifndef BB_UNO // The Uno's Print has no printf, so code using it shouldn't build here either.
  size_t printf(const char *format, ...) __attribute__((format(printf, 2, 3)));
#endif
};
