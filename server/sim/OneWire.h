#pragma once
#include "Arduino.h"
/** The 1-Wire bus, a byte at a time instead of a pulse at a time. */
class OneWire {
  int pin = -1; size_t next = 0;

public:
  OneWire() {}
  explicit OneWire(uint8_t pin) { begin(pin); }
  void begin(uint8_t p) { pin = p; next = 0; }
  uint8_t reset();
  void write(uint8_t v, uint8_t power = 0);
  void write_bytes(const uint8_t *d, uint16_t n, bool = false) { while (n--) write(*d++); }
  uint8_t read();
  void read_bytes(uint8_t *d, uint16_t n) { while (n--) *d++ = read(); }
  void write_bit(uint8_t) {}
  uint8_t read_bit() { return read() != 0; }
  void select(const uint8_t rom[8]) { write(0x55); write_bytes(rom, 8); }
  void skip() { write(0xCC); }
  void depower() {}
  void reset_search() { next = 0; }
  void target_search(uint8_t) { next = 0; }
  bool search(uint8_t *rom, bool = true);
  static uint8_t crc8(const uint8_t *d, uint8_t n);
};
