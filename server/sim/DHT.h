#pragma once
#include "Arduino.h"
#define DHT11 11
#define DHT12 12
#define DHT21 21
#define DHT22 22
#define AM2301 21
#define AM2302 22
/** The Adafruit DHT library's calls, answered by the DHT22 wired to that pin. */
class DHT {
  uint8_t pin;

public:
  DHT(uint8_t pin, uint8_t, uint8_t = 6) : pin(pin) {}
  void begin(uint8_t = 55) {}
  bool read(bool = false) { return !isnan(readHumidity()); }
  float readTemperature(bool fahrenheit = false, bool = false);
  float readHumidity(bool = false);
  float convertCtoF(float c) { return c * 1.8f + 32; }
  float convertFtoC(float f) { return (f - 32) / 1.8f; }
  float computeHeatIndex(bool fahrenheit = true) { return computeHeatIndex(readTemperature(fahrenheit), readHumidity(), fahrenheit); }
  float computeHeatIndex(float t, float h, bool fahrenheit = true);
};
