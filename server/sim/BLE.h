#pragma once
#include "Arduino.h"
#ifndef BB_ESP32
#error Bluetooth here needs an ESP32 board.
#endif
#include <deque>
#include <functional>
#include <map>
#include <string>
#include <vector>
#include "ble_bridge.h"
/** The BLE library that came with version 4 of the ESP32 boards, as far as being a peripheral goes: a phone connects, reads, writes and listens.
 *  Scanning, connecting to other devices and pairing aren't here. In a namespace of its own, since BLEDevice.h uses the same names. */
namespace bb_ble4 {
class BTStatus {
public:
  enum Code : int8_t { OK = 0, Fail = -1, NotInitialized = -2, InvalidParam = -3, InvalidState = -4, NoMemory = -5, Timeout = -6, NotConnected = -7, AlreadyConnected = -8, NotFound = -9, AuthFailed = -10, PermissionDenied = -11, Busy = -12, NotSupported = -13 };
  BTStatus(Code c = OK) : c(c) {}
  explicit operator bool() const { return c == OK; }
  bool operator!() const { return c != OK; }
  explicit operator int() const { return c; }
  bool operator==(const BTStatus &o) const { return c == o.c; }
  bool operator!=(const BTStatus &o) const { return c != o.c; }
  Code code() const { return c; }
  const char *toString() const { return c == OK ? "OK" : c == NotInitialized ? "Not initialized" : c == NotConnected ? "Not connected" : "Failed"; }

private:
  Code c;
};
class BTAddress { public: String toString() const { return "5a:00:00:00:00:01"; } bool operator==(const BTAddress &) const { return true; } };
enum class BLEProperty : uint8_t { Broadcast = 1, Read = 2, WriteNR = 4, Write = 8, Notify = 16, Indicate = 32, SignedWrite = 64, ExtendedProps = 128 };
inline constexpr BLEProperty operator|(BLEProperty a, BLEProperty b) { return (BLEProperty)((uint8_t)a | (uint8_t)b); }
inline constexpr BLEProperty &operator|=(BLEProperty &a, BLEProperty b) { return a = a | b; }
inline constexpr bool operator&(BLEProperty a, BLEProperty b) { return (uint8_t)b && ((uint8_t)a & (uint8_t)b) == (uint8_t)b; }
enum class BLEPermission : uint16_t {
  None = 0, ReadOpen = 1, ReadEncrypted = 2, ReadAuthenticated = 6, ReadAuthorized = 8, WriteOpen = 16, WriteEncrypted = 32, WriteAuthenticated = 96, WriteAuthorized = 128,
  ReadWriteOpen = 17, ReadWriteEncrypted = 34, ReadWriteAuthenticated = 102, ReadWriteAuthorized = 136
};
inline constexpr BLEPermission operator|(BLEPermission a, BLEPermission b) { return (BLEPermission)((uint16_t)a | (uint16_t)b); }
inline constexpr BLEPermission &operator|=(BLEPermission &a, BLEPermission b) { return a = a | b; }
inline constexpr bool operator&(BLEPermission a, BLEPermission b) { return (uint16_t)b && ((uint16_t)a & (uint16_t)b) == (uint16_t)b; }
class BLEUUID {
  std::string id;

public:
  BLEUUID() {}
  BLEUUID(const char *s) : id(s) { for (auto &c : id) c = (char)tolower((unsigned char)c); }
  BLEUUID(uint16_t v) { char b[8]; snprintf(b, sizeof b, "%04x", v); id = b; }
  static BLEUUID from16(uint16_t v) { return BLEUUID(v); }
  String toString() const { return id.c_str(); }
  bool operator==(const BLEUUID &o) const { return id == o.id; }
  bool operator!=(const BLEUUID &o) const { return id != o.id; }
  bool operator<(const BLEUUID &o) const { return id < o.id; }
  bool isValid() const { return !id.empty(); }
  explicit operator bool() const { return isValid(); }
  const std::string &text() const { return id; }
};
/** The one phone there is. */
class BLEConnInfo {
public:
  uint16_t getHandle() const { return 1; }
  BTAddress getAddress() const { return {}; }
  BTAddress getIdAddress() const { return {}; }
  uint16_t getMTU() const { return 247; }
  bool isEncrypted() const { return false; }
  bool isAuthenticated() const { return false; }
  bool isBonded() const { return false; }
  bool isCentral() const { return false; }
  bool isPeripheral() const { return true; }
  int8_t getRSSI() const { return -50; }
  explicit operator bool() const { return bb_ble::joined(); }
};
class BLECharacteristic;
class BLEServer;
struct Kept {
  BLEUUID id; BLEProperty can{}; BLEPermission may{};
  std::function<void(BLECharacteristic &, const BLEConnInfo &)> read, write;
  std::function<void(BLECharacteristic &)> told;
  std::function<void(BLECharacteristic &, const BLEConnInfo &, uint16_t)> hear;
};
struct All {
  std::map<void *, Kept> values; std::map<std::string, void *> services;
  std::function<void(BLEServer &, const BLEConnInfo &)> join; std::function<void(BLEServer &, const BLEConnInfo &, uint8_t)> leave; bool again = false, open = false;
};
inline All &all() { static All *a = new All; return *a; }
class BLEDescriptor { public: BLEDescriptor() {} BLEDescriptor(const BLEUUID &, uint16_t = 100) {} void setValue(const String &) {} void setValue(const uint8_t *, size_t) {} explicit operator bool() const { return true; } };
class BLECharacteristic {
  void *p = nullptr;
  Kept &k() const { return all().values[p]; }

public:
  enum NotifyStatus { SUCCESS_INDICATE, SUCCESS_NOTIFY, ERROR_INDICATE_DISABLED, ERROR_NOTIFY_DISABLED, ERROR_GATT, ERROR_NO_CLIENT, ERROR_NO_SUBSCRIBER, ERROR_INDICATE_TIMEOUT, ERROR_INDICATE_FAILURE };
  BLECharacteristic() {}
  explicit BLECharacteristic(void *p) : p(p) {}
  explicit operator bool() const { return p; }
  void onRead(decltype(Kept::read) f) { if (p) k().read = f; }
  void onWrite(decltype(Kept::write) f) { if (p) k().write = f; }
  void onNotify(decltype(Kept::told) f) { if (p) k().told = f; }
  void onSubscribe(decltype(Kept::hear) f) { if (p) k().hear = f; }
  void resetCallbacks() { if (p) { k().read = k().write = nullptr; k().told = nullptr; k().hear = nullptr; } }
  void setValue(const uint8_t *d, size_t n) { if (p) bb_ble::data(p).assign((const char *)d, n); }
  void setValue(const String &s) { setValue((const uint8_t *)s.c_str(), s.length()); }
  template <typename T> void setValue(const T &v) { setValue(reinterpret_cast<const uint8_t *>(&v), sizeof(T)); }
  void setValue(char *s) { setValue(String(s)); }
  void setValue(const char *const &s) { setValue(String(s)); }
  const uint8_t *getValue(size_t *n = nullptr) const { if (n) *n = p ? bb_ble::data(p).size() : 0; return p ? (const uint8_t *)bb_ble::data(p).data() : nullptr; }
  String getStringValue() const { String s; if (p) for (char c : bb_ble::data(p)) s += c; return s; }
  template <typename T> T getValue() const { size_t n = 0; auto *d = getValue(&n); T v{}; if (d && n >= sizeof(T)) memcpy(&v, d, sizeof(T)); return v; }
  BTStatus notify(const uint8_t *d = nullptr, size_t n = 0) {
    if (!p) return BTStatus::InvalidState;
    if (d) setValue(d, n);
    if (!bb_ble::joined()) return BTStatus::NotConnected;
    if (bb_ble::heard(p)) { bb_ble::notify(p); if (k().told) k().told(*this); }
    return BTStatus::OK;
  }
  BTStatus notify(uint16_t, const uint8_t *d = nullptr, size_t n = 0) { return notify(d, n); }
  BTStatus indicate(const uint8_t *d = nullptr, size_t n = 0) { return notify(d, n); }
  BLEProperty getProperties() const { return k().can; }
  void setPermissions(BLEPermission v) { k().may = v; }
  BLEPermission getPermissions() const { return k().may; }
  BLEDescriptor createDescriptor(const BLEUUID &, BLEPermission = BLEPermission::ReadOpen, size_t = 100) { return {}; }
  void setDescription(const String &) {}
  size_t getSubscribedCount() const { return p && bb_ble::heard(p); }
  bool isSubscribed(uint16_t) const { return getSubscribedCount(); }
  BLEUUID getUUID() const { return p ? k().id : BLEUUID(); }
  String toString() const { return getUUID().toString(); }
  bool operator==(const BLECharacteristic &o) const { return p == o.p; }
};
class BLEService {
  void *p = nullptr; BLEUUID id;

public:
  BLEService() {}
  BLEService(void *p, BLEUUID id) : p(p), id(id) {}
  explicit operator bool() const { return p; }
  /** What it can do and who may do it both have to allow a read or a write. */
  BLECharacteristic createCharacteristic(const BLEUUID &c, BLEProperty can, BLEPermission may) {
    if (!p || all().open) return {};
    const uint8_t v = (uint8_t)can; const uint16_t m = (uint16_t)may;
    void *x = bb_ble::value(p, c.text(), (v & 2 && m & 15 ? 1 : 0) | (v & 8 && m & 240 ? 2 : 0) | (v & 16 ? 4 : 0) | (v & 32 ? 16 : 0) | (v & 4 && m & 240 ? 32 : 0));
    auto &k = all().values[x]; k.id = c; k.can = can; k.may = may;
    return BLECharacteristic(x);
  }
  BLECharacteristic getCharacteristic(const BLEUUID &c) const { for (auto &[x, k] : all().values) if (k.id == c) return BLECharacteristic(x); return {}; }
  bool isStarted() const { return all().open; }
  BLEUUID getUUID() const { return id; }
};
class BLEAdvertisementData { public: void setName(const String &, bool = true) {} void setCompleteServices(const BLEUUID &) {} void addServiceUUID(const BLEUUID &) {} void setFlags(uint8_t) {} void setAppearance(uint16_t) {} void setManufacturerData(uint16_t, const uint8_t *, size_t) {} };
class BLEAdvertising {
public:
  explicit operator bool() const { return true; }
  void addServiceUUID(const BLEUUID &) {}
  void removeServiceUUID(const BLEUUID &) {}
  void clearServiceUUIDs() {}
  void setName(const String &) {}
  void setScanResponse(bool) {}
  void setInterval(uint16_t, uint16_t) {}
  void setMinPreferred(uint16_t) {}
  void setMaxPreferred(uint16_t) {}
  void setTxPower(bool) {}
  void setAppearance(uint16_t) {}
  void reset() {}
  void setAdvertisementData(const BLEAdvertisementData &) {}
  void setScanResponseData(const BLEAdvertisementData &) {}
  BTStatus start(uint32_t = 0) { if (!bb_ble::ready()) return BTStatus::NotInitialized; bb_ble::advertise(true); return BTStatus::OK; }
  BTStatus stop() { bb_ble::advertise(false); return BTStatus::OK; }
  bool isAdvertising() const { return bb_ble::advertised(); }
};
class BLEServer {
  bool ok = false;

public:
  BLEServer() {}
  explicit BLEServer(bool ok) : ok(ok) {}
  explicit operator bool() const { return ok; }
  BLEService createService(const BLEUUID &id, uint32_t = 15, uint8_t = 0) { if (!ok) return {}; auto *&p = all().services[id.text()]; if (!p) p = bb_ble::service(id.text()); return BLEService(p, id); }
  BLEService getService(const BLEUUID &id) const { auto at = all().services.find(id.text()); return at == all().services.end() ? BLEService() : BLEService(at->second, id); }
  BTStatus start() { if (!ok) return BTStatus::NotInitialized; all().open = true; bb_ble::open(); return BTStatus::OK; }
  bool isStarted() const { return all().open; }
  void onConnect(decltype(All::join) f) { all().join = f; }
  void onDisconnect(decltype(All::leave) f) { all().leave = f; }
  void onMtuChanged(std::function<void(BLEServer &, const BLEConnInfo &, uint16_t)>) {}
  void resetCallbacks() { all().join = nullptr; all().leave = nullptr; }
  void advertiseOnDisconnect(bool yes) { all().again = yes; }
  BLEAdvertising getAdvertising() const { return {}; }
  BTStatus startAdvertising() { return getAdvertising().start(); }
  BTStatus stopAdvertising() { return getAdvertising().stop(); }
  size_t getConnectedCount() const { return bb_ble::joined(); }
  std::vector<BLEConnInfo> getConnections() const { return std::vector<BLEConnInfo>(getConnectedCount()); }
  BTStatus disconnect(uint16_t, uint8_t = 0x13) { bb_ble::leave(); return BTStatus::OK; }
};
class BLEClass {
public:
  BTStatus begin(const String &name = "") {
    auto &h = bb_ble::on();
    h.join = [] { BLEServer s(true); if (all().join) all().join(s, BLEConnInfo()); };
    h.leave = [] { BLEServer s(true); if (all().leave) all().leave(s, BLEConnInfo(), 0x13); if (all().again) bb_ble::advertise(true); };
    h.read = [](void *p) { BLECharacteristic c(p); auto f = all().values[p].read; if (f) f(c, BLEConnInfo()); };
    h.write = [](void *p) { BLECharacteristic c(p); auto f = all().values[p].write; if (f) f(c, BLEConnInfo()); };
    h.hear = [](void *p, bool on) { BLECharacteristic c(p); auto f = all().values[p].hear; if (f) f(c, BLEConnInfo(), on); };
    bb_ble::begin(name.c_str());
    return BTStatus::OK;
  }
  void end(bool = false) { bb_ble::end(); }
  bool isInitialized() const { return bb_ble::ready(); }
  explicit operator bool() const { return bb_ble::ready(); }
  BTAddress getAddress() const { return {}; }
  String getDeviceName() const { return bb_ble::name().c_str(); }
  BLEServer createServer() { if (!bb_ble::ready()) return BLEServer(); bb_ble::server(); return BLEServer(true); }
  BLEAdvertising getAdvertising() { return {}; }
  BTStatus startAdvertising() { return getAdvertising().start(); }
  BTStatus stopAdvertising() { return getAdvertising().stop(); }
  void setPower(int8_t) {}
  BTStatus setMTU(uint16_t) { return BTStatus::OK; }
};
inline BLEClass BLE;
/** Serial over Bluetooth, on the service that phone apps for it look for. */
class BLEStream : public Stream {
  BLECharacteristic out; std::deque<uint8_t> in; std::function<void(const BLEConnInfo &)> join; std::function<void(const BLEConnInfo &, uint8_t)> leave;

public:
  BLEStream(size_t = 256) {}
  static BLEUUID nusServiceUUID() { return "6e400001-b5a3-f393-e0a9-e50e24dcca9e"; }
  static BLEUUID nusRxCharUUID() { return "6e400002-b5a3-f393-e0a9-e50e24dcca9e"; }
  static BLEUUID nusTxCharUUID() { return "6e400003-b5a3-f393-e0a9-e50e24dcca9e"; }
  BTStatus begin(const String &name = "BLE_Stream") {
    BLE.begin(name);
    auto server = BLE.createServer(); auto service = server.createService(nusServiceUUID());
    out = service.createCharacteristic(nusTxCharUUID(), BLEProperty::Notify, BLEPermission::ReadOpen);
    service.createCharacteristic(nusRxCharUUID(), BLEProperty::Write | BLEProperty::WriteNR, BLEPermission::WriteOpen).onWrite([this](BLECharacteristic &c, const BLEConnInfo &) { size_t n; auto *d = c.getValue(&n); in.insert(in.end(), d, d + n); });
    server.onConnect([this](BLEServer &, const BLEConnInfo &i) { if (join) join(i); });
    server.onDisconnect([this](BLEServer &, const BLEConnInfo &i, uint8_t why) { if (leave) leave(i, why); });
    server.advertiseOnDisconnect(true);
    server.start();
    return BLE.startAdvertising();
  }
  void end() { BLE.end(); }
  bool isConnected() const { return bb_ble::joined(); }
  explicit operator bool() const { return isConnected(); }
  size_t peerCount() const { return isConnected(); }
  void onConnect(decltype(join) f) { join = f; }
  void onDisconnect(decltype(leave) f) { leave = f; }
  int available() override { return (int)in.size(); }
  int peek() override { return in.empty() ? -1 : in.front(); }
  int read() override { if (in.empty()) return -1; int c = in.front(); in.pop_front(); return c; }
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t *d, size_t n) override { return out.notify(d, n) ? n : 0; }
  using Print::write;
};
}
using namespace bb_ble4;
