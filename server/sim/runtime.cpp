#include "runtime.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <condition_variable>
#include <csignal>
#include <cstdarg>
#include <deque>
#include <functional>
#include <map>
#include <mutex>
#include <set>
#include <thread>
#include <time.h>
#include <unistd.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
extern "C" void bb_say(char *text);
static uint32_t arc4random() { uint32_t v; getentropy(&v, sizeof v); return v; }
#endif
#include "Arduino.h"
#include "DHT.h"
#include "EEPROM.h"
#include "SPI.h"
#include "Servo.h"
#include "SoftwareSerial.h"
#include "Wire.h"

#if defined(BB_ESP32)
static const double SUPPLY = 3.3; static const int FULL_SCALE = 4095, PWM_HZ = 1000;
#elif defined(BB_PICO)
static const double SUPPLY = 3.3; static const int FULL_SCALE = 1023, PWM_HZ = 1000;
#else
static const double SUPPLY = 5; static const int FULL_SCALE = 1023, PWM_HZ = 490;
#endif
static bool isAdc(int p) { return BB_ADC(p); }
static const int PINS = 64;

namespace bb {
static std::mutex outLock;
static timespec began;
static thread_local bool sketchThread = false;
static double frozen = -1; // Inside an interrupt, time stands at the moment that set it off.

static double clockNow() { timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (double)(t.tv_sec - began.tv_sec) * 1e6 + (double)(t.tv_nsec - began.tv_nsec) / 1e3; }
double now() { return sketchThread && frozen >= 0 ? frozen : clockNow(); }

void send(const std::string &json) {
  std::lock_guard<std::mutex> hold(outLock);
#ifdef __EMSCRIPTEN__
  // In a browser, the thread that started all this passes it on. In order, without waiting for it.
  bb_say(strdup(json.c_str()));
  return;
#endif
  std::string line = json + "\n";
  for (size_t at = 0; at < line.size();) { ssize_t n = ::write(1, line.data() + at, line.size() - at); if (n <= 0) _exit(0); at += (size_t)n; }
}
std::string quote(const std::string &s) {
  std::string r = "\"";
  for (unsigned char c : s) { if (c == '"' || c == '\\') { r += '\\'; r += (char)c; } else if (c < 32) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); r += b; } else r += (char)c; }
  return r + "\"";
}
void note(const std::string &text) {
  static std::mutex m; static std::set<std::string> said;
  { std::lock_guard<std::mutex> hold(m); if (!said.insert(text).second) return; }
  send("{\"note\":" + quote(text) + "}");
}
std::string base64(const uint8_t *d, size_t n) {
  static const char *a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string r;
  for (size_t i = 0; i < n; i += 3) {
    unsigned v = (unsigned)d[i] << 16 | (i + 1 < n ? d[i + 1] << 8 : 0) | (i + 2 < n ? d[i + 2] : 0);
    r += a[v >> 18]; r += a[v >> 12 & 63]; r += i + 1 < n ? a[v >> 6 & 63] : '='; r += i + 2 < n ? a[v & 63] : '=';
  }
  return r;
}

// ---------------------------------------------------------------- Pins

struct PinState {
  uint8_t mode = INPUT;
  bool set = false, level = false, pwm = false;
  double duty = 0, hz = 0, stopAt = -1; // PWM and tone.
  // Time spent high since the last report, so that quick switching dims a light as it would to the eye.
  double high = 0, since = 0;
  double volts = 0, ohms = -1; // What the circuit does to the pin. Below zero: nothing is holding it.
  void (*fn)() = nullptr; int edge = 0; bool last = false;
  std::string told;
  bool drives() const { return pwm || mode == OUTPUT || (mode == OUTPUT_OPEN_DRAIN && !level); }
  double share() const { return pwm ? duty : level ? 1 : 0; }
  void settle(double t) { high += (t - since) * share(); since = t; }
};
static PinState pins[PINS];
static std::mutex pinLock;

/** The voltage on a pin, with its own pull-up or pull-down counted. */
static double voltsOn(PinState &p, bool &floating) {
  double g = p.ohms < 0 ? 0 : 1 / std::max(p.ohms, 0.01), i = g * p.volts;
  const double pull = 1 / 45000.0;
  if (p.mode == INPUT_PULLUP) { g += pull; i += pull * SUPPLY; }
  if (p.mode == INPUT_PULLDOWN) g += pull;
  floating = g < 1e-7;
  return floating ? 0 : i / g;
}
static bool levelOf(int n, double at) {
  bool echo;
  if (deviceLevel(n, at, echo)) return echo;
  std::lock_guard<std::mutex> hold(pinLock);
  PinState &p = pins[n];
  if (p.mode == OUTPUT || p.pwm) return p.pwm ? fmod(at * p.hz / 1e6, 1) < p.duty : p.level;
  bool floating;
  double v = voltsOn(p, floating);
  // A pin with nothing on it picks up the mains hum around it.
  if (floating) return sin(at * 2 * PI * 50 / 1e6) + (rand() % 100) / 100.0 - 0.5 > 0;
  if (v < SUPPLY * 0.3) p.last = false; else if (v > SUPPLY * 0.6) p.last = true;
  return p.last;
}

bool pinHigh(int pin, double at) { return pin >= 0 && pin < PINS && levelOf(pin, at); }
bool outputOf(int pin, bool &level) {
  if (pin < 0 || pin >= PINS) return false;
  std::lock_guard<std::mutex> hold(pinLock);
  PinState &p = pins[pin];
  if (!p.drives()) return false;
  level = p.pwm ? p.duty > 0.5 : p.level;
  return true;
}

// ---------------------------------------------------------------- Waiting and interrupts

struct Edge { double at; int pin; bool level; };
static std::deque<Edge> edges; // Changes that came in from the circuit.
static std::mutex edgeLock;
static std::atomic<int> watching{0};
static bool inside = false;

static void interrupt(int pin, bool level, double at) {
  void (*fn)() = nullptr;
  { std::lock_guard<std::mutex> hold(pinLock); PinState &p = pins[pin]; if (p.fn && (p.edge == CHANGE || (p.edge == RISING) == level)) fn = p.fn; }
  if (!fn) return;
  inside = true; frozen = at;
  fn();
  frozen = -1; inside = false;
}
static std::deque<std::function<void()>> jobs;
static std::mutex jobLock;
static std::atomic<int> waitingJobs{0};
void later(std::function<void()> work) { std::lock_guard<std::mutex> hold(jobLock); jobs.push_back(std::move(work)); waitingJobs++; }
void edgeAt(int pin, bool level, double at) { std::lock_guard<std::mutex> hold(edgeLock); if (pins[pin].fn) edges.push_back({at, pin, level}); }
static void deliver() {
  if (inside || !sketchThread) return; // Other tasks only wait.
  static bool working = false;
  while (waitingJobs && !working) {
    std::function<void()> work;
    { std::lock_guard<std::mutex> hold(jobLock); work = std::move(jobs.front()); jobs.pop_front(); waitingJobs--; }
    working = true; work(); working = false;
  }
  if (!watching) return;
  static double seen[PINS];
  for (int n = 0; n < PINS; n++) if (pins[n].fn) { // The distance sensor's echo runs on its own clock.
    double rise, fall, t = clockNow();
    if (!echoPulse(n, 0, rise, fall) || rise < 0) continue;
    if (rise > seen[n] && t >= rise) { seen[n] = rise; interrupt(n, true, rise); }
    if (seen[n] == rise && t >= fall) { seen[n] = fall; interrupt(n, false, fall); }
  }
  for (;;) {
    Edge e;
    { std::lock_guard<std::mutex> hold(edgeLock); auto due = std::find_if(edges.begin(), edges.end(), [t = clockNow()](const Edge &x) { return x.at <= t; }); if (due == edges.end()) return; e = *due; edges.erase(due); }
    interrupt(e.pin, e.level, e.at);
  }
}
/** `again`: it was already low, so a new report shows as a short pulse. */
void drivePin(int pin, bool low, bool again) {
  { std::lock_guard<std::mutex> h(pinLock); pins[pin].volts = low ? 0 : SUPPLY; pins[pin].ohms = 10000; }
  std::lock_guard<std::mutex> h(edgeLock);
  double t = clockNow();
  if (!pins[pin].fn) return;
  if (again) edges.push_back({t, pin, true});
  if (low || again) edges.push_back({t, pin, false});
  if (!low) edges.push_back({t, pin, true});
}
static void nap(double us) { if (us <= 0) return; timespec t{(time_t)(us / 1e6), (long)(fmod(us, 1e6) * 1000)}; nanosleep(&t, nullptr); }
static unsigned calls = 0;
void poll() {
  if (!sketchThread || inside) return;
  deliver();
  if (++calls % 256 == 0) nap(20); // A loop that only waits shouldn't keep a whole processor busy.
}
void sleepUntil(double us) {
  if (inside) return;
  for (;;) {
    deliver();
    double left = us - clockNow();
    if (left <= 0) return;
    if (left > 200) nap(std::min(left - 100, 1000.0)); // The last stretch is spun, to end on time.
  }
}

// ---------------------------------------------------------------- Talking to the app

static std::mutex serialLock;
static std::string serialOut;
static std::deque<uint8_t> serialIn;
static double serialBusy = 0, byteTime = 0;
static Uart *console = nullptr; // Serial's own pins, on boards that have it on pins.

static void report() {
  std::string text;
  { std::lock_guard<std::mutex> hold(serialLock); text.swap(serialOut); }
  if (!text.empty() && console) uartWrite(console, (const uint8_t *)text.data(), text.size());
  if (!text.empty()) send("{\"serial\":\"" + base64((const uint8_t *)text.data(), text.size()) + "\"}");
  reportScreens();
  std::string list;
  {
    std::lock_guard<std::mutex> hold(pinLock);
    static double last = 0;
    double t = clockNow(), span = std::max(1.0, t - last);
    last = t;
    for (int n = 0; n < PINS; n++) {
      PinState &p = pins[n];
      if (p.stopAt >= 0 && t >= p.stopAt) { p.settle(t); p.pwm = false; p.level = false; p.stopAt = -1; }
      p.settle(t);
      double share = std::min(1.0, p.high / span);
      p.high = 0;
      if (!p.set) continue;
      char b[64];
      if (p.pwm) snprintf(b, sizeof b, "[%d,1,%.5g,%.6g]", n, p.duty, p.hz);
      else if (p.mode == OUTPUT) snprintf(b, sizeof b, "[%d,1,%.2g]", n, share);
      else if (p.mode == OUTPUT_OPEN_DRAIN) snprintf(b, sizeof b, "[%d,%d,0]", n, p.level ? 0 : 1);
      else snprintf(b, sizeof b, "[%d,%d,0]", n, p.mode);
      if (p.told == b) continue;
      p.told = b;
      list += (list.empty() ? "" : ",") + p.told;
    }
  }
  if (!list.empty()) send("{\"pins\":[" + list + "]}");
}

std::vector<uint8_t> unhex(const std::string &t) { std::vector<uint8_t> r; for (size_t i = 0; i + 1 < t.size() && isxdigit((unsigned char)t[i]) && isxdigit((unsigned char)t[i + 1]); i += 2) r.push_back((uint8_t)strtoul(t.substr(i, 2).c_str(), nullptr, 16)); return r; }
std::string hex(const uint8_t *d, size_t n) { static const char *a = "0123456789abcdef"; std::string r; for (size_t i = 0; i < n; i++) { r += a[d[i] >> 4]; r += a[d[i] & 15]; } return r; }
std::string unbase64(const std::string &t) {
  std::string r; unsigned v = 0; int bits = 0;
  for (unsigned char c : t) {
    int d = c >= 'A' && c <= 'Z' ? c - 'A' : c >= 'a' && c <= 'z' ? c - 'a' + 26 : c >= '0' && c <= '9' ? c - '0' + 52 : c == '+' ? 62 : c == '/' ? 63 : -1;
    if (d < 0) continue;
    v = v << 6 | (unsigned)d; bits += 6;
    if (bits >= 8) { bits -= 8; r += (char)(v >> bits & 255); }
  }
  return r;
}
static std::mutex lineLock;
static std::map<std::string, std::function<void(const std::string &)>> &listenersOf() { static std::map<std::string, std::function<void(const std::string &)>> m; return m; }
#define listeners listenersOf()
void onLine(const std::string &verb, std::function<void(const std::string &)> fn) { std::lock_guard<std::mutex> hold(lineLock); listeners[verb] = std::move(fn); }

// Serial ports on pins, which can lead to another board.
static std::mutex uartLock;
static std::set<Uart *> uarts;
void uartOpen(Uart *u) { std::lock_guard<std::mutex> hold(uartLock); uarts.insert(u); }
void uartClose(Uart *u) { std::lock_guard<std::mutex> hold(uartLock); uarts.erase(u); }
void uartWrite(Uart *u, const uint8_t *d, size_t n) { if (u->tx >= 0 && u->baud > 0) send("{\"uart\":" + std::to_string(u->tx) + ",\"baud\":" + std::to_string((long)u->baud) + ",\"data\":\"" + hex(d, n) + "\"}"); }
int uartCount(Uart *u) { std::lock_guard<std::mutex> hold(uartLock); return (int)u->in.size(); }
int uartRead(Uart *u, bool keep) { std::lock_guard<std::mutex> hold(uartLock); if (u->in.empty()) return -1; int c = (uint8_t)u->in[0]; if (!keep) u->in.erase(0, 1); return c; }
static void uartHear(int pin, double baud, const std::vector<uint8_t> &d) {
  std::lock_guard<std::mutex> hold(uartLock);
  for (Uart *u : uarts) if (u->rx == pin) {
    if (fabs(u->baud - baud) > u->baud * 0.04) { note("Another board sends at " + std::to_string((long)baud) + " baud and this one listens at " + std::to_string((long)u->baud) + ". They have to be the same."); continue; }
    if (u->in.size() < 4096) u->in.append((const char *)d.data(), d.size());
    if (!u->port) { std::lock_guard<std::mutex> h(serialLock); serialIn.insert(serialIn.end(), d.begin(), d.end()); u->in.clear(); }
  }
}

static std::mutex goLock;
static std::condition_variable goSignal;
static bool going = false;

static void hear(char *line) {
  char verb[16] = ""; int used = 0;
  if (sscanf(line, "%15s %n", verb, &used) < 1) return;
  const char *rest = line + used;
  std::string v = verb;
  if (v == "pin") {
    int n; double volts, ohms;
    if (sscanf(rest, "%d %lf %lf", &n, &volts, &ohms) != 3 || n < 0 || n >= PINS) return;
    bool before = levelOf(n, clockNow()), floating;
    { std::lock_guard<std::mutex> hold(pinLock); pins[n].volts = volts; pins[n].ohms = ohms; voltsOn(pins[n], floating); if (!pins[n].fn || floating) return; }
    bool after = levelOf(n, clockNow());
    if (before != after) { std::lock_guard<std::mutex> hold(edgeLock); edges.push_back({clockNow(), n, after}); }
  } else if (v == "serial") {
    std::lock_guard<std::mutex> hold(serialLock);
    for (const char *c = rest; isxdigit((unsigned char)c[0]) && isxdigit((unsigned char)c[1]); c += 2) { unsigned b; sscanf(c, "%2x", &b); serialIn.push_back((uint8_t)b); }
  } else if (v == "go") {
    { std::lock_guard<std::mutex> hold(goLock); going = true; }
    goSignal.notify_all();
  } else if (v == "uart") {
    int pin = 0, at = 0; double baud = 0;
    if (sscanf(rest, "%d %lf %n", &pin, &baud, &at) == 2) uartHear(pin, baud, unhex(rest + at));
  } else if (!deviceCommand(v, rest)) {
    std::function<void(const std::string &)> fn;
    { std::lock_guard<std::mutex> hold(lineLock); auto it = listeners.find(v); if (it != listeners.end()) fn = it->second; }
    std::string text = rest;
    while (!text.empty() && (text.back() == '\n' || text.back() == '\r')) text.pop_back();
    if (fn) fn(text);
  }
}
#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void bb_hear(char *line) { hear(line); }
#else
static void listen() {
  char *line = nullptr; size_t size = 0;
  while (getline(&line, &size, stdin) > 0) hear(line);
  _exit(0); // The app has gone.
}
static void crashed(int sig) {
  static const char bad[] = "{\"crash\":\"The code used memory it shouldn’t, such as an array past its end. A real board would restart here.\"}\n";
  static const char other[] = "{\"crash\":\"The code stopped with an error. A real board would restart here.\"}\n";
  const char *m = sig == SIGSEGV || sig == SIGBUS ? bad : other;
  (void)!::write(1, m, strlen(m));
  _exit(1);
}
#endif
}
using namespace bb;

static bool valid(int pin) { return pin >= 0 && pin < PINS; }
static std::string named(int pin) { return "Pin " + std::to_string(pin); }

// ---------------------------------------------------------------- The Arduino calls

static void moved(int pin) { bool level = false, driven = outputOf(pin, level); trigger(pin, driven, level); }

extern "C" {
volatile uint32_t bb_port;
void pinMode(uint8_t pin, uint8_t mode) {
  if (pin >= BB_PINS) {
#ifdef LED_BUILTIN
    if (pin == LED_BUILTIN) { note("The light on the board itself isn’t shown here. Wire up an LED to see one."); return; }
#endif
    note("This board has no pin " + std::to_string(pin) + ".");
    return;
  }
#ifdef BB_ESP32
  if (BB_INPUT_ONLY(pin) && mode != INPUT) { note(named(pin) + (mode == OUTPUT ? " can only be an input." : " has no pull-up or pull-down inside. Add a resistor.")); mode = INPUT; }
  if (BB_FLASH(pin)) note(named(pin) + " runs the ESP32’s own memory. Using it stops a real board.");
#endif
  {
    std::lock_guard<std::mutex> hold(pinLock);
    PinState &p = pins[pin];
    p.settle(now());
    p.mode = mode; p.set = true; p.pwm = false; p.stopAt = -1;
    if (mode != OUTPUT && mode != OUTPUT_OPEN_DRAIN) p.level = false;
  }
  moved(pin);
}
void digitalWrite(uint8_t pin, uint8_t level) {
  if (!valid(pin)) return;
  {
    std::lock_guard<std::mutex> hold(pinLock);
    PinState &p = pins[pin];
    if (p.mode != OUTPUT && p.mode != OUTPUT_OPEN_DRAIN) {
#ifdef BB_UNO // On the Uno, writing to an input turns its pull-up on and off.
      if (p.mode != INPUT_PULLDOWN) { p.mode = level ? INPUT_PULLUP : INPUT; p.set = true; }
#endif
      return;
    }
    if (p.pwm || p.level != !!level) { p.settle(now()); p.pwm = false; p.stopAt = -1; p.level = level; }
  }
  moved(pin);
  poll();
}
int digitalRead(uint8_t pin) { if (!valid(pin)) return LOW; poll(); return levelOf(pin, now()); }
unsigned long micros(void) { poll(); return (uint32_t)now(); }
unsigned long millis(void) { poll(); return (uint32_t)(now() / 1000); }
void delay(unsigned long ms) { sleepUntil(clockNow() + (double)ms * 1000); }
void delayMicroseconds(unsigned us) { double end = clockNow() + us; if (us > 1000) sleepUntil(end); else while (clockNow() < end) {} }
void yield(void) { poll(); }
char *ultoa(unsigned long v, char *buf, int base) { char t[66]; int n = 0; do { int d = (int)(v % (unsigned)base); t[n++] = (char)(d < 10 ? '0' + d : 'a' + d - 10); } while (v /= (unsigned)base); char *o = buf; while (n) *o++ = t[--n]; *o = 0; return buf; }
char *ltoa(long v, char *buf, int base) { if (v < 0 && base == 10) { *buf = '-'; ultoa((unsigned long)-v, buf + 1, base); return buf; } return ultoa((unsigned long)v, buf, base); }
char *itoa(int v, char *buf, int base) { return base == 10 ? ltoa(v, buf, base) : ultoa((unsigned)v, buf, base); }
char *utoa(unsigned v, char *buf, int base) { return ultoa(v, buf, base); }
char *dtostrf(double v, signed char width, unsigned char digits, char *buf) { sprintf(buf, "%*.*f", width, digits, v); return buf; }
}

static int readBits = 0;
void analogReadResolution(int bits) { readBits = bits; }
void analogReference(int) {}
static double analogVolts(int pin) {
  std::lock_guard<std::mutex> hold(pinLock);
  bool floating;
  PinState &p = pins[pin];
  if (p.mode == OUTPUT) return p.share() * SUPPLY;
  double v = voltsOn(p, floating);
  if (floating) v = SUPPLY * (0.35 + 0.1 * sin(now() * 2 * PI * 50 / 1e6) + (rand() % 100) / 1000.0);
  else v += SUPPLY * ((rand() % 5) - 2) / 4096.0; // The last digits always flicker a little.
  return std::max(0.0, std::min(SUPPLY, v));
}
int analogRead(uint8_t pin) {
#ifdef BB_UNO
  if (pin < 8) pin += 14; // analogRead(0) means A0 here.
#endif
  if (!valid(pin) || !isAdc(pin)) { note(named(pin) + " can’t read analog values, so analogRead gives 0."); return 0; }
  sleepUntil(clockNow() + (SUPPLY == 5 ? 110 : 20));
  return (int)(analogVolts(pin) / SUPPLY * (readBits ? (1 << readBits) - 1 : FULL_SCALE));
}

static void setPwm(int pin, double duty, double hz) {
  if (!valid(pin)) return;
#ifdef BB_ESP32
  if (BB_INPUT_ONLY(pin)) { note(named(pin) + " can only be an input."); return; }
#endif
  std::lock_guard<std::mutex> hold(pinLock);
  PinState &p = pins[pin];
  p.settle(now());
  p.mode = OUTPUT; p.set = p.pwm = true; p.stopAt = -1; p.duty = std::max(0.0, std::min(1.0, duty)); p.hz = hz;
}
static double writeRange = 255, writeHz = PWM_HZ;
void analogWrite(uint8_t pin, int value) {
#ifdef BB_UNO
  if (pin != 3 && pin != 5 && pin != 6 && pin != 9 && pin != 10 && pin != 11) {
    note(named(pin) + " can’t dim: on the Uno, analogWrite works on 3, 5, 6, 9, 10 and 11. Elsewhere it’s only on or off.");
    pinMode(pin, OUTPUT); digitalWrite(pin, value >= 128); return;
  }
#endif
  setPwm(pin, value / writeRange, writeHz);
  moved(pin);
}
void tone(uint8_t pin, unsigned hz, unsigned long ms) {
  setPwm(pin, 0.5, hz);
  if (ms && valid(pin)) { std::lock_guard<std::mutex> hold(pinLock); pins[pin].stopAt = clockNow() + (double)ms * 1000; }
}
void noTone(uint8_t pin) { if (!valid(pin)) return; std::lock_guard<std::mutex> hold(pinLock); PinState &p = pins[pin]; p.settle(now()); p.pwm = p.level = false; p.stopAt = -1; }

unsigned long pulseIn(uint8_t pin, uint8_t level, unsigned long timeout) {
  if (!valid(pin)) return 0;
  double from = clockNow(), end = from + timeout, rise, fall;
  if (echoPulse(pin, from, rise, fall) && level) { // Known ahead, so it can be exact.
    if (rise < 0 || rise > end || fall > end) { sleepUntil(end); return 0; }
    sleepUntil(fall);
    return (unsigned long)(fall - rise);
  }
  auto wait = [&](bool want) { while (levelOf(pin, clockNow()) != want) { if (clockNow() > end) return false; poll(); } return true; };
  if (!wait(!level) || !wait(level)) return 0;
  double begin = clockNow();
  return wait(!level) ? (unsigned long)(clockNow() - begin) : 0;
}
unsigned long pulseInLong(uint8_t pin, uint8_t level, unsigned long timeout) { return pulseIn(pin, level, timeout); }
void shiftOut(uint8_t data, uint8_t clock, uint8_t order, uint8_t v) { for (int i = 0; i < 8; i++) { digitalWrite(data, order == LSBFIRST ? v >> i & 1 : v >> (7 - i) & 1); digitalWrite(clock, HIGH); digitalWrite(clock, LOW); } }
uint8_t shiftIn(uint8_t data, uint8_t clock, uint8_t order) { uint8_t v = 0; for (int i = 0; i < 8; i++) { digitalWrite(clock, HIGH); v |= (uint8_t)(digitalRead(data) << (order == LSBFIRST ? i : 7 - i)); digitalWrite(clock, LOW); } return v; }
void attachInterrupt(uint8_t pin, void (*fn)(), int mode) {
  if (!valid(pin)) return;
#ifdef BB_UNO
  if (pin != 2 && pin != 3) { note(named(pin) + " can’t interrupt: on the Uno only 2 and 3 can."); return; }
#endif
  bool level = levelOf(pin, clockNow());
  std::lock_guard<std::mutex> hold(pinLock);
  if (!pins[pin].fn) watching++;
  pins[pin].fn = fn; pins[pin].edge = mode; pins[pin].last = level;
}
void detachInterrupt(uint8_t pin) { if (!valid(pin)) return; std::lock_guard<std::mutex> hold(pinLock); if (pins[pin].fn) watching--; pins[pin].fn = nullptr; }
long random(long max) { return max > 0 ? rand() % max : 0; }
long random(long lo, long hi) { return lo >= hi ? lo : lo + random(hi - lo); }
void randomSeed(unsigned long seed) { if (seed) srand((unsigned)seed); }
long map(long x, long a, long b, long c, long d) { return b == a ? c : (x - a) * (d - c) / (b - a) + c; }

#if defined(BB_ESP32)
static uint8_t ledcBits[PINS]; static uint32_t ledcHz[PINS]; static uint8_t writeBits = 8;
bool ledcAttach(uint8_t pin, uint32_t hz, uint8_t bits) { if (!valid(pin) || !bits || bits > 20) return false; ledcBits[pin] = bits; ledcHz[pin] = hz; setPwm(pin, 0, hz); return true; }
bool ledcAttachChannel(uint8_t pin, uint32_t hz, uint8_t bits, int8_t) { return ledcAttach(pin, hz, bits); }
bool ledcWrite(uint8_t pin, uint32_t duty) { if (!valid(pin) || !ledcBits[pin]) { note("ledcWrite needs ledcAttach first, for pin " + std::to_string(pin) + "."); return false; } setPwm(pin, duty / (double)((1u << ledcBits[pin]) - 1), ledcHz[pin]); return true; }
bool ledcDetach(uint8_t pin) { if (!valid(pin)) return false; ledcBits[pin] = 0; pinMode(pin, INPUT); return true; }
uint32_t ledcWriteTone(uint8_t pin, uint32_t hz) { if (hz) setPwm(pin, 0.5, hz); else noTone(pin); return hz; }
void analogWriteResolution(uint8_t, uint8_t bits) { writeBits = bits; writeRange = (1 << bits) - 1; }
void analogWriteFrequency(uint8_t, uint32_t hz) { writeHz = hz; }
void analogSetAttenuation(int) {}
void analogSetPinAttenuation(uint8_t, int) {}
uint32_t analogReadMilliVolts(uint8_t pin) { return valid(pin) && isAdc(pin) ? (uint32_t)(analogVolts(pin) * 1000) : 0; }
void rgbLedWrite(uint8_t pin, uint8_t r, uint8_t g, uint8_t b) { const uint8_t c[] = {r, g, b}; pixels(pin, c, 1); }
int bb_panel_open(int cs, int sck, int d0, int d1, int d2, int d3) {
  int panel = d1 == d0 + 1 && d2 == d0 + 2 && d3 == d0 + 3 ? panelOpen(cs, sck, d0) : 0;
  if (!panel) note("No screen answers on the pins this code uses for one. Only screens that are part of a board can be reached over QSPI here.");
  return panel;
}
/** The bus carries about 20 bytes in a millionth of a second. */
static void sendPanel(int panel, int command, const uint8_t *data, size_t size) {
  static double until = 0;
  if (!panel) return;
  panelWrite(panel, command, data, size);
  until = std::max(until, clockNow()) + (double)(size + 4) / 20;
  if (until - clockNow() > 1000) sleepUntil(until);
}
void bb_panel(int panel, uint8_t command, const uint8_t *data, size_t size) { sendPanel(panel, command, data, size); }
void bb_panel_more(int panel, const uint8_t *data, size_t size) { sendPanel(panel, -1, data, size); }
uint32_t esp_random() { return arc4random(); }
EspClass ESP;
void EspClass::restart() { report(); send("{\"crash\":\"The code restarted the board. The run ends here.\"}"); _exit(0); }
#elif defined(BB_PICO)
void analogWriteResolution(int bits) { writeRange = (1 << bits) - 1; }
void analogWriteFreq(uint32_t hz) { writeHz = hz; }
void analogWriteRange(uint32_t range) { writeRange = range; }
#endif

int Servo::attach(int p, int min, int max) { pin = p; lo = min; hi = max; writeMicroseconds(us); return 1; }
void Servo::detach() { if (pin >= 0) { noTone((uint8_t)pin); pin = -1; } }
void Servo::writeMicroseconds(int v) { us = constrain(v, lo, hi); if (pin >= 0) setPwm(pin, us / 20000.0, 50); }

float DHT::readTemperature(bool fahrenheit, bool) { float c, h; if (!climateOn(pin, c, h)) return NAN; return fahrenheit ? convertCtoF(c) : c; }
float DHT::readHumidity(bool) { float c, h; return climateOn(pin, c, h) ? h : NAN; }
float DHT::computeHeatIndex(float t, float h, bool fahrenheit) {
  if (!fahrenheit) t = convertCtoF(t);
  float x = 0.5f * (t + 61 + (t - 68) * 1.2f + h * 0.094f);
  if (x > 79) x = -42.379f + 2.04901523f * t + 10.14333127f * h - 0.22475541f * t * h - 0.00683783f * t * t - 0.05481717f * h * h + 0.00122874f * t * t * h + 0.00085282f * t * h * h - 0.00000199f * t * t * h * h;
  return fahrenheit ? x : convertFtoC(x);
}

// ---------------------------------------------------------------- I2C and serial

#if defined(BB_PICO)
TwoWire Wire(BB_SDA, BB_SCL), Wire1(26, 27);
#elif defined(BB_ESP32)
TwoWire Wire(BB_SDA, BB_SCL), Wire1(-1, -1);
#else
TwoWire Wire(BB_SDA, BB_SCL);
#endif
bool TwoWire::begin(int data, int clk, uint32_t hz) { if (data >= 0) sda = data; if (clk >= 0) scl = clk; if (hz) clock = hz;
  if (sda < 0 || scl < 0) { note("This board has no usual I2C pins. Say which ones you wired, with Wire.begin(SDA, SCL)."); return false; }
  for (int p : {sda, scl}) pinMode((uint8_t)p, INPUT_PULLUP); // The bus rests high.
  return started = true;
}
void TwoWire::spend(size_t bytes) { static double until = 0; until = std::max(until, clockNow()) + (double)(bytes + 1) * 9e6 / clock; if (until - clockNow() > 300) sleepUntil(until); }
// Other boards that answer on the same wires. What's sent to them goes by way of the app.
static std::mutex peerLock;
static std::set<std::tuple<int, int, int>> peers;
static std::map<long, std::pair<bool, std::vector<uint8_t>>> answers;
static std::atomic<long> questions{0};
static bool isPeer(int sda, int scl, int address) { std::lock_guard<std::mutex> hold(peerLock); return peers.count({sda, scl, address}); }
static bool askPeer(int sda, int scl, int address, const uint8_t *data, size_t size, size_t want, std::vector<uint8_t> &out) {
  long id = ++questions;
  send("{\"wire\":" + std::to_string(id) + ",\"sda\":" + std::to_string(sda) + ",\"scl\":" + std::to_string(scl) + ",\"to\":" + std::to_string(address) + ",\"want\":" + std::to_string(want) + ",\"data\":\"" + hex(data, size) + "\"}");
  for (double end = clockNow() + 1e6; clockNow() < end;) {
    { std::lock_guard<std::mutex> hold(peerLock); auto it = answers.find(id); if (it != answers.end()) { bool ok = it->second.first; out = std::move(it->second.second); answers.erase(it); return ok; } }
    sleepUntil(clockNow() + 200);
  }
  note("The other board didn’t answer within a second. It can only do that while its code isn’t busy.");
  return false;
}
static const bool wiresReady = [] {
  onLine("peer", [](const std::string &rest) { int a, b, c; if (sscanf(rest.c_str(), "%d %d %d", &a, &b, &c) == 3) { std::lock_guard<std::mutex> hold(peerLock); peers.insert({a, b, c}); } });
  onLine("wired", [](const std::string &rest) { long id; int ok, at = 0; if (sscanf(rest.c_str(), "%ld %d %n", &id, &ok, &at) >= 2) { std::lock_guard<std::mutex> hold(peerLock); if (answers.size() > 64) answers.clear(); answers[id] = {ok != 0, unhex(rest.substr((size_t)at))}; } });
  onLine("wire", [](const std::string &rest) {
    long id; int want, at = 0;
    if (sscanf(rest.c_str(), "%ld %d %n", &id, &want, &at) < 2) return;
    later([id, want, data = unhex(rest.substr((size_t)at))] { std::vector<uint8_t> out((size_t)want, 0xff); Wire.visited(data.data(), data.size(), out.data(), out.size()); send("{\"wired\":" + std::to_string(id) + ",\"data\":\"" + hex(out.data(), out.size()) + "\"}"); });
  });
  return true;
}();
void TwoWire::serve(int own) { send("{\"answers\":" + std::to_string(own & 127) + ",\"sda\":" + std::to_string(sda) + ",\"scl\":" + std::to_string(scl) + "}"); }
size_t TwoWire::visited(const uint8_t *data, size_t size, uint8_t *reply, size_t want) {
  if (size || !want) { inSize = std::min(size, sizeof in); inAt = 0; memcpy(in, data, inSize); if (heard) heard((int)inSize); }
  if (!want) return 0;
  outSize = 0;
  if (asked) asked();
  size_t n = std::min(outSize, want);
  memcpy(reply, out, n);
  outSize = 0;
  return n;
}
uint8_t TwoWire::endTransmission(bool) {
  if (!started) { note("Wire.begin() has to come before anything on I2C."); return 4; }
  spend(outSize);
  bool ok = i2cWrite(sda, scl, address, out, outSize);
  std::vector<uint8_t> none;
  if (!ok && isPeer(sda, scl, address)) { std::vector<uint8_t> sent(out, out + outSize); ok = askPeer(sda, scl, address, sent.data(), sent.size(), 0, none); }
  outSize = 0;
  return ok ? 0 : 2;
}
size_t TwoWire::requestFrom(int a, int count, int) {
  inAt = inSize = 0;
  if (!started || count <= 0) return 0;
  size_t n = std::min((size_t)count, sizeof in);
  spend(n);
  if (i2cRead(sda, scl, (uint8_t)a, in, n)) inSize = n;
  else if (isPeer(sda, scl, a)) { std::vector<uint8_t> got; if (askPeer(sda, scl, a, nullptr, 0, n, got)) { inSize = std::min(got.size(), sizeof in); memcpy(in, got.data(), inSize); } }
  return inSize;
}
#if defined(BB_PICO)
SPIClass SPI(0), SPI1(1);
#else
SPIClass SPI;
#endif
void SPIClass::usual() {
#if defined(BB_ESP32)
  if (bus == 2 && !strcmp(BB_CHIP, "ESP32-D0WD-V3")) { sck = 14; miso = 12; mosi = 13; ss = 15; return; } // HSPI
#elif defined(BB_PICO)
  if (bus == 1) { sck = 10; miso = 12; mosi = 11; ss = 13; return; }
#endif
#ifndef BB_NO_SPI
  sck = SCK; miso = MISO; mosi = MOSI; ss = SS;
#endif
}
void SPIClass::begin(int c, int in, int out, int s) {
  if (sck < 0) usual();
  if (c >= 0) sck = c; if (in >= 0) miso = in; if (out >= 0) mosi = out; if (s >= 0) ss = s;
  if (sck < 0) note("This board has no usual SPI pins. Say which ones you wired, with SPI.begin(SCK, MISO, MOSI, CS).");
  started = true;
}
/** The bytes take as long as they would on the wire. */
void SPIClass::move(const uint8_t *out, uint8_t *in, size_t n) {
  if (!started) { note("SPI.begin() has to come before anything on SPI."); if (in) memset(in, 0xff, n); return; }
  static double until = 0;
  spi(sck, mosi, miso, out, in, n);
  until = std::max(until, clockNow()) + (double)n * 8e6 / std::max(1000u, std::min(hz, 40000000u));
  if (until - clockNow() > 500) sleepUntil(until);
}
EEPROMClass EEPROM;

HardwareSerial Serial(0);
#ifndef BB_UNO
HardwareSerial Serial1(1), Serial2(2);
#endif
/** The usual pins of each port. Boards that do serial over USB have none for Serial itself. */
static Uart ports[] = {
#if defined(BB_UNO)
  {0, 0, 1}, {1}, {2}
#elif defined(BB_PICO)
  {0}, {1, 1, 0}, {2, 9, 8}
#else
  {0, strcmp(BB_CHIP, "ESP32-D0WD-V3") ? -1 : 3, strcmp(BB_CHIP, "ESP32-D0WD-V3") ? -1 : 1}, {1}, {2, strcmp(BB_CHIP, "ESP32-D0WD-V3") ? -1 : 16, strcmp(BB_CHIP, "ESP32-D0WD-V3") ? -1 : 17}
#endif
};
void HardwareSerial::begin(unsigned long baud, uint32_t, int rx, int tx) {
  Uart &u = ports[port];
  if (rx >= 0) u.rx = rx;
  if (tx >= 0) u.tx = tx;
  u.baud = (double)baud;
  if (!port && baud) byteTime = 1e7 / (double)baud;
  if (port && u.rx < 0 && u.tx < 0) note("Serial" + std::to_string(port) + " has no usual pins on this board. Say which ones you wired: Serial" + std::to_string(port) + ".begin(9600, SERIAL_8N1, RX, TX).");
  if (!port && u.tx >= 0) console = &u;
  uartOpen(&u);
}
void HardwareSerial::setPins(int rx, int tx, int, int) { if (rx >= 0) ports[port].rx = rx; if (tx >= 0) ports[port].tx = tx; }
void HardwareSerial::end() { uartClose(&ports[port]); if (!port) byteTime = 0; }
size_t HardwareSerial::write(const uint8_t *buf, size_t n) {
  if (port) { uartWrite(&ports[port], buf, n); return n; }
  if (!byteTime) { note("Nothing shows here until the code calls Serial.begin()."); return n; }
  { std::lock_guard<std::mutex> hold(serialLock); serialOut.append((const char *)buf, n); }
  // It leaves no faster than the baud rate, after a small buffer.
  serialBusy = std::max(serialBusy, clockNow()) + (double)n * byteTime;
  if (serialBusy - clockNow() > 128 * byteTime) sleepUntil(serialBusy - 128 * byteTime);
  return n;
}
int HardwareSerial::available() { poll(); if (port) return uartCount(&ports[port]); std::lock_guard<std::mutex> hold(serialLock); return (int)serialIn.size(); }
int HardwareSerial::peek() { if (port) return uartRead(&ports[port], true); std::lock_guard<std::mutex> hold(serialLock); return serialIn.empty() ? -1 : serialIn.front(); }
int HardwareSerial::read() { poll(); if (port) return uartRead(&ports[port], false); std::lock_guard<std::mutex> hold(serialLock); if (serialIn.empty()) return -1; int c = serialIn.front(); serialIn.pop_front(); return c; }

SoftwareSerial::SoftwareSerial(int rx, int tx, bool) : uart(new Uart{3, rx, tx}) {}
SoftwareSerial::~SoftwareSerial() { uartClose((Uart *)uart); delete (Uart *)uart; }
void SoftwareSerial::begin(long baud) { Uart *u = (Uart *)uart; u->baud = (double)baud; pinMode((uint8_t)u->rx, INPUT_PULLUP); pinMode((uint8_t)u->tx, OUTPUT); digitalWrite((uint8_t)u->tx, HIGH); uartOpen(u); }
void SoftwareSerial::end() { uartClose((Uart *)uart); }
int SoftwareSerial::available() { poll(); return uartCount((Uart *)uart); }
int SoftwareSerial::read() { poll(); return uartRead((Uart *)uart, false); }
int SoftwareSerial::peek() { return uartRead((Uart *)uart, true); }
size_t SoftwareSerial::write(const uint8_t *d, size_t n) { Uart *u = (Uart *)uart; uartWrite(u, d, n); sleepUntil(clockNow() + (double)n * 1e7 / std::max(300.0, u->baud)); return n; }

// ---------------------------------------------------------------- Print, Stream and String

size_t Print::number(unsigned long long v, bool negative, int base) { if (base < 2) return write((uint8_t)v); String s(v, (unsigned char)base); return (negative ? write((uint8_t)'-') : 0) + write(s.c_str(), s.length()); }
size_t Print::print(long long v, int base) { return base == 10 && v < 0 ? number(-(unsigned long long)v, true, base) : number(base == 10 ? (unsigned long long)v : v >= INT32_MIN && v < 0 ? (uint32_t)v : (unsigned long long)v, false, base); }
size_t Print::print(double v, int digits) { if (isnan(v)) return write("nan"); if (isinf(v)) return write("inf"); char b[400]; snprintf(b, sizeof b, "%.*f", std::max(0, std::min(digits, 40)), v); return write(b); }
#ifndef BB_UNO
size_t Print::printf(const char *format, ...) {
  va_list a, b; va_start(a, format); va_copy(b, a);
  int n = vsnprintf(nullptr, 0, format, a); va_end(a);
  std::string s((size_t)std::max(0, n) + 1, 0);
  vsnprintf(&s[0], s.size(), format, b); va_end(b);
  return write((const uint8_t *)s.data(), s.size() - 1);
}
#endif
int Stream::timedRead() { double end = clockNow() + (double)_timeout * 1000; do { int c = read(); if (c >= 0) return c; sleepUntil(clockNow() + 200); } while (clockNow() < end); return -1; }
int Stream::timedPeek() { double end = clockNow() + (double)_timeout * 1000; do { int c = peek(); if (c >= 0) return c; sleepUntil(clockNow() + 200); } while (clockNow() < end); return -1; }
size_t Stream::readBytes(char *buf, size_t size) { size_t n = 0; for (int c; n < size && (c = timedRead()) >= 0;) buf[n++] = (char)c; return n; }
size_t Stream::readBytesUntil(char end, char *buf, size_t size) { size_t n = 0; for (int c; n < size && (c = timedRead()) >= 0 && c != end;) buf[n++] = (char)c; return n; }
String Stream::readString() { String s; for (int c; (c = timedRead()) >= 0;) s += (char)c; return s; }
String Stream::readStringUntil(char end) { String s; for (int c; (c = timedRead()) >= 0 && c != end;) s += (char)c; return s; }
long Stream::parseInt() { int c; while ((c = timedPeek()) >= 0 && c != '-' && !isdigit(c)) read(); String s; while ((c = timedPeek()) >= 0 && (isdigit(c) || (c == '-' && !s.length()))) s += (char)read(); return s.toInt(); }
float Stream::parseFloat() { int c; while ((c = timedPeek()) >= 0 && c != '-' && c != '.' && !isdigit(c)) read(); String s; while ((c = timedPeek()) >= 0 && (isdigit(c) || c == '.' || (c == '-' && !s.length()))) s += (char)read(); return s.toFloat(); }
bool Stream::find(const char *t) { size_t at = 0, n = strlen(t); for (int c; at < n && (c = timedRead()) >= 0;) at = c == t[at] ? at + 1 : c == t[0]; return at == n; }

bool String::reserve(unsigned size) { if (size < cap) return true; unsigned next = std::max(size + 1, cap * 2); char *q = (char *)realloc(p, next); if (!q) return false; if (!p) *q = 0; p = q; cap = next; return true; }
void String::put(const char *s, unsigned len) { if (!reserve(n + len)) return; memmove(p + n, s, len); n += len; p[n] = 0; }
void String::number(unsigned long long v, bool negative, unsigned char base) { char t[68]; int i = 67; t[i] = 0; if (base < 2) base = 10; do { int d = (int)(v % base); t[--i] = (char)(d < 10 ? '0' + d : (base == 16 ? 'A' : 'a') + d - 10); } while (v /= base); if (negative) t[--i] = '-'; put(t + i, (unsigned)(67 - i)); }
String::String(long long v, unsigned char base) { if (v < 0 && base == 10) number(-(unsigned long long)v, true, base); else number(v < 0 && v >= INT32_MIN ? (uint32_t)v : (unsigned long long)v, false, base); }
String::String(double v, unsigned digits) { char b[400]; snprintf(b, sizeof b, "%.*f", (int)std::min(digits, 40u), v); put(b, (unsigned)strlen(b)); }
void String::getBytes(unsigned char *buf, unsigned size, unsigned from) const { if (!size || !buf) return; unsigned k = from < n ? std::min(size - 1, n - from) : 0; memcpy(buf, c_str() + from, k); buf[k] = 0; }
void String::replace(const String &a, const String &b) { if (!a.n) return; String r; unsigned at = 0; for (int i; (i = indexOf(a, at)) >= 0; at = (unsigned)i + a.n) { r.put(p + at, (unsigned)i - at); r.put(b.c_str(), b.n); } if (!at) return; r.put(p + at, n - at); *this = static_cast<String &&>(r); }
void String::remove(unsigned from, unsigned count) { if (from >= n) return; count = std::min(count, n - from); memmove(p + from, p + from + count, n - from - count); n -= count; p[n] = 0; }
void String::toLowerCase() { for (unsigned i = 0; i < n; i++) p[i] = (char)tolower((unsigned char)p[i]); }
void String::toUpperCase() { for (unsigned i = 0; i < n; i++) p[i] = (char)toupper((unsigned char)p[i]); }
void String::trim() { unsigned a = 0, b = n; while (a < b && isspace((unsigned char)p[a])) a++; while (b > a && isspace((unsigned char)p[b - 1])) b--; if (n) { memmove(p, p + a, b - a); n = b - a; p[n] = 0; } }

// ---------------------------------------------------------------- Start

int main() {
  clock_gettime(CLOCK_MONOTONIC, &began);
#ifndef __EMSCRIPTEN__ // There, a crash ends the thread, and the page sees it.
  signal(SIGPIPE, SIG_IGN);
  static char stack[65536]; // A stack that has run out can't be used to say so.
  stack_t other{}; other.ss_sp = stack; other.ss_size = sizeof stack;
  sigaltstack(&other, nullptr);
  for (int s : {SIGSEGV, SIGBUS, SIGFPE, SIGILL, SIGABRT, SIGTRAP}) { struct sigaction a {}; a.sa_handler = crashed; a.sa_flags = SA_ONSTACK; sigaction(s, &a, nullptr); }
  std::thread(listen).detach();
#endif
  { std::unique_lock<std::mutex> hold(goLock); goSignal.wait(hold, [] { return going; }); }
  clock_gettime(CLOCK_MONOTONIC, &began);
  srand(arc4random()); // Not time(): a sketch with a variable of that name would take its place.
  std::thread([] { for (;;) { report(); nap(16000); } }).detach();
  sketchThread = true;
  send("{\"started\":true}");
  setup();
  for (;;) {
    double t = clockNow();
    loop();
    poll();
    if (clockNow() - t < 30) nap(30); // An empty loop() needn't run flat out.
  }
}
