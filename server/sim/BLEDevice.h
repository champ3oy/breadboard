#pragma once
#include "Arduino.h"
#ifndef BB_ESP32
#error Bluetooth here needs an ESP32 board.
#endif
#include <string>
#include <vector>
/** The board as a Bluetooth peripheral: services with values that a phone reads, writes and listens to. */
class BLEUUID {
  std::string id;

public:
  BLEUUID() {}
  BLEUUID(const char *s) : id(s) { for (auto &c : id) c = (char)tolower((unsigned char)c); }
  BLEUUID(const String &s) : BLEUUID(s.c_str()) {}
  BLEUUID(uint16_t v) { char b[8]; snprintf(b, sizeof b, "%04x", v); id = b; }
  String toString() const { return id.c_str(); }
  bool equals(const BLEUUID &o) const { return id == o.id; }
  bool operator==(const BLEUUID &o) const { return id == o.id; }
  const std::string &text() const { return id; }
};
class BLEDescriptor {
public:
  BLEDescriptor(const char *, uint16_t = 100) {}
  BLEDescriptor(uint16_t) {}
  virtual ~BLEDescriptor() {}
  void setValue(const char *) {}
  void setValue(const String &) {}
};
class BLECharacteristic;
class BLECharacteristicCallbacks {
public:
  virtual ~BLECharacteristicCallbacks() {}
  virtual void onRead(BLECharacteristic *) {}
  virtual void onWrite(BLECharacteristic *) {}
  virtual void onNotify(BLECharacteristic *) {}
};
class BLECharacteristic {
  BLEUUID id; uint32_t can; std::string value; BLECharacteristicCallbacks *calls = nullptr; bool heard = false;
  friend struct BB_Radio;
  friend class BLEService;

public:
  static const uint32_t PROPERTY_READ = 1, PROPERTY_WRITE = 2, PROPERTY_NOTIFY = 4, PROPERTY_BROADCAST = 8, PROPERTY_INDICATE = 16, PROPERTY_WRITE_NR = 32;
  BLECharacteristic(BLEUUID id, uint32_t can = 0) : id(id), can(can) {}
  void addDescriptor(BLEDescriptor *) {}
  void setCallbacks(BLECharacteristicCallbacks *c) { calls = c; }
  BLEUUID getUUID() { return id; }
  void setValue(const uint8_t *d, size_t n) { value.assign((const char *)d, n); }
  void setValue(const char *s) { value = s; }
  void setValue(const String &s) { value.assign(s.c_str(), s.length()); }
  void setValue(const std::string &s) { value = s; }
  void setValue(uint16_t v) { setValue((uint8_t *)&v, 2); }
  void setValue(uint32_t v) { setValue((uint8_t *)&v, 4); }
  void setValue(int v) { setValue((uint8_t *)&v, 4); }
  void setValue(float v) { setValue((uint8_t *)&v, 4); }
  void setValue(double v) { setValue((uint8_t *)&v, 8); }
  String getValue() { String s; for (char c : value) s += c; return s; }
  uint8_t *getData() { return (uint8_t *)value.data(); }
  size_t getLength() { return value.size(); }
  void notify(bool = true);
  void indicate() { notify(); }
};
class BLEService {
  BLEUUID id; std::vector<BLECharacteristic *> list; bool on = false;
  friend struct BB_Radio;

public:
  explicit BLEService(BLEUUID id) : id(id) {}
  BLECharacteristic *createCharacteristic(BLEUUID c, uint32_t can) { auto *x = new BLECharacteristic(c, can); addCharacteristic(x); return x; }
  void addCharacteristic(BLECharacteristic *c) { list.push_back(c); }
  BLECharacteristic *getCharacteristic(BLEUUID c) { for (auto *x : list) if (x->id == c) return x; return nullptr; }
  BLEUUID getUUID() { return id; }
  void start();
  void stop();
};
class BLEServer;
class BLEServerCallbacks {
public:
  virtual ~BLEServerCallbacks() {}
  virtual void onConnect(BLEServer *) {}
  virtual void onDisconnect(BLEServer *) {}
};
class BLEAdvertisementData { public: void setName(const String &) {} void setCompleteServices(BLEUUID) {} void setFlags(uint8_t) {} void setManufacturerData(const String &) {} };
class BLEAdvertising {
public:
  void addServiceUUID(BLEUUID) {}
  void setScanResponse(bool) {}
  void setMinPreferred(uint16_t) {}
  void setMaxPreferred(uint16_t) {}
  void setAppearance(uint16_t) {}
  void setAdvertisementData(BLEAdvertisementData &) {}
  void setScanResponseData(BLEAdvertisementData &) {}
  void start(uint32_t = 0);
  void stop();
};
class BLEServer {
  std::vector<BLEService *> list; BLEServerCallbacks *calls = nullptr;
  friend struct BB_Radio;

public:
  void setCallbacks(BLEServerCallbacks *c) { calls = c; }
  BLEService *createService(BLEUUID id, uint32_t = 15, uint8_t = 0) { auto *s = new BLEService(id); list.push_back(s); return s; }
  BLEService *getServiceByUUID(BLEUUID id) { for (auto *s : list) if (s->getUUID() == id) return s; return nullptr; }
  BLEAdvertising *getAdvertising();
  void startAdvertising();
  uint32_t getConnectedCount();
  uint16_t getConnId() { return 0; }
  void disconnect(uint16_t);
};
class BLEDevice {
public:
  static void init(const String &name);
  static void deinit(bool = false) {}
  static BLEServer *createServer();
  static BLEAdvertising *getAdvertising();
  static void startAdvertising() { getAdvertising()->start(); }
  static void stopAdvertising() { getAdvertising()->stop(); }
  static bool setMTU(uint16_t) { return true; }
  static bool setPower(int) { return true; }
};
