#pragma once
#include "Arduino.h"
#ifdef BB_ESP32
#define I2C_BUFFER_LENGTH 128
#endif

class TwoWire : public Stream {
  int sda, scl;
  bool started = false;
  uint32_t clock = 100000;
  uint8_t address = 0, out[1024], in[1024];
  size_t outSize = 0, inSize = 0, inAt = 0;
  void spend(size_t bytes);
  void (*heard)(int) = nullptr;
  void (*asked)() = nullptr;
  void serve(int address);

public:
  TwoWire(int sda, int scl) : sda(sda), scl(scl) {}
  bool begin() { return begin(-1, -1); }
  /** Answers other boards at an address, instead of asking. */
  bool begin(uint8_t own) { bool ok = begin(-1, -1); serve(own); return ok; }
  bool begin(int own) { return begin((uint8_t)own); }
  void onReceive(void (*fn)(int)) { heard = fn; }
  void onRequest(void (*fn)()) { asked = fn; }
  /** Another board wrote to this one, or wants to read from it. */
  size_t visited(const uint8_t *data, size_t size, uint8_t *reply, size_t want);
#ifdef BB_ESP32
  bool begin(int data, int clk, uint32_t hz = 0);
  bool begin(uint8_t own, int data, int clk, uint32_t hz) { bool ok = begin(data, clk, hz); serve(own); return ok; }
  bool setPins(int data, int clk) { sda = data; scl = clk; return true; }
#else
private:
  bool begin(int data, int clk, uint32_t hz = 0);

public:
#endif
#ifdef BB_PICO
  bool setSDA(int pin) { sda = pin; return true; }
  bool setSCL(int pin) { scl = pin; return true; }
#endif
  void end() { started = false; }
  void setClock(uint32_t hz) { if (hz) clock = hz; }
  uint32_t getClock() { return clock; }
  void setTimeOut(uint16_t) {}
  void beginTransmission(int a) { address = (uint8_t)a; outSize = 0; }
  uint8_t endTransmission(bool stop = true);
  size_t requestFrom(int a, int count, int stop = 1);
  size_t write(uint8_t b) override { if (outSize >= sizeof out) return 0; out[outSize++] = b; return 1; }
  size_t write(const uint8_t *buf, size_t n) override { size_t i = 0; while (i < n && write(buf[i])) i++; return i; }
  using Print::write;
  size_t write(int b) { return write((uint8_t)b); }
  int available() override { return (int)(inSize - inAt); }
  int read() override { return inAt < inSize ? in[inAt++] : -1; }
  int peek() override { return inAt < inSize ? in[inAt] : -1; }
};
extern TwoWire Wire;
#ifndef BB_UNO
extern TwoWire Wire1;
#endif
