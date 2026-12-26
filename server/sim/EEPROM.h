#pragma once
#include "Arduino.h"
/** Lasts for one run: every run starts with a blank board. */
class EEPROMClass {
  uint8_t data[4096];

public:
  EEPROMClass() { memset(data, 0xff, sizeof data); }
  bool begin(size_t = 0) { return true; }
  bool commit() { return true; }
  void end() {}
  size_t length() { return sizeof data; }
  uint8_t read(int i) { return i >= 0 && i < (int)sizeof data ? data[i] : 0xff; }
  void write(int i, uint8_t v) { if (i >= 0 && i < (int)sizeof data) data[i] = v; }
  void update(int i, uint8_t v) { write(i, v); }
  template <class T> T &get(int i, T &v) { for (size_t k = 0; k < sizeof v; k++) ((uint8_t *)&v)[k] = read(i + (int)k); return v; }
  template <class T> const T &put(int i, const T &v) { for (size_t k = 0; k < sizeof v; k++) write(i + (int)k, ((const uint8_t *)&v)[k]); return v; }
};
extern EEPROMClass EEPROM;
