#pragma once
// An Arduino core that runs on this computer. It keeps clear of the C++ standard library, so that a sketch can use
// names such as `y1` or `pause` that a desktop's headers would otherwise claim.
#define y0 bb_math_y0
#define y1 bb_math_y1
#define yn bb_math_yn
#define j0 bb_math_j0
#define j1 bb_math_j1
#define jn bb_math_jn
#define gamma bb_math_gamma
#if defined(__cplusplus) && defined(BB_ESP32) // Before the macros below, which these don't survive.
#include <condition_variable>
#include <deque>
#include <mutex>
#include <thread>
#include <vector>
#endif
#include "binary.h"
#include <math.h>
#undef y0
#undef y1
#undef yn
#undef j0
#undef j1
#undef jn
#undef gamma
#ifdef BB_ESP32 // Its own core brings the time functions along. The others don't, so there `time` is free to use as a name.
// On a Mac `timezone` is also a function, which hides the struct that libraries mean.
#define timezone bb_timezone_function
#include <time.h>
#undef timezone
#include <sys/time.h>
#endif
#include <ctype.h>
#include <inttypes.h>
#include <limits.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "pgmspace.h"

typedef uint8_t byte;
typedef bool boolean;
typedef uint16_t word;

#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define INPUT_PULLDOWN 3
#define OUTPUT_OPEN_DRAIN 4
#ifdef BB_ESP32
#define OPEN_DRAIN OUTPUT_OPEN_DRAIN
#endif
#define CHANGE 1
#define FALLING 2
#define RISING 3
typedef enum { LSBFIRST = 0, MSBFIRST = 1 } BitOrder;
#define PI 3.1415926535897932384626433832795
#define HALF_PI 1.5707963267948966192313216916398
#define TWO_PI 6.283185307179586476925286766559
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105
#define EULER 2.718281828459045235360287471352
#define NOT_AN_INTERRUPT (-1)
#define IRAM_ATTR
#define ICACHE_RAM_ATTR
#define DRAM_ATTR
#define RTC_DATA_ATTR

#define constrain(x, lo, hi) ((x) < (lo) ? (lo) : ((x) > (hi) ? (hi) : (x)))
#define radians(d) ((d) * DEG_TO_RAD)
#define degrees(r) ((r) * RAD_TO_DEG)
#define sq(x) ((x) * (x))
#define lowByte(w) ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))
#define bitRead(v, b) (((v) >> (b)) & 1)
#define bitSet(v, b) ((v) |= (1UL << (b)))
#define bitClear(v, b) ((v) &= ~(1UL << (b)))
#define bitToggle(v, b) ((v) ^= (1UL << (b)))
#define bitWrite(v, b, x) ((x) ? bitSet(v, b) : bitClear(v, b))
#define bit(b) (1UL << (b))
#define _BV(b) (1UL << (b))
#define interrupts()
#define noInterrupts()
#define sei()
#define cli()
#define digitalPinToInterrupt(p) (p)
// Libraries that poke at pin registers directly are pointed at a word that does nothing.
#define digitalPinToPort(p) (0)
#define digitalPinToBitMask(p) (0)
#define portOutputRegister(p) (&bb_port)
#define portInputRegister(p) (&bb_port)
#define portModeRegister(p) (&bb_port)

#ifdef __cplusplus
extern "C" {
#endif
extern volatile uint32_t bb_port;
void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t level);
int digitalRead(uint8_t pin);
unsigned long millis(void);
unsigned long micros(void);
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);
void yield(void);
char *itoa(int v, char *buf, int base);
char *utoa(unsigned v, char *buf, int base);
char *ltoa(long v, char *buf, int base);
char *ultoa(unsigned long v, char *buf, int base);
char *dtostrf(double v, signed char width, unsigned char digits, char *buf);
#ifdef __cplusplus
}

#include <initializer_list>
#include "Stream.h"

int analogRead(uint8_t pin);
void analogWrite(uint8_t pin, int value);
void analogReadResolution(int bits);
void analogReference(int mode);
unsigned long pulseIn(uint8_t pin, uint8_t level, unsigned long timeout = 1000000);
unsigned long pulseInLong(uint8_t pin, uint8_t level, unsigned long timeout = 1000000);
void shiftOut(uint8_t data, uint8_t clock, uint8_t order, uint8_t value);
uint8_t shiftIn(uint8_t data, uint8_t clock, uint8_t order);
void tone(uint8_t pin, unsigned frequency, unsigned long duration = 0);
void noTone(uint8_t pin);
void attachInterrupt(uint8_t pin, void (*fn)(), int mode);
void detachInterrupt(uint8_t pin);
long random(long max);
long random(long min, long max);
void randomSeed(unsigned long seed);
long map(long x, long a, long b, long c, long d);
inline uint16_t makeWord(uint8_t h, uint8_t l) { return (uint16_t)((h << 8) | l); }

template <class A, class B> constexpr auto min(A a, B b) -> std::common_type_t<A, B> { return a < b ? a : b; }
template <class A, class B> constexpr auto max(A a, B b) -> std::common_type_t<A, B> { return a < b ? b : a; }

inline bool isAlpha(int c) { return isalpha(c); }
inline bool isAlphaNumeric(int c) { return isalnum(c); }
inline bool isDigit(int c) { return isdigit(c); }
inline bool isSpace(int c) { return isspace(c); }
inline bool isWhitespace(int c) { return c == ' ' || c == '\t'; }
inline bool isUpperCase(int c) { return isupper(c); }
inline bool isLowerCase(int c) { return islower(c); }
inline bool isPunct(int c) { return ispunct(c); }
inline bool isPrintable(int c) { return isprint(c); }
inline bool isHexadecimalDigit(int c) { return isxdigit(c); }

#define SERIAL_8N1 0x800001c
class HardwareSerial : public Stream {
  int port;

public:
  explicit HardwareSerial(int n) : port(n) {}
  void begin(unsigned long baud = 115200, uint32_t = SERIAL_8N1, int = -1, int = -1);
  void end();
  void setPins(int rx, int tx = -1, int = -1, int = -1);
  void setRX(int pin) { setPins(pin, -1); }
  void setTX(int pin) { setPins(-1, pin); }
  void setDebugOutput(bool) {}
  int available() override;
  int read() override;
  int peek() override;
  int availableForWrite() override { return 128; }
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t *buf, size_t size) override;
  using Print::write;
  explicit operator bool() const { return true; }
};
extern HardwareSerial Serial;
#ifndef BB_UNO
extern HardwareSerial Serial1, Serial2;
#endif

BB_NAMES // SDA, A0 and the like, for the board that's used (src/model/boards.ts).

#if defined(BB_ESP32)
void rgbLedWrite(uint8_t pin, uint8_t red, uint8_t green, uint8_t blue);
#define neopixelWrite rgbLedWrite
#define ADC_11db 3
#define ADC_0db 0
#define ADC_2_5db 1
#define ADC_6db 2
bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t bits);
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t bits, int8_t channel);
bool ledcWrite(uint8_t pin, uint32_t duty);
bool ledcDetach(uint8_t pin);
uint32_t ledcWriteTone(uint8_t pin, uint32_t freq);
void analogWriteResolution(uint8_t pin, uint8_t bits);
void analogWriteFrequency(uint8_t pin, uint32_t freq);
void analogSetAttenuation(int);
void analogSetPinAttenuation(uint8_t, int);
uint32_t analogReadMilliVolts(uint8_t pin);
uint32_t esp_random();
// The internet's time, which here is this computer's.
void configTime(long offset, int daylight, const char *server1, const char *server2 = nullptr, const char *server3 = nullptr);
void configTzTime(const char *zone, const char *server1, const char *server2 = nullptr, const char *server3 = nullptr);
bool getLocalTime(struct tm *out, uint32_t ms = 5000);
// Memory outside the chip, which here is just memory.
#define MALLOC_CAP_SPIRAM 1
#define MALLOC_CAP_DMA 2
#define MALLOC_CAP_8BIT 4
#define MALLOC_CAP_INTERNAL 8
inline bool psramFound() { return true; }
inline void *ps_malloc(size_t n) { return malloc(n); }
inline void *ps_calloc(size_t n, size_t size) { return calloc(n, size); }
inline void *ps_realloc(void *p, size_t n) { return realloc(p, n); }
inline void *heap_caps_malloc(size_t n, uint32_t) { return malloc(n); }
inline void *heap_caps_aligned_alloc(size_t, size_t n, uint32_t) { return malloc(n); }
inline void heap_caps_free(void *p) { free(p); }
// A Mac turns down sizes that aren't a multiple of the alignment. The ESP32 doesn't mind.
inline void *bb_aligned_alloc(size_t align, size_t n) { return aligned_alloc(align, (n + align - 1) / align * align); }
#define aligned_alloc(align, n) bb_aligned_alloc(align, n)
// A screen that's part of the board, for the drawing library to send to. See gfx/Arduino_GFX_Library.h.
int bb_panel_open(int cs, int sck, int d0, int d1, int d2, int d3);
void bb_panel(int panel, uint8_t command, const uint8_t *data, size_t size);
void bb_panel_more(int panel, const uint8_t *data, size_t size);
inline void vTaskDelay(uint32_t ticks) { delay(ticks); }
struct EspClass {
  void restart();
  uint32_t getFreeHeap() { return 280000; }
  uint32_t getHeapSize() { return 327680; }
  uint32_t getCpuFreqMHz() { return F_CPU / 1000000; }
  const char *getChipModel() { return BB_CHIP; }
  uint8_t getChipRevision() { return 3; }
  uint8_t getChipCores() { return BB_CORES; }
  uint32_t getFlashChipSize() { return 4194304; }
  uint64_t getEfuseMac() { return 0x5E4C3B2A1908ULL; }
};
extern EspClass ESP;
#elif defined(BB_PICO)
void analogWriteResolution(int bits);
void analogWriteFreq(uint32_t freq);
void analogWriteRange(uint32_t range);
#else
#define DEFAULT 1
#define INTERNAL 3
#define EXTERNAL 0
#endif

#ifdef BB_ESP32
#include "freertos/FreeRTOS.h"
#endif
void setup();
void loop();
#endif
