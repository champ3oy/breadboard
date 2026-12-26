#pragma once
#include <cstdint>
#include <functional>
#include <string>
/** One radio under both of the ESP32's Bluetooth libraries, whose classes share names. A `void *` is a service or a value of the older one. */
namespace bb_ble {
struct Hooks { std::function<void()> join, leave; std::function<void(void *)> read, write; std::function<void(void *, bool)> hear; };
Hooks &on();
bool begin(const std::string &name); void end(); bool ready(); std::string name();
void server(); void *service(const std::string &id); void *value(void *service, const std::string &id, uint32_t can);
void open(); void advertise(bool yes); bool advertised(); bool joined(); void leave();
std::string &data(void *value); bool heard(void *value); void notify(void *value);
}
