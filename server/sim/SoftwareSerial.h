#pragma once
#include "Arduino.h"
/** A serial port on any two pins. */
class SoftwareSerial : public Stream {
  void *uart;

public:
  SoftwareSerial(int rx, int tx, bool = false);
  ~SoftwareSerial();
  SoftwareSerial(const SoftwareSerial &) = delete;
  void begin(long baud);
  void end();
  bool listen() { return true; }
  bool isListening() { return true; }
  bool overflow() { return false; }
  int available() override;
  int read() override;
  int peek() override;
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t *buf, size_t size) override;
  using Print::write;
};
