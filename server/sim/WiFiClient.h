#pragma once
#include <memory>
#include "Client.h"
struct BB_Socket;
/** A connection. What's sent goes to the app, which passes it on if it's allowed to. */
class NetworkClient : public Client {
protected:
  std::shared_ptr<BB_Socket> at;
  bool secret = false, trusting = false; uint32_t patience = 10000;
  int open(const char *host, uint16_t port);

public:
  NetworkClient() {}
  explicit NetworkClient(std::shared_ptr<BB_Socket> s) : at(s) {}
  int connect(IPAddress ip, uint16_t port) override { return open(ip.toString().c_str(), port); }
  int connect(const char *host, uint16_t port) override { return open(host, port); }
  int connect(const char *host, uint16_t port, int32_t ms) { patience = (uint32_t)ms; return open(host, port); }
  int connect(const String &host, uint16_t port) { return open(host.c_str(), port); }
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t *d, size_t n) override;
  using Print::write;
  int available() override;
  int read() override { uint8_t c; return read(&c, 1) == 1 ? c : -1; }
  int read(uint8_t *d, size_t n) override;
  int peek() override;
  void stop() override;
  uint8_t connected() override;
  operator bool() override { return connected() || available(); }
  void setNoDelay(bool) {}
  void setConnectionTimeout(uint32_t ms) { patience = ms; }
  IPAddress remoteIP() { return IPAddress(192, 168, 1, 20); }
  uint16_t remotePort() { return 50000; }
  int fd() { return at ? 1 : -1; }
};
typedef NetworkClient WiFiClient;
