#pragma once
#include "Arduino.h"
/** The parts of FastLED that most sketches use: colours, fills and fades, for WS2812 and the like. */
#define FASTLED_VERSION 3009000
typedef uint8_t fract8;
inline uint8_t scale8(uint8_t v, uint8_t by) { return (uint8_t)(v * (by + 1) >> 8); }
inline uint8_t scale8_video(uint8_t v, uint8_t by) { return (uint8_t)((v * by >> 8) + (v && by ? 1 : 0)); }
inline uint8_t qadd8(uint8_t a, uint8_t b) { int v = a + b; return v > 255 ? 255 : (uint8_t)v; }
inline uint8_t qsub8(uint8_t a, uint8_t b) { return a > b ? (uint8_t)(a - b) : 0; }
inline uint8_t sin8(uint8_t x) { return (uint8_t)(sin(x / 256.0 * 2 * PI) * 127.5 + 128); }
inline uint8_t cos8(uint8_t x) { return sin8((uint8_t)(x + 64)); }
inline int16_t sin16(uint16_t x) { return (int16_t)(sin(x / 65536.0 * 2 * PI) * 32767); }
inline uint8_t triwave8(uint8_t x) { return (uint8_t)((x & 0x80 ? 255 - x : x) << 1); }
inline uint8_t ease8InOutQuad(uint8_t i) { uint8_t j = i & 0x80 ? (uint8_t)(255 - i) : i, k = (uint8_t)(scale8(j, j) << 1); return i & 0x80 ? (uint8_t)(255 - k) : k; }
inline uint8_t random8() { return (uint8_t)random(256); }
inline uint8_t random8(uint8_t top) { return (uint8_t)random(top); }
inline uint8_t random8(uint8_t lo, uint8_t hi) { return (uint8_t)random(lo, hi); }
inline uint16_t random16() { return (uint16_t)random(65536); }
inline uint16_t random16(uint16_t top) { return (uint16_t)random(top); }
inline uint16_t random16(uint16_t lo, uint16_t hi) { return (uint16_t)random(lo, hi); }
inline void random16_add_entropy(uint16_t) {}
inline uint8_t beat8(uint16_t bpm, uint32_t since = 0) { return (uint8_t)(((millis() - since) * bpm * 280) >> 16); }
inline uint8_t beatsin8(uint16_t bpm, uint8_t lo = 0, uint8_t hi = 255, uint32_t since = 0, uint8_t phase = 0) { return (uint8_t)(lo + scale8(sin8((uint8_t)(beat8(bpm, since) + phase)), (uint8_t)(hi - lo))); }
inline uint16_t beatsin16(uint16_t bpm, uint16_t lo = 0, uint16_t hi = 65535, uint32_t since = 0, uint16_t phase = 0) { double t = (millis() - since) * bpm / 60000.0 + phase / 65536.0; return (uint16_t)(lo + (sin(t * 2 * PI) * 0.5 + 0.5) * (hi - lo)); }
inline uint8_t lerp8by8(uint8_t a, uint8_t b, uint8_t f) { return b > a ? (uint8_t)(a + scale8((uint8_t)(b - a), f)) : (uint8_t)(a - scale8((uint8_t)(a - b), f)); }

struct CHSV { union { struct { union { uint8_t h, hue; }; union { uint8_t s, sat; }; union { uint8_t v, val; }; }; uint8_t raw[3]; }; CHSV() : h(0), s(0), v(0) {} CHSV(uint8_t h, uint8_t s, uint8_t v) : h(h), s(s), v(v) {} };
enum HSVHue { HUE_RED = 0, HUE_ORANGE = 32, HUE_YELLOW = 64, HUE_GREEN = 96, HUE_AQUA = 128, HUE_BLUE = 160, HUE_PURPLE = 192, HUE_PINK = 224 };
struct CRGB {
  union { struct { union { uint8_t r, red; }; union { uint8_t g, green; }; union { uint8_t b, blue; }; }; uint8_t raw[3]; };
  enum HTMLColorCode { Black = 0, White = 0xFFFFFF, Red = 0xFF0000, Green = 0x008000, Lime = 0x00FF00, Blue = 0x0000FF, Yellow = 0xFFFF00, Orange = 0xFFA500, OrangeRed = 0xFF4500, DarkOrange = 0xFF8C00, Purple = 0x800080, Magenta = 0xFF00FF, Fuchsia = 0xFF00FF, Cyan = 0x00FFFF, Aqua = 0x00FFFF, Teal = 0x008080, Pink = 0xFFC0CB, HotPink = 0xFF69B4, DeepPink = 0xFF1493, Gold = 0xFFD700, Gray = 0x808080, Grey = 0x808080, Navy = 0x000080, SkyBlue = 0x87CEEB, DeepSkyBlue = 0x00BFFF, DodgerBlue = 0x1E90FF, Violet = 0xEE82EE, Indigo = 0x4B0082, Turquoise = 0x40E0D0, Crimson = 0xDC143C, Maroon = 0x800000, ForestGreen = 0x228B22, DarkGreen = 0x006400, DarkBlue = 0x00008B, DarkRed = 0x8B0000, Brown = 0xA52A2A, Coral = 0xFF7F50, Salmon = 0xFA8072, LightBlue = 0xADD8E6, SeaGreen = 0x2E8B57, Chartreuse = 0x7FFF00, Amethyst = 0x9966CC, FairyLight = 0xFFE42D };
  CRGB() : r(0), g(0), b(0) {}
  CRGB(uint8_t r, uint8_t g, uint8_t b) : r(r), g(g), b(b) {}
  CRGB(uint32_t c) : r((uint8_t)(c >> 16)), g((uint8_t)(c >> 8)), b((uint8_t)c) {}
  CRGB(HTMLColorCode c) : CRGB((uint32_t)c) {}
  CRGB(const CHSV &c);
  uint8_t &operator[](uint8_t i) { return raw[i]; }
  CRGB &setRGB(uint8_t R, uint8_t G, uint8_t B) { r = R; g = G; b = B; return *this; }
  CRGB &setHSV(uint8_t h, uint8_t s, uint8_t v) { return *this = CRGB(CHSV(h, s, v)); }
  CRGB &setHue(uint8_t h) { return setHSV(h, 255, 255); }
  CRGB &operator+=(const CRGB &o) { r = qadd8(r, o.r); g = qadd8(g, o.g); b = qadd8(b, o.b); return *this; }
  CRGB &operator-=(const CRGB &o) { r = qsub8(r, o.r); g = qsub8(g, o.g); b = qsub8(b, o.b); return *this; }
  CRGB &operator|=(const CRGB &o) { r = max(r, o.r); g = max(g, o.g); b = max(b, o.b); return *this; }
  CRGB &nscale8(uint8_t k) { r = scale8(r, k); g = scale8(g, k); b = scale8(b, k); return *this; }
  CRGB &nscale8_video(uint8_t k) { r = scale8_video(r, k); g = scale8_video(g, k); b = scale8_video(b, k); return *this; }
  CRGB &operator%=(uint8_t k) { return nscale8_video(k); }
  CRGB &fadeToBlackBy(uint8_t k) { return nscale8((uint8_t)(255 - k)); }
  CRGB &fadeLightBy(uint8_t k) { return nscale8_video((uint8_t)(255 - k)); }
  CRGB lerp8(const CRGB &o, uint8_t f) const { return CRGB(lerp8by8(r, o.r, f), lerp8by8(g, o.g, f), lerp8by8(b, o.b, f)); }
  uint8_t getLuma() const { return (uint8_t)((r * 54 + g * 183 + b * 18) >> 8); }
  uint8_t getAverageLight() const { return (uint8_t)((r + g + b) / 3); }
  explicit operator bool() const { return r || g || b; }
};
inline bool operator==(const CRGB &a, const CRGB &b) { return a.r == b.r && a.g == b.g && a.b == b.b; }
inline bool operator!=(const CRGB &a, const CRGB &b) { return !(a == b); }
inline CRGB operator+(CRGB a, const CRGB &b) { return a += b; }
inline CRGB operator-(CRGB a, const CRGB &b) { return a -= b; }
inline CRGB operator%(CRGB a, uint8_t k) { return a %= k; }
inline CRGB blend(const CRGB &a, const CRGB &b, uint8_t f) { return a.lerp8(b, f); }
inline CRGB &nblend(CRGB &a, const CRGB &b, uint8_t f) { return a = a.lerp8(b, f); }
inline void hsv2rgb_rainbow(const CHSV &c, CRGB &out) { out = CRGB(c); }
inline void fill_solid(CRGB *l, int n, const CRGB &c) { while (n-- > 0) *l++ = c; }
inline void fill_rainbow(CRGB *l, int n, uint8_t hue, uint8_t step = 5) { for (int i = 0; i < n; i++, hue = (uint8_t)(hue + step)) l[i] = CHSV(hue, 240, 255); }
inline void fill_gradient_RGB(CRGB *l, uint16_t n, const CRGB &a, const CRGB &b) { for (int i = 0; i < n; i++) l[i] = blend(a, b, (uint8_t)(n > 1 ? i * 255 / (n - 1) : 0)); }
inline void fadeToBlackBy(CRGB *l, uint16_t n, uint8_t k) { while (n--) (l++)->fadeToBlackBy(k); }
inline void nscale8(CRGB *l, uint16_t n, uint8_t k) { while (n--) (l++)->nscale8(k); }
inline void blur1d(CRGB *l, uint16_t n, fract8 k) { CRGB carry; uint8_t keep = (uint8_t)(255 - k), seep = k >> 1; for (uint16_t i = 0; i < n; i++) { CRGB c = l[i], part = c; part.nscale8(seep); c.nscale8(keep); c += carry; if (i) l[i - 1] += part; l[i] = c; carry = part; } }
typedef enum { NOBLEND = 0, LINEARBLEND = 1 } TBlendType;
struct CRGBPalette16 {
  CRGB entries[16];
  CRGBPalette16() {}
  CRGBPalette16(const CRGB &a) { fill_solid(entries, 16, a); }
  CRGBPalette16(const CRGB &a, const CRGB &b) { fill_gradient_RGB(entries, 16, a, b); }
  CRGBPalette16(const CRGB &a, const CRGB &b, const CRGB &c) { fill_gradient_RGB(entries, 8, a, b); fill_gradient_RGB(entries + 8, 8, b, c); }
  CRGBPalette16(const CRGB &a, const CRGB &b, const CRGB &c, const CRGB &d) { fill_gradient_RGB(entries, 6, a, b); fill_gradient_RGB(entries + 6, 5, b, c); fill_gradient_RGB(entries + 11, 5, c, d); }
  CRGBPalette16(const uint32_t (&c)[16]) { for (int i = 0; i < 16; i++) entries[i] = CRGB(c[i]); }
  CRGB &operator[](int i) { return entries[i & 15]; }
  const CRGB &operator[](int i) const { return entries[i & 15]; }
};
typedef uint32_t TProgmemRGBPalette16[16];
const TProgmemRGBPalette16 RainbowColors_p = {0xFF0000, 0xD52A00, 0xAB5500, 0xAB7F00, 0xABAB00, 0x56D500, 0x00FF00, 0x00D52A, 0x00AB55, 0x0056AA, 0x0000FF, 0x2A00D5, 0x5500AB, 0x7F0081, 0xAB0055, 0xD5002B};
const TProgmemRGBPalette16 HeatColors_p = {0x000000, 0x330000, 0x660000, 0x990000, 0xCC0000, 0xFF0000, 0xFF3300, 0xFF6600, 0xFF9900, 0xFFCC00, 0xFFFF00, 0xFFFF33, 0xFFFF66, 0xFFFF99, 0xFFFFCC, 0xFFFFFF};
const TProgmemRGBPalette16 OceanColors_p = {0x191970, 0x00008B, 0x191970, 0x000080, 0x00008B, 0x0000CD, 0x2E8B57, 0x008080, 0x5F9EA0, 0x0000FF, 0x008B8B, 0x6495ED, 0x7FFFD4, 0x2E8B57, 0x00FFFF, 0x87CEFA};
const TProgmemRGBPalette16 PartyColors_p = {0x5500AB, 0x84007C, 0xB5004B, 0xE5001B, 0xE81700, 0xB84700, 0xAB7700, 0xABAB00, 0xAB5500, 0xDD2200, 0xF2000E, 0xC2003E, 0x8F0071, 0x5F00A1, 0x2F00D0, 0x0007F9};
const TProgmemRGBPalette16 LavaColors_p = {0x000000, 0x800000, 0x000000, 0x800000, 0x8B0000, 0x800000, 0x8B0000, 0x8B0000, 0x8B0000, 0x8B0000, 0xFF0000, 0xFFA500, 0xFFFFFF, 0xFFA500, 0xFF0000, 0x8B0000};
inline CRGB ColorFromPalette(const CRGBPalette16 &p, uint8_t i, uint8_t bright = 255, TBlendType b = LINEARBLEND) { CRGB c = p[i >> 4]; if (b == LINEARBLEND) c = c.lerp8(p[(i >> 4) + 1], (uint8_t)((i & 15) << 4)); return bright == 255 ? c : c.nscale8_video(bright); }

enum EOrder { RGB = 0012, RBG = 0021, GRB = 0102, GBR = 0120, BRG = 0201, BGR = 0210 };
enum LEDColorCorrection { TypicalSMD5050 = 0xFFB0F0, TypicalLEDStrip = 0xFFB0F0, UncorrectedColor = 0xFFFFFF };
struct CLEDController { CRGB *leds = nullptr; int count = 0, pin = -1; CLEDController &setCorrection(uint32_t) { return *this; } CLEDController &setTemperature(uint32_t) { return *this; } CLEDController &setDither(uint8_t = 1) { return *this; } int size() { return count; } };
template <uint8_t PIN, EOrder ORDER = GRB> struct BB_Clockless { static constexpr int pin = PIN; };
template <uint8_t PIN, EOrder ORDER = GRB> struct WS2812B : BB_Clockless<PIN, ORDER> {};
template <uint8_t PIN, EOrder ORDER = GRB> struct WS2812 : BB_Clockless<PIN, ORDER> {};
template <uint8_t PIN, EOrder ORDER = GRB> struct WS2811 : BB_Clockless<PIN, ORDER> {};
template <uint8_t PIN, EOrder ORDER = GRB> struct WS2813 : BB_Clockless<PIN, ORDER> {};
template <uint8_t PIN, EOrder ORDER = GRB> struct SK6812 : BB_Clockless<PIN, ORDER> {};
template <uint8_t PIN> struct NEOPIXEL : BB_Clockless<PIN> {};
class CFastLED {
  CLEDController list[8]; int used = 0; uint8_t bright = 255; uint16_t fps = 0; unsigned long last = 0;

public:
  CLEDController &add(int pin, CRGB *l, int n);
  template <template <uint8_t, EOrder> class CHIP, uint8_t PIN, EOrder ORDER> CLEDController &addLeds(CRGB *l, int n, int = 0) { return add(PIN, l, n); }
  template <template <uint8_t, EOrder> class CHIP, uint8_t PIN> CLEDController &addLeds(CRGB *l, int n, int = 0) { return add(PIN, l, n); }
  template <template <uint8_t> class CHIP, uint8_t PIN> CLEDController &addLeds(CRGB *l, int n, int = 0) { return add(PIN, l, n); }
  void show() { show(bright); }
  void show(uint8_t scale);
  void clear(bool now = false) { for (int i = 0; i < used; i++) fill_solid(list[i].leds, list[i].count, CRGB::Black); if (now) show(); }
  void clearData() { clear(); }
  void showColor(const CRGB &c) { for (int i = 0; i < used; i++) fill_solid(list[i].leds, list[i].count, c); show(); }
  void setBrightness(uint8_t b) { bright = b; }
  uint8_t getBrightness() { return bright; }
  void delay(unsigned long ms) { unsigned long from = millis(); do { show(); ::delay(1); } while (millis() - from < ms); }
  void setMaxPowerInVoltsAndMilliamps(uint8_t, uint32_t) {}
  void setMaxPowerInMilliWatts(uint32_t) {}
  void setMaxRefreshRate(uint16_t f, bool = false) { fps = f; }
  void setCorrection(uint32_t) {}
  void setTemperature(uint32_t) {}
  void setDither(uint8_t = 1) {}
  uint16_t getFPS() { return 60; }
  int size() { return used ? list[0].count : 0; }
  int count() { return used; }
  CRGB *leds() { return used ? list[0].leds : nullptr; }
  CLEDController &operator[](int i) { return list[i]; }
};
extern CFastLED FastLED;
struct BB_Every { unsigned long last, gap; BB_Every(unsigned long g) : last(millis()), gap(g) {} operator bool() { if (millis() - last < gap) return false; last = millis(); return true; } };
#define BB_JOIN2(a, b) a##b
#define BB_JOIN(a, b) BB_JOIN2(a, b)
#define EVERY_N_MILLISECONDS(n) static BB_Every BB_JOIN(every, __LINE__)(n); if (BB_JOIN(every, __LINE__))
#define EVERY_N_MILLIS(n) EVERY_N_MILLISECONDS(n)
#define EVERY_N_SECONDS(n) EVERY_N_MILLISECONDS((n) * 1000UL)
