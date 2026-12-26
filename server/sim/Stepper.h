#pragma once
#include "Arduino.h"
/** The Stepper library that comes with Arduino: four pins, one step after another. */
class Stepper {
  int pins[4], count, turn, at = 0; unsigned long gap = 0;
  void coils(int step) {
    static const uint8_t four[4] = {0b0101, 0b0110, 0b1010, 0b1001}, two[4] = {0b10, 0b11, 0b01, 0b00};
    for (int i = 0; i < count; i++) digitalWrite((uint8_t)pins[i], (count == 4 ? four : two)[step] >> i & 1);
  }

public:
  Stepper(int turn, int a, int b) : pins{a, b, -1, -1}, count(2), turn(turn) { ready(); }
  Stepper(int turn, int a, int b, int c, int d) : pins{a, b, c, d}, count(4), turn(turn) { ready(); }
  void ready() { for (int i = 0; i < count; i++) pinMode((uint8_t)pins[i], OUTPUT); }
  void setSpeed(long rpm) { gap = rpm > 0 ? 60000000UL / (unsigned long)turn / (unsigned long)rpm : 0; }
  void step(int n) { for (int i = 0, d = n > 0 ? 1 : 3; i < abs(n); i++) { at = (at + d) % 4; coils(at); delayMicroseconds((unsigned)gap); } }
  int version() { return 5; }
};
