#pragma once
#include "Arduino.h"
#define SPI_MSBFIRST MSBFIRST
#define SPI_LSBFIRST LSBFIRST
#define SPI_MODE0 0
#define SPI_MODE1 1
#define SPI_MODE2 2
#define SPI_MODE3 3
#define SPI_HAS_TRANSACTION 1
#define SPI_CLOCK_DIV2 2
#define SPI_CLOCK_DIV4 4
#define SPI_CLOCK_DIV8 8
#define SPI_CLOCK_DIV16 16
#define SPI_CLOCK_DIV32 32
#define SPI_CLOCK_DIV64 64
#define SPI_CLOCK_DIV128 128
#ifdef BB_ESP32
#define FSPI 1
#define HSPI 2
#define VSPI 3
#endif
struct SPISettings { uint32_t hz; uint8_t order; SPISettings(uint32_t hz = 1000000, uint8_t order = MSBFIRST, uint8_t = SPI_MODE0) : hz(hz), order(order) {} };
class SPIClass {
  int bus, sck = -1, miso = -1, mosi = -1, ss = -1;
  uint32_t hz = 1000000;
  uint8_t order = MSBFIRST;
  bool started = false;
  void usual();
  void move(const uint8_t *out, uint8_t *in, size_t n);
  static uint8_t turned(uint8_t v) { uint8_t r = 0; for (int i = 0; i < 8; i++) r |= (uint8_t)((v >> i & 1) << (7 - i)); return r; }

public:
  explicit SPIClass(int bus = 0) : bus(bus) {}
#ifdef BB_PICO
  bool setSCK(int p) { if (sck < 0) usual(); sck = p; return true; }
  bool setRX(int p) { if (sck < 0) usual(); miso = p; return true; }
  bool setTX(int p) { if (sck < 0) usual(); mosi = p; return true; }
  bool setMISO(int p) { return setRX(p); }
  bool setMOSI(int p) { return setTX(p); }
  bool setCS(int p) { if (sck < 0) usual(); ss = p; return true; }
  void begin(bool = false) { begin(-1, -1, -1, -1); }

private:
  void begin(int sck, int miso, int mosi, int ss);

public:
#else
  void begin(int sck = -1, int miso = -1, int mosi = -1, int ss = -1);
#endif
  void end() { started = false; }
  void usingInterrupt(int) {}
  void beginTransaction(SPISettings s) { hz = s.hz; order = s.order; }
  void endTransaction() {}
  uint8_t transfer(uint8_t v) { uint8_t in, out = order == LSBFIRST ? turned(v) : v; move(&out, &in, 1); return order == LSBFIRST ? turned(in) : in; }
  uint16_t transfer16(uint16_t v) { uint8_t o[2] = {(uint8_t)(v >> 8), (uint8_t)v}, i[2]; move(o, i, 2); return (uint16_t)(i[0] << 8 | i[1]); }
  uint32_t transfer32(uint32_t v) { uint32_t h = transfer16((uint16_t)(v >> 16)); return h << 16 | transfer16((uint16_t)v); }
  void transfer(void *buf, size_t n) { move((uint8_t *)buf, (uint8_t *)buf, n); }
  void transfer(const void *out, void *in, size_t n) { move((const uint8_t *)out, (uint8_t *)in, n); }
  void transferBytes(const uint8_t *out, uint8_t *in, uint32_t n) { move(out, in, n); }
  void write(uint8_t v) { transfer(v); }
  void write16(uint16_t v) { transfer16(v); }
  void write32(uint32_t v) { transfer32(v); }
  void writeBytes(const uint8_t *d, uint32_t n) { move(d, nullptr, n); }
  void writePattern(const uint8_t *d, uint8_t size, uint32_t times) { while (times--) move(d, nullptr, size); }
  /** Pixels as the chip holds them, sent high byte first. */
  void writePixels(const void *d, uint32_t n) { const uint8_t *p = (const uint8_t *)d; uint8_t b[512]; while (n) { uint32_t k = n < 512 ? n : 512; for (uint32_t i = 0; i + 1 < k; i += 2) { b[i] = p[i + 1]; b[i + 1] = p[i]; } move(b, nullptr, k); p += k; n -= k; } }
  void setBitOrder(uint8_t o) { order = o; }
  void setDataMode(uint8_t) {}
  void setClockDivider(uint32_t) {}
  void setFrequency(uint32_t f) { hz = f; }
  int pinSS() { if (sck < 0) usual(); return ss; }
  int pinSCK() { if (sck < 0) usual(); return sck; }
  int pinMOSI() { if (sck < 0) usual(); return mosi; }
  int pinMISO() { if (sck < 0) usual(); return miso; }
};
extern SPIClass SPI;
#ifdef BB_PICO
extern SPIClass SPI1;
#endif
