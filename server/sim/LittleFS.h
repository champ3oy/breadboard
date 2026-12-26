#pragma once
#include "FS.h"
class BB_Flash : public BB_FileSystem {
public:
  bool begin(bool = false, const char * = "", uint8_t = 10, const char * = nullptr) { return ready = true; }
  bool format();
  void end() { ready = false; }
  size_t totalBytes() { return 1441792; }
};
extern BB_Flash LittleFS;
