#pragma once
#include "Arduino.h"
/** The Servo library: a 50 Hz pulse whose width sets the angle. */
class Servo {
  int pin = -1, lo = 544, hi = 2400, us = 1500;

public:
  int attach(int p, int min = 544, int max = 2400);
  void detach();
  bool attached() const { return pin >= 0; }
  void write(int value) { writeMicroseconds(value < 500 ? (int)map(constrain(value, 0, 180), 0, 180, lo, hi) : value); }
  void writeMicroseconds(int value);
  int read() const { return (int)lround((us - lo) * 180.0 / (hi - lo)); }
  int readMicroseconds() const { return us; }
  void setPeriodHertz(int) {}
};
