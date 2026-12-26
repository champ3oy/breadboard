#include "runtime.h"
#include <algorithm>
#include <map>
#include <memory>
#include <mutex>
#include "Adafruit_NeoPixel.h"
#include "FastLED.h"
#include "LittleFS.h"
#include "OneWire.h"
#include "Preferences.h"
#include "SD.h"
using bb::note;

// ---------------------------------------------------------------- 1-Wire

uint8_t OneWire::reset() { delayMicroseconds(960); return bb::wireReset(pin); }
void OneWire::write(uint8_t v, uint8_t) { delayMicroseconds(520); bb::wireWrite(pin, v); }
uint8_t OneWire::read() { delayMicroseconds(520); return bb::wireRead(pin); }
bool OneWire::search(uint8_t *rom, bool) { auto all = bb::wireAddresses(pin); if (next >= all.size()) { next = 0; return false; } std::copy(all[next].begin(), all[next].end(), rom); next++; return true; }
uint8_t OneWire::crc8(const uint8_t *d, uint8_t n) { uint8_t c = 0; while (n--) { uint8_t b = *d++; for (int i = 0; i < 8; i++) { bool x = (c ^ b) & 1; c >>= 1; if (x) c ^= 0x8C; b >>= 1; } } return c; }

// ---------------------------------------------------------------- Lights

static void hsv(int h, double s, double v, uint8_t *c) { // `h` runs to 1536.
  int part = h / 256 % 6, f = h % 256; double up = f / 255.0, k[3];
  const double table[6][3] = {{1, up, 0}, {1 - up, 1, 0}, {0, 1, up}, {0, 1 - up, 1}, {up, 0, 1}, {1, 0, 1 - up}};
  for (int i = 0; i < 3; i++) { k[i] = (1 - s + s * table[part][i]) * v; c[i] = (uint8_t)lround(k[i] * 255); }
}
uint32_t Adafruit_NeoPixel::ColorHSV(uint16_t hue, uint8_t sat, uint8_t val) { uint8_t c[3]; hsv((int)(hue * 1536L / 65536), sat / 255.0, val / 255.0, c); return Color(c[0], c[1], c[2]); }
void Adafruit_NeoPixel::show() { if (!ready) { note("The lights need begin() in setup(), or nothing shows."); return; } bb::pixels(pin, px, count); delayMicroseconds(count * 30u + 300); }
CRGB::CRGB(const CHSV &c) { uint8_t v[3]; hsv(c.h * 6, c.s / 255.0, c.v / 255.0 * c.v / 255.0 * 0.5 + c.v / 510.0, v); r = v[0]; g = v[1]; b = v[2]; }
CLEDController &CFastLED::add(int pin, CRGB *l, int n) { CLEDController &c = list[min(used, 7)]; if (used < 8) used++; c.leds = l; c.count = n; c.pin = pin; pinMode((uint8_t)pin, OUTPUT); return c; }
void CFastLED::show(uint8_t scale) {
  if (fps) while (millis() - last < 1000UL / fps) ::delay(1);
  last = millis();
  for (int i = 0; i < used; i++) { std::vector<uint8_t> d; for (int k = 0; k < list[i].count; k++) for (int j = 0; j < 3; j++) d.push_back(scale8(list[i].leds[k].raw[j], scale)); bb::pixels(list[i].pin, d.data(), (size_t)list[i].count); delayMicroseconds((unsigned)list[i].count * 30u + 50); }
}
CFastLED FastLED;

// ---------------------------------------------------------------- Files

struct BB_Files { std::map<std::string, std::shared_ptr<std::string>> file; std::map<std::string, bool> folder{{"/", true}}; };
struct BB_Open { int users = 1; BB_Files *in = nullptr; std::string path; std::shared_ptr<std::string> data; size_t at = 0; bool writes = false, reads = true, end = false; std::vector<std::string> inside; size_t next = 0; };
static std::string whole(const char *p) { std::string s = p ? p : ""; if (s.empty() || s[0] != '/') s = "/" + s; while (s.size() > 1 && s.back() == '/') s.pop_back(); return s; }
static std::string above(const std::string &p) { size_t i = p.rfind('/'); return i ? p.substr(0, i) : "/"; }
File::File(const File &o) : Stream(), open(o.open) { if (open) open->users++; }
File &File::operator=(const File &o) { if (o.open) o.open->users++; close(); open = o.open; return *this; }
File::~File() { close(); }
void File::close() { if (open && !--open->users) delete open; open = nullptr; }
size_t File::write(const uint8_t *d, size_t n) { if (!open || !open->data || !open->writes) return 0; if (open->data->size() + n > (8u << 20)) { note("The files here can hold 8 MB in all."); return 0; } if (open->end) open->at = open->data->size(); if (open->at > open->data->size()) open->at = open->data->size(); open->data->replace(open->at, std::min(n, open->data->size() - open->at), (const char *)d, n); open->at += n; return n; }
int File::available() { return open && open->data && open->reads && open->at < open->data->size() ? (int)(open->data->size() - open->at) : 0; }
int File::read() { return available() ? (uint8_t)(*open->data)[open->at++] : -1; }
int File::peek() { return available() ? (uint8_t)(*open->data)[open->at] : -1; }
size_t File::read(uint8_t *d, size_t n) { n = std::min(n, (size_t)available()); if (n) { memcpy(d, open->data->data() + open->at, n); open->at += n; } return n; }
bool File::seek(uint32_t to, SeekMode m) { if (!open || !open->data) return false; size_t p = to + (m == SeekCur ? open->at : m == SeekEnd ? open->data->size() : 0); if (p > open->data->size()) return false; open->at = p; return true; }
size_t File::position() const { return open ? open->at : 0; }
size_t File::size() const { return open && open->data ? open->data->size() : 0; }
const char *File::path() const { return open ? open->path.c_str() : ""; }
const char *File::name() const { if (!open) return ""; size_t i = open->path.rfind('/'); return open->path.c_str() + i + (open->path.size() > 1); }
bool File::isDirectory() const { return open && !open->data; }
void File::rewindDirectory() { if (open) open->next = 0; }
File File::openNextFile(const char *) {
  if (!open || open->data || open->next >= open->inside.size()) return File();
  std::string p = open->inside[open->next++]; auto f = open->in->file.find(p); auto *o = new BB_Open; o->in = open->in; o->path = p;
  if (f != open->in->file.end()) o->data = f->second; else for (auto &[k, _] : open->in->file) if (above(k) == p) o->inside.push_back(k);
  return File(o);
}
BB_FileSystem::BB_FileSystem() : files(new BB_Files) {}
File BB_FileSystem::open(const char *p, const char *mode, bool create) {
  if (!ready) { note("The files need begin() first, and it has to succeed."); return File(); }
  std::string path = whole(p), m = mode; auto f = files->file.find(path); bool writes = m[0] != 'r' || m.find('+') != std::string::npos;
  if (files->folder.count(path)) { auto *o = new BB_Open; o->in = files; o->path = path; for (auto &[k, _] : files->folder) if (k != "/" && above(k) == path) o->inside.push_back(k); for (auto &[k, _] : files->file) if (above(k) == path) o->inside.push_back(k); return File(o); }
  if (f == files->file.end()) {
    if (m[0] == 'r') return File();
    if (!files->folder.count(above(path))) { if (!create) { note("The folder " + above(path) + " isn’t there, so " + path + " can’t be made."); return File(); } files->folder[above(path)] = true; }
    f = files->file.emplace(path, std::make_shared<std::string>()).first;
  }
  if (m[0] == 'w') f->second->clear();
  auto *o = new BB_Open; o->in = files; o->path = path; o->data = f->second; o->writes = writes; o->reads = m[0] == 'r' || m.find('+') != std::string::npos; o->end = m[0] == 'a'; if (o->end) o->at = f->second->size();
  return File(o);
}
bool BB_FileSystem::exists(const char *p) { return ready && (files->file.count(whole(p)) || files->folder.count(whole(p))); }
bool BB_FileSystem::remove(const char *p) { return ready && files->file.erase(whole(p)); }
bool BB_FileSystem::rename(const char *a, const char *b) { auto f = files->file.find(whole(a)); if (!ready || f == files->file.end()) return false; auto d = f->second; files->file.erase(f); files->file[whole(b)] = d; return true; }
bool BB_FileSystem::mkdir(const char *p) { if (!ready) return false; for (std::string s = whole(p); s != "/"; s = above(s)) files->folder[s] = true; return true; }
bool BB_FileSystem::rmdir(const char *p) { return ready && whole(p) != "/" && files->folder.erase(whole(p)); }
uint64_t BB_FileSystem::usedBytes() { uint64_t n = 0; for (auto &[_, d] : files->file) n += d->size(); return n; }
bool BB_Flash::format() { files->file.clear(); return true; }
static bool card(int sck, int mosi, int miso, int cs) { if (bb::cardOn(sck, mosi, miso, cs)) return true; note("No memory card answers on SCK " + std::to_string(sck) + ", MISO " + std::to_string(miso) + ", MOSI " + std::to_string(mosi) + " and CS " + std::to_string(cs) + "."); return false; }
bool SDClass::begin(int cs) { if (cs < 0) cs = SPI.pinSS(); SPI.begin(); return ready = card(SPI.pinSCK(), SPI.pinMOSI(), SPI.pinMISO(), cs); }
#ifndef BB_UNO
bool SDClass::begin(int cs, SPIClass &s, uint32_t, const char *, uint8_t, bool) { return ready = card(s.pinSCK(), s.pinMOSI(), s.pinMISO(), cs < 0 ? s.pinSS() : cs); }
#endif
SDClass SD;
BB_Flash LittleFS;

static std::map<std::string, std::string> kept;
size_t Preferences::put(const char *k, const void *d, size_t n) { if (!open || fixed) return 0; if (strlen(k) > 15) { note(std::string("“") + k + "” is too long for a setting’s name. 15 letters is the most."); return 0; } kept[std::string(space.c_str()) + "/" + k].assign((const char *)d, n); return n; }
size_t Preferences::get(const char *k, void *d, size_t n) { auto it = kept.find(std::string(space.c_str()) + "/" + k); if (!open || it == kept.end()) return 0; if (!d) return it->second.size(); if (n < it->second.size()) return 0; memcpy(d, it->second.data(), it->second.size()); return it->second.size(); }
bool Preferences::clear() { std::string p = std::string(space.c_str()) + "/"; for (auto it = kept.lower_bound(p); it != kept.end() && !it->first.compare(0, p.size(), p);) it = kept.erase(it); return true; }
bool Preferences::remove(const char *k) { return kept.erase(std::string(space.c_str()) + "/" + k); }
