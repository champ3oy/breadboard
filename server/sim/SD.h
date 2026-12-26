#pragma once
#include "FS.h"
#include "SPI.h"
#define CARD_NONE 0
#define CARD_MMC 1
#define CARD_SD 2
#define CARD_SDHC 3
/** The card starts empty each time the code runs. */
class SDClass : public BB_FileSystem {
public:
  bool begin(int cs = -1);
#ifndef BB_UNO
  bool begin(int cs, SPIClass &spi, uint32_t = 4000000, const char * = "/sd", uint8_t = 5, bool = false);
#endif
  bool begin(uint32_t, int cs) { return begin(cs); }
  void end() { ready = false; }
  uint8_t cardType() { return ready ? CARD_SDHC : CARD_NONE; }
  uint64_t cardSize() { return ready ? 8ULL << 30 : 0; }
  uint64_t totalBytes() { return cardSize(); }
};
extern SDClass SD;
