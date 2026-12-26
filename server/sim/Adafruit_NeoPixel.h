#pragma once
#include "Arduino.h"
/** Lights that each have a colour. The real library times each bit; this one hands over whole colours. */
typedef uint16_t neoPixelType;
#define NEO_RGB 0x06
#define NEO_RBG 0x09
#define NEO_GRB 0x52
#define NEO_GBR 0xA1
#define NEO_BRG 0x58
#define NEO_BGR 0xA4
#define NEO_RGBW 0xC6
#define NEO_GRBW 0xD2
#define NEO_KHZ800 0x0000
#define NEO_KHZ400 0x0100
class Adafruit_NeoPixel {
  uint16_t count; int pin; uint8_t bright = 0; bool ready = false; neoPixelType type; uint8_t *px;

public:
  Adafruit_NeoPixel(uint16_t n = 0, int16_t p = 6, neoPixelType t = NEO_GRB + NEO_KHZ800) : count(n), pin(p), type(t), px((uint8_t *)calloc(n ? n : 1, 3)) {}
  ~Adafruit_NeoPixel() { free(px); }
  Adafruit_NeoPixel(const Adafruit_NeoPixel &) = delete;
  bool begin() { if (pin >= 0) { pinMode((uint8_t)pin, OUTPUT); digitalWrite((uint8_t)pin, LOW); } return ready = true; }
  void show();
  void setPin(int16_t p) { pin = p; if (ready) begin(); }
  int16_t getPin() const { return (int16_t)pin; }
  void updateLength(uint16_t n) { free(px); px = (uint8_t *)calloc(n ? n : 1, 3); count = n; }
  void updateType(neoPixelType t) { type = t; }
  void setPixelColor(uint16_t i, uint8_t r, uint8_t g, uint8_t b) { if (i >= count) return; uint8_t c[] = {r, g, b}; for (int k = 0; k < 3; k++) px[i * 3 + k] = bright ? (uint8_t)(c[k] * bright >> 8) : c[k]; }
  void setPixelColor(uint16_t i, uint8_t r, uint8_t g, uint8_t b, uint8_t) { setPixelColor(i, r, g, b); }
  void setPixelColor(uint16_t i, uint32_t c) { setPixelColor(i, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c); }
  uint32_t getPixelColor(uint16_t i) const { if (i >= count) return 0; const uint8_t *p = px + i * 3; auto up = [this](uint8_t v) { return bright ? (uint32_t)min(255, (v << 8) / bright) : v; }; return up(p[0]) << 16 | up(p[1]) << 8 | up(p[2]); }
  void fill(uint32_t c = 0, uint16_t from = 0, uint16_t n = 0) { for (uint16_t i = from; i < (n ? min(from + n, count) : count); i++) setPixelColor(i, c); }
  void clear() { memset(px, 0, count * 3); }
  void setBrightness(uint8_t b) { uint8_t next = (uint8_t)(b + 1), old = bright; if (next == old) return; for (int i = 0; i < count * 3; i++) { int full = old ? min(255, (px[i] << 8) / old) : px[i]; px[i] = next ? (uint8_t)(full * next >> 8) : (uint8_t)full; } bright = next; }
  uint8_t getBrightness() const { return (uint8_t)(bright - 1); }
  uint16_t numPixels() const { return count; }
  uint8_t *getPixels() const { return px; }
  bool canShow() { return true; }
  static uint8_t sine8(uint8_t x) { return (uint8_t)(sin(x / 256.0 * 2 * PI) * 127.5 + 128); }
  static uint8_t gamma8(uint8_t x) { return (uint8_t)(pow(x / 255.0, 2.6) * 255 + 0.5); }
  static uint32_t gamma32(uint32_t c) { return Color(gamma8((uint8_t)(c >> 16)), gamma8((uint8_t)(c >> 8)), gamma8((uint8_t)c)); }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b) { return (uint32_t)r << 16 | (uint32_t)g << 8 | b; }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b, uint8_t w) { return (uint32_t)w << 24 | Color(r, g, b); }
  static uint32_t ColorHSV(uint16_t hue, uint8_t sat = 255, uint8_t val = 255);
  void rainbow(uint16_t first = 0, int8_t turns = 1, uint8_t sat = 255, uint8_t b = 255, bool soft = true) { for (uint16_t i = 0; i < count; i++) { uint32_t c = ColorHSV((uint16_t)(first + (i * turns * 65536L) / count), sat, b); setPixelColor(i, soft ? gamma32(c) : c); } }
};
