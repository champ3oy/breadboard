#include "Arduino.h"
#ifdef BB_ESP32
#include "runtime.h"
#include "BLEDevice.h"
#include "ble_bridge.h"
using bb::send; using bb::quote;

static bb_ble::Hooks hooks;
/** What the phone in the app can see and do. */
struct BB_Radio {
  static inline std::string name = "ESP32"; static inline BLEServer *server = nullptr; static inline bool up = false, joined = false, advertising = false;
  static void tell() {
    std::string s;
    if (server) for (auto *v : server->list) if (v->on) { std::string c; for (auto *x : v->list) c += (c.empty() ? "" : ",") + std::string("{\"id\":") + quote(x->id.text()) + ",\"can\":" + std::to_string(x->can) + "}"; s += (s.empty() ? "" : ",") + std::string("{\"id\":") + quote(v->id.text()) + ",\"values\":[" + c + "]}"; }
    send("{\"radio\":{\"name\":" + quote(name) + ",\"found\":" + (advertising ? "true" : "false") + ",\"joined\":" + (joined ? "true" : "false") + ",\"services\":[" + s + "]}}");
  }
  static BLECharacteristic *find(const std::string &id) { if (server) for (auto *s : server->list) for (auto *c : s->list) if (c->id.text() == id) return c; return nullptr; }
  static void value(BLECharacteristic *c) { send("{\"value\":" + quote(c->id.text()) + ",\"data\":\"" + bb::hex((const uint8_t *)c->value.data(), c->value.size()) + "\"}"); }
  static void leave() { if (!joined) return; joined = false; for (auto *s : server->list) for (auto *c : s->list) c->heard = false; if (server->calls) server->calls->onDisconnect(server); if (hooks.leave) hooks.leave(); tell(); }
  static void act(const std::string &rest) {
    char what[16] = "", id[48] = "", data[2048] = "";
    sscanf(rest.c_str(), "%15s %47s %2047s", what, id, data);
    std::string w = what;
    if (w == "join") { if (!server || !advertising || joined) return; joined = true; advertising = false; if (server->calls) server->calls->onConnect(server); if (hooks.join) hooks.join(); tell(); return; }
    if (w == "leave") { leave(); return; }
    auto *c = find(id);
    if (!c || !joined) return;
    if (w == "read" && c->can & BLECharacteristic::PROPERTY_READ) { if (c->calls) c->calls->onRead(c); if (hooks.read) hooks.read(c); value(c); }
    if (w == "write" && c->can & (BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR)) { auto d = bb::unhex(data); c->value.assign(d.begin(), d.end()); if (c->calls) c->calls->onWrite(c); if (hooks.write) hooks.write(c); }
    if (w == "hear" && c->can & (BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_INDICATE)) { c->heard = true; if (hooks.hear) hooks.hear(c, true); }
    if (w == "unhear") { c->heard = false; if (hooks.hear) hooks.hear(c, false); }
  }
  static bool heard(BLECharacteristic *c) { return joined && c->heard; }
  static std::string &valueOf(BLECharacteristic *c) { return c->value; }
  static std::vector<BLEService *> &services() { return server->list; }
  static BLECharacteristicCallbacks *callsOf(BLECharacteristic *c) { return c->calls; }
};
static const bool listening = [] { bb::onLine("radio", [](const std::string &rest) { bb::later([rest] { BB_Radio::act(rest); }); }); return true; }();
static BLEAdvertising advertising;
void BLEDevice::init(const String &name) { BB_Radio::name = name.c_str(); BB_Radio::up = true; delay(150); bb::note("This code uses BLEDevice.h. Version 4 of the ESP32 boards replaced it with BLE.h, so it won’t upload with that version."); }
BLEServer *BLEDevice::createServer() { if (!BB_Radio::up) bb::note("Bluetooth needs BLEDevice::init() first."); return BB_Radio::server ? BB_Radio::server : BB_Radio::server = new BLEServer; }
BLEAdvertising *BLEDevice::getAdvertising() { return &advertising; }
void BLEAdvertising::start(uint32_t) { BB_Radio::advertising = !BB_Radio::joined; BB_Radio::tell(); }
void BLEAdvertising::stop() { BB_Radio::advertising = false; BB_Radio::tell(); }
void BLEService::start() { on = true; if (BB_Radio::advertising || BB_Radio::joined) BB_Radio::tell(); }
void BLEService::stop() { on = false; BB_Radio::tell(); }
BLEAdvertising *BLEServer::getAdvertising() { return &advertising; }
void BLEServer::startAdvertising() { advertising.start(); }
uint32_t BLEServer::getConnectedCount() { return BB_Radio::joined; }
void BLEServer::disconnect(uint16_t) { BB_Radio::leave(); }
void BLECharacteristic::notify(bool) { if (BB_Radio::heard(this)) { BB_Radio::value(this); if (calls) calls->onNotify(this); } }
// What the newer BLE.h stands on.
namespace bb_ble {
Hooks &on() { return hooks; }
bool begin(const std::string &name) { BB_Radio::name = name.empty() ? "ESP32" : name; BB_Radio::up = true; delay(150); return true; }
void end() { BB_Radio::leave(); BB_Radio::up = BB_Radio::advertising = false; BB_Radio::tell(); }
bool ready() { return BB_Radio::up; }
std::string name() { return BB_Radio::name; }
void server() { if (!BB_Radio::server) BB_Radio::server = new BLEServer; }
void *service(const std::string &id) { server(); return BB_Radio::server->createService(id.c_str()); }
void *value(void *service, const std::string &id, uint32_t can) { return ((BLEService *)service)->createCharacteristic(id.c_str(), can); }
void open() { server(); for (auto *s : BB_Radio::services()) s->start(); }
void advertise(bool yes) { if (yes) advertising.start(); else advertising.stop(); }
bool advertised() { return BB_Radio::advertising; }
bool joined() { return BB_Radio::joined; }
void leave() { BB_Radio::leave(); }
std::string &data(void *value) { return BB_Radio::valueOf((BLECharacteristic *)value); }
bool heard(void *value) { return BB_Radio::heard((BLECharacteristic *)value); }
void notify(void *value) { ((BLECharacteristic *)value)->notify(); }
}
#endif
