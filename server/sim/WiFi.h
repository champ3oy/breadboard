#pragma once
#include "Arduino.h"
#if !defined(BB_ESP32) && !defined(ARDUINO_RASPBERRY_PI_PICO_W)
#error This board has no Wi-Fi. Use an ESP32 board or a Pico W.
#endif
#include <memory>
#include "Client.h"
#include "WiFiClient.h"
#include "WiFiServer.h"
/** Wi-Fi that's always in range. Requests to the internet are made by the app, and only if the person allows it. */
typedef enum { WL_NO_SHIELD = 255, WL_IDLE_STATUS = 0, WL_NO_SSID_AVAIL = 1, WL_SCAN_COMPLETED = 2, WL_CONNECTED = 3, WL_CONNECT_FAILED = 4, WL_CONNECTION_LOST = 5, WL_DISCONNECTED = 6 } wl_status_t;
typedef enum { WIFI_OFF = 0, WIFI_STA = 1, WIFI_AP = 2, WIFI_AP_STA = 3 } wifi_mode_t;
#define WIFI_MODE_NULL WIFI_OFF
#define WIFI_MODE_STA WIFI_STA
#define WIFI_MODE_AP WIFI_AP
#define WIFI_AUTH_OPEN 0
#define WIFI_AUTH_WPA2_PSK 3
class WiFiClass {
  String name; double joined = -1; wifi_mode_t how = WIFI_OFF; bool ap = false; String host = "breadboard";

public:
  bool mode(wifi_mode_t m) { how = m; if (m == WIFI_OFF) joined = -1; return true; }
  wifi_mode_t getMode() { return how; }
  wl_status_t begin(const char *ssid, const char *pass = nullptr, int = 0, const uint8_t * = nullptr, bool = true);
  wl_status_t begin(const String &ssid, const String &pass = String()) { return begin(ssid.c_str(), pass.c_str()); }
  wl_status_t begin();
  wl_status_t status();
  uint8_t waitForConnectResult(unsigned long = 60000) { while (joined >= 0 && status() != WL_CONNECTED) delay(20); return status(); }
  bool isConnected() { return status() == WL_CONNECTED; }
  bool reconnect() { return begin(name.c_str()), true; }
  bool disconnect(bool = false, bool = false) { joined = -1; return true; }
  bool setAutoReconnect(bool) { return true; }
  bool setAutoConnect(bool) { return true; }
  void persistent(bool) {}
  bool setSleep(bool) { return true; }
  bool setTxPower(int) { return true; }
  bool setMinSecurity(int) { return true; }
  bool setHostname(const char *h) { host = h; return true; }
  const char *getHostname() { return host.c_str(); }
  bool config(IPAddress, IPAddress = IPAddress(), IPAddress = IPAddress(), IPAddress = IPAddress(), IPAddress = IPAddress()) { return true; }
  IPAddress localIP() { return isConnected() ? IPAddress(192, 168, 1, 50) : IPAddress(); }
  IPAddress gatewayIP() { return isConnected() ? IPAddress(192, 168, 1, 1) : IPAddress(); }
  IPAddress subnetMask() { return IPAddress(255, 255, 255, 0); }
  IPAddress dnsIP(uint8_t = 0) { return gatewayIP(); }
  String macAddress() { return "24:0A:C4:00:01:10"; }
  uint8_t *macAddress(uint8_t *m) { const uint8_t v[] = {0x24, 0x0A, 0xC4, 0, 1, 0x10}; memcpy(m, v, 6); return m; }
  String SSID() { return isConnected() ? name : String(); }
  int32_t RSSI() { return isConnected() ? -52 : 0; }
  int32_t channel() { return 6; }
  int16_t scanNetworks(bool = false, bool = false) { delay(2000); return 2; }
  int16_t scanComplete() { return 2; }
  void scanDelete() {}
  String SSID(int i) { return i ? "Neighbour" : name.length() ? name : String("Your network"); }
  int32_t RSSI(int i) { return i ? -81 : -52; }
  int encryptionType(int) { return WIFI_AUTH_WPA2_PSK; }
  int hostByName(const char *, IPAddress &ip) { ip = IPAddress(203, 0, 113, 1); return isConnected(); }
  bool softAP(const char *n, const char * = nullptr, int = 1, int = 0, int = 4) { ap = true; if (how == WIFI_OFF) how = WIFI_AP; (void)n; return true; }
  bool softAP(const String &n, const String & = String()) { return softAP(n.c_str()); }
  bool softAPConfig(IPAddress, IPAddress, IPAddress) { return true; }
  bool softAPdisconnect(bool = false) { ap = false; return true; }
  IPAddress softAPIP() { return ap ? IPAddress(192, 168, 4, 1) : IPAddress(); }
  uint8_t softAPgetStationNum() { return ap ? 1 : 0; }
  bool reachable() { return ap || isConnected(); }
  template <class F> int onEvent(F, int = 0) { return 0; }
};
extern WiFiClass WiFi;
