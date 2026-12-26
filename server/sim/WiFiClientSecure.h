#pragma once
#include "WiFiClient.h"
/** The same, encrypted. Certificates are checked against the ones this computer trusts, unless the code calls setInsecure(). */
class NetworkClientSecure : public NetworkClient {
public:
  NetworkClientSecure() { secret = true; }
  void setInsecure() { trusting = true; }
  void setCACert(const char *) {}
  void setTrustAnchors(const void *) {}
  void setCACertBundle(const uint8_t *, size_t = 0) {}
  void setCertificate(const char *) {}
  void setPrivateKey(const char *) {}
  void setHandshakeTimeout(unsigned long s) { patience = (uint32_t)s * 1000; }
  bool loadCACert(Stream &, size_t) { return true; }
  int lastError(char *b, size_t n) { if (n) *b = 0; return 0; }
};
typedef NetworkClientSecure WiFiClientSecure;
