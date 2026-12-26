#pragma once
#include "WiFiClient.h"
/** A server on the board. Whoever opens its page from the app is a visitor here. */
class NetworkServer {
  uint16_t port;

public:
  explicit NetworkServer(uint16_t port = 80, uint8_t = 4) : port(port) {}
  void begin(uint16_t p = 0);
  NetworkClient accept();
  NetworkClient available() { return accept(); }
  bool hasClient();
  void setNoDelay(bool) {}
  void end() {}
  void stop() {}
};
typedef NetworkServer WiFiServer;
