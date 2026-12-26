#pragma once
// Used in front of the installed "GFX Library for Arduino". Everything that draws is the library's own code; only the
// last step, sending bytes over the ESP32's fast screen bus, goes to the simulated screen instead of to hardware.
#include_next <Arduino_GFX_Library.h>
#if defined(BB_ESP32) && !defined(CONFIG_IDF_TARGET_ESP32S3)
class Arduino_ESP32QSPI : public Arduino_DataBus {
  int cs, sck, d0, d1, d2, d3, panel = 0;
  uint8_t command = 0;
  void send(uint8_t c, const uint8_t *data, size_t n) { command = c; bb_panel(panel, c, data, n); }
  void more(const uint8_t *data, size_t n) { bb_panel_more(panel, data, n); }

public:
  Arduino_ESP32QSPI(int8_t cs, int8_t sck, int8_t mosi, int8_t miso, int8_t quadwp, int8_t quadhd, bool = false) : cs(cs), sck(sck), d0(mosi), d1(miso), d2(quadwp), d3(quadhd) {}
  bool begin(int32_t = GFX_NOT_DEFINED, int8_t = GFX_NOT_DEFINED) override { panel = bb_panel_open(cs, sck, d0, d1, d2, d3); return true; }
  void beginWrite() override {}
  void endWrite() override {}
  void writeCommand(uint8_t c) override { send(c, nullptr, 0); }
  void writeCommand16(uint16_t c) override { send((uint8_t)(c >> 8), nullptr, 0); }
  void writeCommandBytes(uint8_t *data, uint32_t n) override { if (n) send(data[0], data + 1, n - 1); }
  void write(uint8_t d) override { more(&d, 1); }
  void write16(uint16_t d) override { uint8_t b[] = {(uint8_t)(d >> 8), (uint8_t)d}; more(b, 2); }
  void writeC8D8(uint8_t c, uint8_t d) override { send(c, &d, 1); }
  void writeC8D16(uint8_t c, uint16_t d) override { uint8_t b[] = {(uint8_t)(d >> 8), (uint8_t)d}; send(c, b, 2); }
  void writeC8D16D16(uint8_t c, uint16_t d1, uint16_t d2) override { uint8_t b[] = {(uint8_t)(d1 >> 8), (uint8_t)d1, (uint8_t)(d2 >> 8), (uint8_t)d2}; send(c, b, 4); }
  void writeC8D16D16Split(uint8_t c, uint16_t d1, uint16_t d2) override { writeC8D16D16(c, d1, d2); }
  void writeC8Bytes(uint8_t c, uint8_t *data, uint32_t n) { send(c, data, n); }
  void writeBytes(uint8_t *data, uint32_t n) override { more(data, n); }
  void writeRepeat(uint16_t p, uint32_t n) override {
    uint8_t b[1024];
    for (size_t i = 0; i < sizeof b; i += 2) { b[i] = (uint8_t)(p >> 8); b[i + 1] = (uint8_t)p; }
    for (; n; ) { uint32_t k = n < 512 ? n : 512; more(b, k * 2); n -= k; }
  }
  void writePixels(uint16_t *data, uint32_t n) override {
    uint8_t b[1024];
    while (n) { uint32_t k = n < 512 ? n : 512; for (uint32_t i = 0; i < k; i++) { b[i * 2] = (uint8_t)(data[i] >> 8); b[i * 2 + 1] = (uint8_t)data[i]; } more(b, k * 2); data += k; n -= k; }
  }
  void writeIndexedPixels(uint8_t *data, uint16_t *idx, uint32_t n) override { while (n--) write16(idx[*data++]); }
  void writeIndexedPixelsDouble(uint8_t *data, uint16_t *idx, uint32_t n) override { while (n--) { uint16_t p = idx[*data++]; write16(p); write16(p); } }
};
#endif
