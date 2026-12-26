#pragma once
#include "Print.h"

class Stream : public Print {
protected:
  unsigned long _timeout = 1000;
  int timedRead();
  int timedPeek();

public:
  virtual int available() = 0;
  virtual int read() = 0;
  virtual int peek() = 0;
  void setTimeout(unsigned long ms) { _timeout = ms; }
  unsigned long getTimeout() { return _timeout; }
  size_t readBytes(char *buf, size_t size);
  size_t readBytes(uint8_t *buf, size_t size) { return readBytes((char *)buf, size); }
  size_t readBytesUntil(char end, char *buf, size_t size);
  String readString();
  String readStringUntil(char end);
  long parseInt();
  float parseFloat();
  bool find(const char *target);
};
