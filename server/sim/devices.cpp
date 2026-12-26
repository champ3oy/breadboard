#include "runtime.h"
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <algorithm>
#include <cstring>
#include <ctime>
#include <deque>
#include <memory>
#include <mutex>
#include <vector>

namespace bb {
static std::mutex lock; // The app changes values while the sketch reads them.

struct Device {
  int id = 0, sda = -1, scl = -1;
  uint8_t address = 0;
  bool on = false;
  virtual ~Device() {}
  virtual void set(const std::string &, double) {}
  virtual void write(const uint8_t *, size_t) {}
  virtual void read(uint8_t *data, size_t size) { memset(data, 0xff, size); }
  /** The code changed one of the board's pins. */
  virtual void moved(int, bool, bool) {}
  /** The level it puts on a pin: 0, 1, or -1 for none. */
  virtual int drives(int, double) { return -1; }
  virtual void report() {}
};

/** Chips that are a row of registers: the first byte written picks one, and reads carry on from there. */
struct Registers : Device {
  uint8_t reg[256] = {}, at = 0;
  virtual void refresh() {}
  virtual void changed(uint8_t) {}
  void write(const uint8_t *d, size_t n) override {
    if (n) at = d[0];
    for (size_t i = 1; i < n; i++) { reg[at] = d[i]; changed(at++); }
  }
  void read(uint8_t *d, size_t n) override { refresh(); while (n--) *d++ = reg[at++]; }
  void word(uint8_t r, int v) { reg[r] = (uint8_t)v; reg[(uint8_t)(r + 1)] = (uint8_t)(v >> 8); } // Low byte first.
};

struct Bme280 : Registers {
  double celsius = 21.4, humidity = 48, pressure = 1013;
  // The calibration a chip carries, from the datasheet's example. Drivers read it and undo it.
  static constexpr double T1 = 27504, T2 = 26435, T3 = -1000, P1 = 36477, P2 = -10685, P3 = 3024, P4 = 2855, P5 = 140, P6 = -7, P7 = 15500, P8 = -14600, P9 = 6000;
  static constexpr double H1 = 75, H2 = 370, H3 = 0, H4 = 313, H5 = 50, H6 = 30;
  Bme280() { reset(); }
  void reset() {
    memset(reg, 0, sizeof reg);
    reg[0xD0] = 0x60;
    const int c[] = {(int)T1, (int)T2, (int)T3, (int)P1, (int)P2, (int)P3, (int)P4, (int)P5, (int)P6, (int)P7, (int)P8, (int)P9};
    for (int i = 0; i < 12; i++) word((uint8_t)(0x88 + i * 2), c[i]);
    reg[0xA1] = (uint8_t)H1; word(0xE1, (int)H2); reg[0xE3] = (uint8_t)H3;
    reg[0xE4] = (uint8_t)((int)H4 >> 4); reg[0xE5] = (uint8_t)(((int)H4 & 15) | (((int)H5 & 15) << 4)); reg[0xE6] = (uint8_t)((int)H5 >> 4); reg[0xE7] = (uint8_t)H6;
  }
  void set(const std::string &k, double v) override { if (k == "celsius") celsius = v; else if (k == "humidity") humidity = v; else if (k == "pressure") pressure = v; }
  void changed(uint8_t r) override { if (r == 0xE0 && reg[r] == 0xB6) reset(); }
  static double fine(double raw) { double a = (raw / 16384 - T1 / 1024) * T2, b = raw / 131072 - T1 / 8192; return a + b * b * T3; }
  static double pascals(double raw, double t) {
    double a = t / 2 - 64000, b = a * a * P6 / 32768 + a * P5 * 2;
    b = b / 4 + P4 * 65536;
    a = (P3 * a * a / 524288 + P2 * a) / 524288;
    a = (1 + a / 32768) * P1;
    double p = (1048576 - raw - b / 4096) * 6250 / a;
    return p + (P9 * p * p / 2147483648.0 + p * P8 / 32768 + P7) / 16;
  }
  static double percent(double raw, double t) {
    double h = t - 76800;
    h = (raw - (H4 * 64 + H5 / 16384 * h)) * (H2 / 65536 * (1 + H6 / 67108864 * h * (1 + H3 / 67108864 * h)));
    return h * (1 - H1 * h / 524288);
  }
  /** The reading the chip would give for a value: the driver's own sum, run backwards. */
  template <class F> static int solve(F f, double want, int top, bool rising) {
    int lo = 0, hi = top;
    while (lo < hi) { int mid = (lo + hi) / 2; if ((f(mid) < want) == rising) lo = mid + 1; else hi = mid; }
    return lo;
  }
  void refresh() override {
    int t = solve([](double r) { return fine(r) / 5120; }, celsius, 1048575, true);
    double f = fine(t);
    int p = solve([f](double r) { return pascals(r, f); }, pressure * 100, 1048575, false), h = solve([f](double r) { return percent(r, f); }, humidity, 65535, true);
    reg[0xF3] = 0;
    for (auto [r, v] : {std::pair{0xF7, p}, {0xFA, t}}) { reg[r] = (uint8_t)(v >> 12); reg[r + 1] = (uint8_t)(v >> 4); reg[r + 2] = (uint8_t)(v << 4); }
    reg[0xFD] = (uint8_t)(h >> 8); reg[0xFE] = (uint8_t)h;
  }
};

struct Mpu6050 : Registers {
  double ax = 0, ay = 0, az = 1, celsius = 25;
  Mpu6050() { reset(); }
  void reset() { memset(reg, 0, sizeof reg); reg[0x75] = 0x68; reg[0x6B] = 0x40; }
  void set(const std::string &k, double v) override { if (k == "ax") ax = v; else if (k == "ay") ay = v; else if (k == "az") az = v; }
  void changed(uint8_t r) override { if (r == 0x6B && reg[r] & 0x80) reset(); }
  void refresh() override {
    if (reg[0x6B] & 0x40) return; // Asleep, as it is until the code wakes it.
    double g = 16384 >> ((reg[0x1C] >> 3) & 3);
    auto put = [&](int r, double v) { int n = (int)lround(fmax(-32768, fmin(32767, v))); reg[r] = (uint8_t)(n >> 8); reg[r + 1] = (uint8_t)n; };
    auto shake = [] { return (rand() % 41) - 20; }; // A real one is never quite still.
    put(0x3B, ax * g + shake()); put(0x3D, ay * g + shake()); put(0x3F, az * g + shake());
    put(0x41, (celsius - 36.53) * 340);
    for (int r : {0x43, 0x45, 0x47}) put(r, shake());
    reg[0x3A] = 1;
  }
};

/** The screen: a page of memory that commands move a cursor over. */
struct Ssd1306 : Device {
  uint8_t ram[1024] = {}, cmd[8] = {}, have = 0;
  uint8_t mode = 2, colFrom = 0, colTo = 127, pageFrom = 0, pageTo = 7, col = 0, page = 0, start = 0, shift = 0, contrast = 0x7f;
  bool lit = false, inverse = false, allOn = false, flipX = true, flipY = true, dirty = true, wasOn = false;
  static int extra(uint8_t c) { // How many bytes follow a command.
    if (c == 0x21 || c == 0x22 || c == 0xA3) return 2;
    if (c == 0x26 || c == 0x27) return 6;
    if (c == 0x29 || c == 0x2A) return 5;
    return c == 0x20 || c == 0x81 || c == 0x8D || c == 0xA8 || c == 0xD3 || c == 0xD5 || c == 0xD9 || c == 0xDA || c == 0xDB ? 1 : 0;
  }
  void command(uint8_t b) {
    cmd[have++] = b;
    if (have <= extra(cmd[0])) return;
    have = 0;
    uint8_t c = cmd[0], v = cmd[1];
    dirty = true;
    if (c < 0x10) col = (col & 0xF0) | c;
    else if (c < 0x20) col = (uint8_t)(((c & 7) << 4) | (col & 15));
    else if (c == 0x20) mode = v & 3;
    else if (c == 0x21) { colFrom = col = v & 127; colTo = cmd[2] & 127; }
    else if (c == 0x22) { pageFrom = page = v & 7; pageTo = cmd[2] & 7; }
    else if (c >= 0x40 && c < 0x80) start = c & 63;
    else if (c == 0x81) contrast = v;
    else if ((c & 0xFE) == 0xA0) flipX = c & 1;
    else if ((c & 0xFE) == 0xA4) allOn = c & 1;
    else if ((c & 0xFE) == 0xA6) inverse = c & 1;
    else if ((c & 0xFE) == 0xAE) lit = c & 1;
    else if (c >= 0xB0 && c < 0xB8) page = c & 7;
    else if ((c & 0xF0) == 0xC0) flipY = c & 8;
    else if (c == 0xD3) shift = v & 63;
  }
  void data(uint8_t b) {
    ram[page * 128 + col] = b;
    dirty = true;
    if (mode == 2) { col = (col + 1) & 127; return; }
    if (mode == 0) { if (col == colTo) { col = colFrom; page = page == pageTo ? pageFrom : (page + 1) & 7; } else col = (col + 1) & 127; }
    else { if (page == pageTo) { page = pageFrom; col = col == colTo ? colFrom : (col + 1) & 127; } else page = (page + 1) & 7; }
  }
  void write(const uint8_t *d, size_t n) override {
    // A control byte says what follows: one byte, or everything to the end; commands, or pixels.
    for (size_t i = 0; i < n;) {
      uint8_t c = d[i++];
      if (c & 0x80) { if (i < n) { if (c & 0x40) data(d[i]); else command(d[i]); i++; } }
      else while (i < n) { if (c & 0x40) data(d[i++]); else command(d[i++]); }
    }
  }
  void read(uint8_t *d, size_t n) override { memset(d, lit ? 0 : 0x40, n); }
  void report() override {
    if (!dirty && wasOn == on) return;
    dirty = false; wasOn = on;
    uint8_t shown[1024] = {};
    if (on && lit) for (int y = 0; y < 64; y++) for (int x = 0; x < 128; x++) {
      int c = flipX ? x : 127 - x, r = ((flipY ? y : 63 - y) + start + shift) & 63;
      if ((allOn || (ram[(r >> 3) * 128 + c] >> (r & 7) & 1)) != inverse) shown[y * 16 + x / 8] |= (uint8_t)(0x80 >> (x & 7));
    }
    char head[64];
    snprintf(head, sizeof head, "{\"screen\":%d,\"light\":%d,\"bits\":\"", id, contrast);
    send(head + base64(shown, sizeof shown) + "\"}");
  }
};

/** The round colour screen that's part of a board (CO5300). Commands pick a window, and pixels fill it row by row. */
struct Amoled : virtual Device {
  const int W, H, WIDE, FIRST; // The glass shows part of the chip's memory.
  std::vector<uint16_t> ram;
  int x0 = 0, x1, y0 = 0, y1, x = 0, y = 0, half = -1, command = 0;
  int left = 0, top = 0, right, bottom; // What changed since the last report, on the glass.
  explicit Amoled(int size = 466, int wide = 480, int first = 6) : W(size), H(size), WIDE(wide), FIRST(first), ram((size_t)(wide * wide), 0), x1(wide - 1), y1(wide - 1), right(size), bottom(size) {}
  virtual int shine() { return lit && awake ? light : 0; }
  uint8_t light = 0, flips = 0;
  bool lit = false, awake = false, inverse = false, told = false;
  double last = -1e9;
  void all_() { left = top = 0; right = W; bottom = H; }
  void pixel(uint16_t p) {
    if (x < WIDE && y < WIDE) {
      ram[(size_t)(y * WIDE + x)] = p;
      int gx = (flips & 2 ? WIDE - 1 - x : x) - FIRST, gy = flips & 1 ? H - 1 - y : y;
      if (gx >= 0 && gx < W && gy >= 0 && gy < H) { left = std::min(left, gx); top = std::min(top, gy); right = std::max(right, gx + 1); bottom = std::max(bottom, gy + 1); }
    }
    if (++x > x1) { x = x0; if (++y > y1) y = y0; }
  }
  void data(const uint8_t *d, size_t n) { for (; n--; d++) { if (half < 0) half = *d; else { pixel((uint16_t)(half << 8 | *d)); half = -1; } } }
  void take(int c, const uint8_t *d, size_t n) {
    if (c < 0) { if (command == 0x2C || command == 0x3C) data(d, n); return; }
    command = c;
    auto pair = [&](int &a, int &b) { if (n >= 4) { a = d[0] << 8 | d[1]; b = d[2] << 8 | d[3]; } };
    if (c == 0x2A) pair(x0, x1);
    else if (c == 0x2B) pair(y0, y1);
    else if (c == 0x2C) { x = x0; y = y0; half = -1; data(d, n); }
    else if (c == 0x3C) data(d, n);
    else if (c == 0x11 || c == 0x10) { awake = c == 0x11; told = false; }
    else if (c == 0x29 || c == 0x28) { lit = c == 0x29; told = false; }
    else if (c == 0x51 && n) { light = d[0]; told = false; }
    else if (c == 0x20 || c == 0x21) { inverse = c == 0x21; all_(); }
    else if (c == 0x36 && n) { flips = d[0]; all_(); }
    else if (c == 0x01) { lit = awake = inverse = false; flips = 0; std::fill(ram.begin(), ram.end(), 0); all_(); told = false; }
  }
  void report() override {
    double t = now();
    if (t - last < 45000) return; // A picture is big, and the eye is slow.
    bool changed = right > left && bottom > top;
    if (!changed && told) return;
    last = t; told = true;
    int w = changed ? right - left : 0, h = changed ? bottom - top : 0;
    std::vector<uint8_t> out;
    out.reserve((size_t)(w * h * 2));
    for (int r = top; r < top + h; r++) for (int c = left; c < left + w; c++) {
      int rx = c + FIRST, ry = flips & 1 ? H - 1 - r : r;
      uint16_t p = ram[(size_t)(ry * WIDE + (flips & 2 ? WIDE - 1 - rx : rx))];
      if (inverse) p = (uint16_t)~p;
      out.push_back((uint8_t)p); out.push_back((uint8_t)(p >> 8));
    }
    char head[96];
    snprintf(head, sizeof head, "{\"screen\":%d,\"light\":%d,\"at\":[%d,%d,%d,%d],\"rgb\":\"", id, shine(), changed ? left : 0, changed ? top : 0, w, h);
    send(head + base64(out.data(), out.size()) + "\"}");
    left = W; top = H; right = bottom = 0;
  }
};

/** The touch layer over that screen (CST9217). It's mounted the other way up, so code has to mirror both directions. */
struct Touch : Device {
  int x = 0, y = 0, asked = 0, mode = 0x09;
  bool touched = false;
  void set(const std::string &k, double v) override {
    if (k == "x") x = (int)v;
    else if (k == "y") y = (int)v;
    else if (k == "touched") { bool was = touched; touched = v != 0; if (touched || was) drivePin(11, touched, was); }
  }
  void write(const uint8_t *d, size_t n) override { if (n >= 2) { asked = d[0] << 8 | d[1]; if (d[0] == 0xD1 && n == 2 && d[1] < 0x20) mode = d[1]; } }
  void read(uint8_t *d, size_t n) override {
    uint8_t r[16] = {};
    if (asked == 0xD000) {
      int rx = 465 - x, ry = 465 - y;
      if (touched) { r[0] = 0x06; r[1] = (uint8_t)(rx >> 4); r[2] = (uint8_t)(ry >> 4); r[3] = (uint8_t)((rx & 15) << 4 | (ry & 15)); r[5] = 1; }
      r[6] = 0xAB;
    } else if (asked == 0xD1FC) r[2] = r[3] = 0xCA;
    else if (asked == 0xD1F8) { r[0] = r[2] = 466 & 255; r[1] = r[3] = 466 >> 8; }
    else if (asked == 0xD204) { r[2] = 0x17; r[3] = 0x92; }
    else if (asked == 0xD208) r[0] = 1;
    else if (asked == 0x0002) r[1] = (uint8_t)mode;
    else if (asked == 0x0009) r[0] = 0x14;
    for (size_t i = 0; i < n; i++) d[i] = i < sizeof r ? r[i] : 0;
  }
};

/** The motion sensor on that board (QMI8658). */
struct Qmi8658 : Registers {
  double ax = 0, ay = 0, az = 1;
  Qmi8658() { reset(); }
  void reset() { memset(reg, 0, sizeof reg); reg[0x00] = 0x05; reg[0x01] = 0x7C; reg[0x4D] = 0x80; }
  void set(const std::string &k, double v) override { if (k == "ax") ax = v; else if (k == "ay") ay = v; else if (k == "az") az = v; }
  void changed(uint8_t r) override { if (r == 0x60 && reg[r]) reset(); else if (r == 0x0A) reg[0x2D] = reg[r] ? 0x80 : 0; }
  void refresh() override {
    double g = 16384 >> ((reg[0x03] >> 4) & 3);
    auto shake = [] { return (rand() % 41) - 20; };
    auto put = [&](uint8_t r, double v) { word(r, (int)lround(fmax(-32768, fmin(32767, v)))); };
    uint32_t t = (uint32_t)(now() / 1000);
    reg[0x30] = (uint8_t)t; reg[0x31] = (uint8_t)(t >> 8); reg[0x32] = (uint8_t)(t >> 16);
    put(0x33, 25 * 256);
    if (reg[0x08] & 1) { put(0x35, ax * g + shake()); put(0x37, ay * g + shake()); put(0x39, az * g + shake()); }
    if (reg[0x08] & 2) for (uint8_t r : {0x3B, 0x3D, 0x3F}) put(r, shake());
    reg[0x2E] = reg[0x08] & 3;
  }
};

/** The clock on that board (PCF85063). It starts at this computer's time. */
struct Clock : Registers {
  double ahead = 0; // Seconds, once the code has set it.
  static time_t real() { timespec t; clock_gettime(CLOCK_REALTIME, &t); return t.tv_sec; }
  static uint8_t bcd(int v) { return (uint8_t)(v / 10 << 4 | v % 10); }
  static int plain(uint8_t v) { return (v >> 4) * 10 + (v & 15); }
  void refresh() override {
    time_t t = real() + (time_t)ahead; tm d; localtime_r(&t, &d);
    const int v[] = {d.tm_sec, d.tm_min, d.tm_hour, d.tm_mday, d.tm_wday, d.tm_mon + 1, d.tm_year % 100};
    for (int i = 0; i < 7; i++) reg[4 + i] = bcd(v[i]);
  }
  void write(const uint8_t *d, size_t n) override {
    if (n > 1) refresh();
    Registers::write(d, n);
    if (n < 2 || d[0] > 0x0A || d[0] + n - 1 <= 4) return;
    tm s{}; s.tm_sec = plain(reg[4] & 0x7F); s.tm_min = plain(reg[5] & 0x7F); s.tm_hour = plain(reg[6] & 0x3F); s.tm_mday = plain(reg[7] & 0x3F); s.tm_mon = plain(reg[9] & 0x1F) - 1; s.tm_year = 100 + plain(reg[10]); s.tm_isdst = -1;
    ahead = difftime(mktime(&s), real());
  }
};

/** A chip on SPI. Bytes come from the SPI library, or bit by bit from code that moves the pins itself. */
struct Spi : virtual Device {
  int miso = -1, cs = -1;
  bool chosen = false;
  uint8_t in = 0, bits = 0, next = 0xff, shifting = 0xff;
  virtual void byte(uint8_t) {}
  virtual void picked(bool) {}
  uint8_t swap(uint8_t v) { uint8_t r = next; next = 0xff; byte(v); return r; }
  void moved(int pin, bool driven, bool level) override {
    if (pin == cs) {
      bool now = driven && !level;
      if (now != chosen) { chosen = now; bits = 0; shifting = next = 0xff; picked(now); shifting = next; }
    } else if (pin == sda && chosen && on) { // `sda` holds the clock here, and `scl` the data.
      if (driven && level && !high) { bool d = false; outputOf(scl, d); in = (uint8_t)(in << 1 | d); if (++bits == 8) { bits = 0; next = 0xff; byte(in); } }
      if (driven && !level && high) shifting = bits ? (uint8_t)(shifting << 1) : next;
    }
    if (pin == sda) high = driven && level;
  }
  int drives(int pin, double) override { return pin == miso && miso >= 0 && chosen && on ? shifting >> 7 : -1; }
  bool high = false;
};

/** Eight rows of lights (MAX7219). In a chain, what comes first ends up furthest along. */
struct Max7219 : Spi {
  int place = 0;
  std::deque<uint8_t> past;
  uint8_t row[8] = {}, decode = 0, limit = 7, bright = 0, shown[10] = {};
  bool awake = false, test = false, told = false;
  void byte(uint8_t v) override { past.push_back(v); if (past.size() > 128) past.pop_front(); }
  void picked(bool now) override {
    size_t back = (size_t)(place + 1) * 2;
    if (now || past.size() < back || !on) return;
    uint8_t reg = past[past.size() - back] & 15, v = past[past.size() - back + 1];
    if (reg >= 1 && reg <= 8) row[reg - 1] = v;
    else if (reg == 9) decode = v;
    else if (reg == 10) bright = v & 15;
    else if (reg == 11) limit = v & 7;
    else if (reg == 12) awake = v & 1;
    else if (reg == 15) test = v & 1;
  }
  void report() override {
    static const uint8_t font[] = {0x7E, 0x30, 0x6D, 0x79, 0x33, 0x5B, 0x5F, 0x70, 0x7F, 0x7B, 0x01, 0x4F, 0x37, 0x0E, 0x67, 0x00};
    uint8_t now[10] = {};
    if (on && (awake || test)) for (int i = 0; i < 8; i++) now[i] = test ? 255 : i > limit ? 0 : decode >> i & 1 ? (uint8_t)(font[row[i] & 15] | (row[i] & 0x80)) : row[i];
    now[8] = test ? 15 : bright;
    if (told && !memcmp(now, shown, sizeof now)) return;
    told = true; memcpy(shown, now, sizeof now);
    tell(id, now, 8, 90 + now[8] * 11);
  }
};

/** The 240 × 240 colour screen (ST7789). A pin says whether bytes are commands or pixels. */
struct St7789 : Spi, Amoled {
  int dc = -1, rst = -1, bl = -1, cmd = -1;
  bool deep = true; // Two bytes for each pixel.
  std::vector<uint8_t> args;
  St7789() : Amoled(240, 320, 0) { light = 255; }
  void byte(uint8_t v) override {
    bool data = false;
    if (!outputOf(dc, data)) return;
    if (!data) { cmd = v; args.clear(); if (v == 0x2C || v == 0x3C) { take(v, nullptr, 0); return; } if (v == 0x11 || v == 0x10 || v == 0x28 || v == 0x29 || v == 0x20 || v == 0x21 || v == 0x01) { take(v, nullptr, 0); if (v == 0x01) turned = 0; } return; }
    if (cmd == 0x2C || cmd == 0x3C) { take(-1, &v, 1); return; }
    args.push_back(v);
    if ((cmd == 0x2A || cmd == 0x2B) && args.size() == 4) take(cmd, args.data(), 4);
    if (cmd == 0x36 && args.size() == 1) { turned = v; told = false; }
    if (cmd == 0x3A && args.size() == 1 && (v & 7) != 5) note("This screen is drawn here in 16-bit colour only.");
  }
  uint8_t turned = 0;
  void moved(int pin, bool driven, bool level) override {
    Spi::moved(pin, driven, level);
    if (pin == rst && driven && !level) { lit = awake = inverse = false; turned = 0; told = false; }
    if (pin == bl) told = false;
  }
  int drives(int pin, double t) override { return Spi::drives(pin, t); }
  int shine() override { bool back = true; if (bl >= 0) { bool l; if (outputOf(bl, l)) back = l; } return on && lit && awake && back ? 255 : 0; }
  /** It's an IPS panel, whose picture is only right with its colours inverted. */
  void report() override {
    // Memory is filled the way the code turned it. The glass always shows it the same way up.
    double t = now();
    if (t - last < 45000 || (right <= left && told)) return;
    last = t; told = true;
    std::vector<uint8_t> out;
    out.reserve(240 * 240 * 2);
    for (int r = 0; r < 240; r++) for (int c = 0; c < 240; c++) {
      int row = turned & 0x80 ? 319 - r : r, col = turned & 0x40 ? 239 - c : c;
      uint16_t p = turned & 0x20 ? ram[(size_t)(col * WIDE + row)] : ram[(size_t)(row * WIDE + col)];
      if (!inverse) p = (uint16_t)~p;
      if (turned & 0x08) p = (uint16_t)(p << 11 | (p & 0x07E0) | p >> 11);
      out.push_back((uint8_t)p); out.push_back((uint8_t)(p >> 8));
    }
    char head[96];
    snprintf(head, sizeof head, "{\"screen\":%d,\"light\":%d,\"at\":[0,0,240,240],\"rgb\":\"", id, shine());
    send(head + base64(out.data(), out.size()) + "\"}");
    left = W; top = H; right = bottom = 0;
  }
};

/** The card reader (MFRC522), and a card for it: a MIFARE Classic 1K with the usual key. */
struct Rc522 : Spi {
  uint8_t reg[64] = {}, address = 0, card[1024] = {}, uid[5] = {0xDE, 0xAD, 0xBE, 0xEF, 0};
  std::deque<uint8_t> fifo;
  bool first = true, near = false, awake = false, open = false;
  int writing = -1, rst = -1;
  Rc522() {
    uid[4] = uid[0] ^ uid[1] ^ uid[2] ^ uid[3];
    memcpy(card, uid, 5); card[5] = 0x08; card[6] = 0x04;
    for (int s = 0; s < 16; s++) { uint8_t *t = card + s * 64 + 48; memset(t, 0xff, 16); t[6] = 0xFF; t[7] = 0x07; t[8] = 0x80; t[9] = 0x69; }
    reset();
  }
  void reset() { memset(reg, 0, sizeof reg); reg[0x37] = 0x92; reg[0x01] = 0x20; reg[0x07] = 0x21; reg[0x14] = 0x80; fifo.clear(); }
  void set(const std::string &k, double v) override { if (k == "near") { near = v != 0; if (!near) awake = open = false; } }
  void moved(int pin, bool driven, bool level) override { Spi::moved(pin, driven, level); if (pin == rst && driven && !level) reset(); }
  void picked(bool now) override { if (now) first = true; }
  uint8_t readReg(uint8_t r) {
    if (r == 0x09) { if (fifo.empty()) return 0; uint8_t v = fifo.front(); fifo.pop_front(); return v; }
    if (r == 0x0A) return (uint8_t)fifo.size();
    return reg[r];
  }
  void byte(uint8_t v) override {
    if (first) { first = false; address = v; if (v & 0x80) next = readReg(v >> 1 & 63); return; }
    if (address & 0x80) { if (v & 0x80) { address = v; next = readReg(v >> 1 & 63); } return; }
    write(address >> 1 & 63, v);
  }
  using Device::write;
  void write(uint8_t r, uint8_t v) {
    if (r == 0x09) { if (fifo.size() < 64) fifo.push_back(v); return; }
    if (r == 0x0A) { if (v & 0x80) fifo.clear(); return; }
    if (r == 0x04 || r == 0x05) { if (v & 0x80) reg[r] |= v & 0x7F; else reg[r] &= (uint8_t)~v; return; }
    if (r == 0x08) { if (!(v & 0x08)) open = false; reg[r] = v & 0x08 && open ? v : v & (uint8_t)~0x08; return; }
    reg[r] = v;
    if (r == 0x01) command(v & 15);
    if (r == 0x0D && v & 0x80 && (reg[0x01] & 15) == 0x0C) exchange();
  }
  static uint16_t crc(const std::vector<uint8_t> &d, uint16_t c = 0x6363) { for (uint8_t b : d) { b ^= (uint8_t)c; b ^= (uint8_t)(b << 4); c = (uint16_t)(c >> 8 ^ b << 8 ^ b << 3 ^ b >> 4); } return c; }
  void command(int c) {
    if (c == 0x0F) reset();
    else if (c == 0x03) { std::vector<uint8_t> d(fifo.begin(), fifo.end()); fifo.clear(); uint16_t v = crc(d); reg[0x22] = (uint8_t)v; reg[0x21] = (uint8_t)(v >> 8); reg[0x05] |= 0x04; }
    else if (c == 0x0E) { open = near && awake && fifo.size() >= 12 && std::equal(fifo.begin() + 2, fifo.begin() + 8, std::begin({(uint8_t)0xff, (uint8_t)0xff, (uint8_t)0xff, (uint8_t)0xff, (uint8_t)0xff, (uint8_t)0xff})); fifo.clear(); if (open) { reg[0x08] |= 0x08; reg[0x04] |= 0x10; } else reg[0x04] |= 0x01; }
  }
  void answer(std::vector<uint8_t> d, bool check, int last = 0) {
    if (check) { uint16_t c = crc(d); d.push_back((uint8_t)c); d.push_back((uint8_t)(c >> 8)); }
    fifo.assign(d.begin(), d.end()); reg[0x0C] = (uint8_t)last; reg[0x06] = 0; reg[0x04] |= 0x30;
  }
  void exchange() {
    std::vector<uint8_t> d(fifo.begin(), fifo.end());
    fifo.clear();
    reg[0x04] |= 0x40;
    if (!near || !on || d.empty()) { reg[0x04] |= 0x01; return; } // Nothing answers, so its timer runs out.
    if (writing >= 0 && d.size() == 18) { if (writing) memcpy(card + writing * 16, d.data(), 16); writing = -1; answer({0x0A}, false, 4); return; }
    uint8_t c = d[0];
    if ((c == 0x26 && !awake) || c == 0x52) { answer({0x04, 0x00}, false); return; }
    if (c == 0x93 && d.size() > 1 && d[1] == 0x20) { answer({uid, uid + 5}, false); return; }
    if (c == 0x93 && d.size() > 1 && d[1] == 0x70) { awake = true; answer({0x08}, true); return; }
    if (c == 0x30 && open && d.size() > 1 && d[1] < 64) { std::vector<uint8_t> b(card + d[1] * 16, card + d[1] * 16 + 16); if (d[1] % 4 == 3) std::fill(b.begin(), b.begin() + 6, 0); answer(b, true); return; }
    if (c == 0xA0 && open && d.size() > 1 && d[1] < 64) { writing = d[1]; answer({0x0A}, false, 4); return; }
    reg[0x04] |= 0x01;
  }
};
struct Card : Spi { bool out = false; void set(const std::string &k, double v) override { if (k == "out") out = v != 0; } };

/** Four digits on two wires (TM1637): the clock and data can be moved by either side, and rest high. */
struct Tm1637 : Device {
  bool clk = true, dio = true, ack = false, listening = false, lit = false, told = false;
  int bits = 0, count = 0, at = 0;
  uint8_t v = 0, mode = 0x40, bright = 0, digit[6] = {}, shown[8] = {};
  void take(uint8_t b) {
    if (!count++) { if ((b & 0xC0) == 0x40) mode = b; else if ((b & 0xC0) == 0xC0) at = b & 7; else if ((b & 0xC0) == 0x80) { bright = b & 7; lit = b & 8; } return; }
    if (at < 6) digit[at] = b;
    if (!(mode & 4)) at++;
  }
  void moved(int pin, bool driven, bool level) override {
    bool high = !driven || level;
    if (pin == sda) {
      if (high == clk) return;
      clk = high;
      if (!listening || !on) return;
      if (high) { if (bits < 8) v = (uint8_t)(v >> 1 | (dio ? 0x80 : 0)); bits++; }
      else if (bits == 8) { take(v); ack = true; }
      else if (bits == 9) { ack = false; bits = 0; }
    } else if (pin == scl) {
      if (high == dio) return;
      dio = high;
      if (clk && !ack) { listening = !high; bits = count = 0; }
    }
  }
  int drives(int pin, double) override { return pin == scl && ack ? 0 : pin == scl || pin == sda ? 1 : -1; }
  void report() override {
    uint8_t now[8] = {};
    if (on && lit) memcpy(now, digit, 4);
    now[4] = bright;
    if (told && !memcmp(now, shown, 8)) return;
    told = true; memcpy(shown, now, 8);
    tell(id, now, 4, 120 + bright * 19);
  }
};

/** Two lines of text (HD44780), behind a chip that turns I2C into its eight wires. */
struct Lcd : Device {
  uint8_t text[128], glyph[64] = {}, port = 0, held = 0, at = 0;
  bool half = false, four = false, letters = true, visible = false, right = true, dirty = true, was = false, cursor = false;
  int slide = 0;
  Lcd() { memset(text, ' ', sizeof text); }
  void order(uint8_t c) {
    if (c & 0x80) { letters = true; at = c & 127; }
    else if (c & 0x40) { letters = false; at = c & 63; }
    else if (c & 0x20) { bool f = !(c & 0x10); if (f != four) half = false; four = f; }
    else if (c & 0x10) { int d = c & 4 ? 1 : -1; if (c & 8) slide -= d; else at = (uint8_t)(at + d) & 127; }
    else if (c & 0x08) { visible = c & 4; cursor = c & 2; }
    else if (c & 0x04) right = c & 2;
    else if (c & 0x02) { at = 0; slide = 0; letters = true; }
    else if (c & 0x01) { memset(text, ' ', sizeof text); at = 0; slide = 0; letters = right = true; }
    dirty = true;
  }
  void take(bool data, uint8_t b) {
    if (!data) { order(b); return; }
    if (letters) { text[at] = b; at = (uint8_t)(at + (right ? 1 : -1)) & 127; if (at == 0x28) at = 0x40; else if (at == 0x68) at = 0; } else { glyph[at] = b; at = (at + 1) & 63; }
    dirty = true;
  }
  void write(const uint8_t *d, size_t n) override {
    for (; n--; d++) {
      if ((*d ^ port) & 8) dirty = true;
      if (port & 4 && !(*d & 4) && !(port & 2)) { // It listens as its enable wire falls.
        uint8_t v = port & 0xF0;
        if (!four) take(port & 1, v); else if (half) { half = false; take(port & 1, (uint8_t)(held | v >> 4)); } else { half = true; held = v; }
      }
      port = *d;
    }
  }
  void read(uint8_t *d, size_t n) override { memset(d, port & ~0x80, n); }
  void report() override {
    if (!dirty && was == on) return;
    dirty = false; was = on;
    uint8_t out[96];
    for (int r = 0; r < 2; r++) for (int c = 0; c < 16; c++) out[r * 16 + c] = on && visible ? text[r * 64 + ((c + slide) % 40 + 40) % 40] : ' ';
    memcpy(out + 32, glyph, 64);
    tell(id, out, sizeof out, on && port & 8 ? 255 : 0);
  }
};

/** The clock module (DS3231): the same idea as the PCF85063, with its days elsewhere and a thermometer. */
struct Ds3231 : Registers {
  double ahead = 0, celsius = 21.5;
  Ds3231() { reg[0x0E] = 0x1C; }
  void set(const std::string &k, double v) override { if (k == "celsius") celsius = v; }
  void refresh() override {
    time_t t = Clock::real() + (time_t)ahead; tm d; localtime_r(&t, &d);
    const int v[] = {d.tm_sec, d.tm_min, d.tm_hour, d.tm_wday + 1, d.tm_mday, d.tm_mon + 1, d.tm_year % 100};
    for (int i = 0; i < 7; i++) reg[i] = Clock::bcd(v[i]);
    int q = (int)lround(celsius * 4); reg[0x11] = (uint8_t)(q >> 2); reg[0x12] = (uint8_t)(q << 6);
  }
  void write(const uint8_t *d, size_t n) override {
    if (n > 1) refresh();
    Registers::write(d, n);
    if (n < 2 || d[0] > 6) return;
    tm s{}; s.tm_sec = Clock::plain(reg[0] & 0x7F); s.tm_min = Clock::plain(reg[1] & 0x7F); s.tm_hour = Clock::plain(reg[2] & 0x3F); s.tm_mday = Clock::plain(reg[4] & 0x3F); s.tm_mon = Clock::plain(reg[5] & 0x1F) - 1; s.tm_year = 100 + Clock::plain(reg[6]); s.tm_isdst = -1;
    ahead = difftime(mktime(&s), Clock::real());
  }
};

/** A thermometer on one wire. Its address is made from its place in the circuit. */
struct Ds18b20 : Device {
  double celsius = 21.5;
  uint8_t rom[8] = {0x28}, pad[9] = {0x50, 0x05, 0x4B, 0x46, 0x7F, 0xFF, 0x0C, 0x10, 0}; // 85 °C, until it has measured.
  int step = 0, at = 0; bool mine = false; double ready = 0;
  static uint8_t crc(const uint8_t *d, int n) { uint8_t c = 0; while (n--) { uint8_t b = *d++; for (int i = 0; i < 8; i++) { bool x = (c ^ b) & 1; c >>= 1; if (x) c ^= 0x8C; b >>= 1; } } return c; }
  void set(const std::string &k, double v) override { if (k == "celsius") celsius = v; }
  void begin(int place) { rom[1] = 0xFF; rom[2] = (uint8_t)place; rom[3] = 0x64; rom[7] = crc(rom, 7); }
  void reset() { step = 0; at = 0; }
  void hear(uint8_t v) {
    if (step == 0) { at = 0; mine = v == 0xCC || v == 0x33; step = v == 0x55 ? 1 : v == 0x33 ? 5 : 2; if (v == 0x55) mine = true; return; }
    if (step == 1) { if (rom[at++] != v) mine = false; if (at == 8) step = 2; return; }
    if (!mine) return;
    if (step == 2) {
      at = 0;
      if (v == 0x44) { int q = (int)lround(celsius * 16); int off = 3 - (pad[4] >> 5 & 3); q = q >> off << off; pad[0] = (uint8_t)q; pad[1] = (uint8_t)(q >> 8); ready = now() + 750000 / (1 << off); step = 4; }
      else if (v == 0xBE) { pad[8] = crc(pad, 8); step = 3; }
      else if (v == 0x4E) step = 6;
      else step = 7;
    } else if (step == 6 && at < 3) pad[2 + at++] = v;
  }
  uint8_t say() {
    if (!mine) return 0xFF;
    if (step == 3) return at < 9 ? pad[at++] : 0xFF;
    if (step == 4) return now() >= ready ? 0xFF : 0;
    if (step == 5) return at < 8 ? rom[at++] : 0xFF;
    return 0xFF;
  }
};

/** Lights that each have a colour (WS2812). A strip after another gets what's left over. */
struct Pixels : Device {
  int count = 0, from = 0; bool dirty = true, was = false;
  std::vector<uint8_t> rgb;
  void report() override { if (!dirty && was == on) return; dirty = false; was = on; std::vector<uint8_t> dark(rgb.size()); tell(id, on ? rgb.data() : dark.data(), rgb.size()); }
};

/** A 28BYJ-48 with its driver. It follows the coils, half a step at a time. */
struct StepMotor : Device {
  int pin[4] = {-1, -1, -1, -1}, phase = -1; long place = 0, told = -1; uint8_t coils = 0;
  void moved(int p, bool driven, bool level) override {
    static const int8_t phases[16] = {-1, 0, 2, 1, 4, -1, 3, -1, 6, 7, -1, -1, 5, -1, -1, -1};
    for (int i = 0; i < 4; i++) if (pin[i] == p) coils = (uint8_t)((coils & ~(1 << i)) | (driven && level ? 1 << i : 0));
    int now = phases[coils];
    if (now < 0 || now == phase || !on) return;
    if (phase >= 0) { int d = (now - phase + 12) % 8 - 4; if (d != -4) place += d; }
    phase = now;
  }
  void report() override { if (place == told) return; told = place; int32_t v = (int32_t)place; tell(id, (const uint8_t *)&v, 4); }
};

/** A knob that clicks round: each click is both contacts opening and closing, one just ahead of the other. */
struct Encoder : Device {
  double clicks = 0, busy = 0;
  struct Turn { double at; bool right; };
  std::deque<Turn> turns;
  static constexpr double EDGE = 1500;
  void set(const std::string &k, double v) override {
    if (k != "clicks") return;
    int d = (int)lround(v - clicks);
    clicks = v;
    for (int i = 0; i < abs(d) && i < 200; i++) {
      double t = busy = std::max(now(), busy + EDGE * 5); bool right = d > 0;
      turns.push_back({t, right});
      int lead = right ? sda : scl, late = right ? scl : sda;
      edgeAt(lead, false, t); edgeAt(late, false, t + EDGE); edgeAt(lead, true, t + EDGE * 2); edgeAt(late, true, t + EDGE * 3);
    }
  }
  int drives(int pin, double at) override {
    if ((pin != sda && pin != scl) || !on) return -1;
    while (turns.size() && turns.front().at + EDGE * 4 < at) turns.pop_front();
    if (turns.empty() || at < turns.front().at) return 1;
    double t = at - turns.front().at; bool lead = (pin == sda) == turns.front().right;
    return lead ? t >= EDGE * 2 : t < EDGE || t >= EDGE * 3;
  }
};

/** Keys that each join a row to a column. */
struct Keypad : Device {
  int pin[8]; int key = 0;
  Keypad() { std::fill(pin, pin + 8, -1); }
  void set(const std::string &k, double v) override { if (k == "key") key = (int)v; }
  int drives(int p, double) override {
    if (key < 1 || key > 16) return -1;
    int r = pin[(key - 1) / 4], c = pin[4 + (key - 1) % 4], other = p == r ? c : p == c ? r : -1;
    bool level;
    return other >= 0 && outputOf(other, level) ? level : -1;
  }
};

struct Climate : Device { // DHT22
  int pin = -1;
  float celsius = 21.4f, humidity = 48;
  void set(const std::string &k, double v) override { if (k == "celsius") celsius = (float)v; else if (k == "humidity") humidity = (float)v; }
};
struct Sonar : Device { // HC-SR04
  int trig = -1, echo = -1;
  double cm = 100, high = -1, rise = -1, fall = -1;
  void set(const std::string &k, double v) override { if (k == "cm") cm = v; }
  void moved(int pin, bool driven, bool level) override {
    if (pin != trig) return;
    double t = now();
    if (driven && level) { if (high < 0) high = t; return; }
    if (high >= 0 && t - high >= 5 && on && t > fall) {
      rise = t + 460; fall = rise + (cm > 400 || cm < 2 ? 38000 : cm * 2 / 0.0343);
    }
    high = -1;
  }
  int drives(int pin, double at) override { return pin == echo ? at >= rise && at < fall : -1; }
};
static std::vector<std::unique_ptr<Device>> all;
template <class T, class F> static T *findOf(F test) { for (auto &d : all) if (auto *t = dynamic_cast<T *>(d.get()); t && test(*t)) return t; return nullptr; }

bool deviceCommand(const std::string &verb, const char *rest) {
  std::lock_guard<std::mutex> hold(lock);
  if (verb == "dev") {
    char kind[16] = ""; int id = 0, used = 0;
    if (sscanf(rest, "%d %15s%n", &id, kind, &used) < 2) return true;
    int n[12]; std::fill(n, n + 12, -1);
    for (int i = 0, more = 0; i < 12 && sscanf(rest + used, "%d%n", &n[i], &more) == 1; i++) used += more;
    int a = n[0], b = n[1], address = std::max(0, n[2]);
    auto spi = [&](auto d) { d->miso = n[2]; d->cs = n[3]; address = 0; return d; };
    std::string k = kind;
    std::unique_ptr<Device> d;
    if (k == "screen") d = std::make_unique<Ssd1306>();
    else if (k == "bme280") d = std::make_unique<Bme280>();
    else if (k == "mpu6050") d = std::make_unique<Mpu6050>();
    else if (k == "amoled") d = std::make_unique<Amoled>();
    else if (k == "touch") { d = std::make_unique<Touch>(); drivePin(11, false, false); }
    else if (k == "qmi8658") d = std::make_unique<Qmi8658>();
    else if (k == "pcf85063") d = std::make_unique<Clock>();
    else if (k == "lcd1602") d = std::make_unique<Lcd>();
    else if (k == "ds3231") d = std::make_unique<Ds3231>();
    else if (k == "max7219") { auto x = spi(std::make_unique<Max7219>()); x->place = n[4]; d = std::move(x); }
    else if (k == "st7789") { auto x = spi(std::make_unique<St7789>()); x->dc = n[4]; x->rst = n[5]; x->bl = n[6]; d = std::move(x); }
    else if (k == "rc522") { auto x = spi(std::make_unique<Rc522>()); x->rst = n[4]; d = std::move(x); }
    else if (k == "sd") d = spi(std::make_unique<Card>());
    else if (k == "tm1637") d = std::make_unique<Tm1637>();
    else if (k == "ds18b20") { auto x = std::make_unique<Ds18b20>(); x->begin(b); b = -1; d = std::move(x); }
    else if (k == "pixels") { auto x = std::make_unique<Pixels>(); x->count = b; x->from = address; x->rgb.resize((size_t)std::max(0, std::min(b, 1024)) * 3); b = -1; address = 0; d = std::move(x); }
    else if (k == "stepper") { auto x = std::make_unique<StepMotor>(); std::copy(n, n + 4, x->pin); a = b = -1; address = 0; d = std::move(x); }
    else if (k == "encoder") d = std::make_unique<Encoder>();
    else if (k == "keypad") { auto x = std::make_unique<Keypad>(); std::copy(n, n + 8, x->pin); a = b = -1; address = 0; d = std::move(x); }
    else if (k == "climate") { auto c = std::make_unique<Climate>(); c->pin = a; d = std::move(c); }
    else if (k == "sonar") { auto s = std::make_unique<Sonar>(); s->trig = a; s->echo = b; d = std::move(s); }
    else return true;
    d->id = id; d->sda = a; d->scl = b; d->address = (uint8_t)address;
    all.push_back(std::move(d));
    return true;
  }
  if (verb == "set") {
    int id = 0; char key[16] = ""; double v = 0;
    if (sscanf(rest, "%d %15s %lf", &id, key, &v) == 3) for (auto &d : all) if (d->id == id) { if (!strcmp(key, "on")) d->on = v != 0; else d->set(key, v); }
    return true;
  }
  return false;
}

void trigger(int pin, bool driven, bool level) {
  std::lock_guard<std::mutex> hold(lock);
  for (auto &d : all) d->moved(pin, driven, level);
}
bool deviceLevel(int pin, double at, bool &level) {
  std::lock_guard<std::mutex> hold(lock);
  bool found = false;
  // Whatever pulls a wire low wins, as it does on wires that rest high.
  for (auto &d : all) { int v = d->drives(pin, at); if (v < 0) continue; level = found ? level && v : v; found = true; }
  return found;
}
void tell(int device, const uint8_t *data, size_t size, int light) { send("{\"show\":" + std::to_string(device) + ",\"light\":" + std::to_string(light) + ",\"data\":\"" + hex(data, size) + "\"}"); }

void spi(int sck, int mosi, int miso, const uint8_t *out, uint8_t *in, size_t size) {
  std::string wrong;
  {
    std::lock_guard<std::mutex> hold(lock);
    std::vector<Spi *> here; Spi *other = nullptr; bool any = false;
    for (auto &d : all) if (auto *s = dynamic_cast<Spi *>(d.get())) {
      if (s->sda == sck && s->scl == mosi) { any = true; if (s->chosen && s->on) here.push_back(s); } else other = s;
    }
    for (size_t i = 0; i < size; i++) {
      uint8_t v = out ? out[i] : 0xff, got = 0xff;
      for (auto *s : here) { uint8_t r = s->swap(v); if (s->miso >= 0 && s->miso == miso) got &= r; }
      if (in) in[i] = got;
    }
    if (!any && other && other->sda >= 0) wrong = "The code uses SPI on SCK " + std::to_string(sck) + " and MOSI " + std::to_string(mosi) + ", but the circuit has them on " + std::to_string(other->sda) + " and " + std::to_string(other->scl) + ".";
  }
  if (!wrong.empty()) note(wrong);
}
bool cardOn(int sck, int mosi, int miso, int cs) {
  std::lock_guard<std::mutex> hold(lock);
  return findOf<Card>([&](Card &c) { return c.sda == sck && c.scl == mosi && c.miso == miso && c.cs == cs && c.on && !c.out; });
}
void pixels(int pin, const uint8_t *rgb, size_t count) {
  std::lock_guard<std::mutex> hold(lock);
  for (auto &d : all) if (auto *p = dynamic_cast<Pixels *>(d.get()); p && p->sda == pin && p->on) for (int i = 0; i < p->count && (size_t)(p->from + i) < count; i++) { memcpy(&p->rgb[(size_t)i * 3], rgb + (p->from + i) * 3, 3); p->dirty = true; }
}
template <class F> static void onWire(int pin, F work) { for (auto &d : all) if (auto *t = dynamic_cast<Ds18b20 *>(d.get()); t && t->sda == pin && t->on) work(*t); }
bool wireReset(int pin) { std::lock_guard<std::mutex> hold(lock); bool any = false; onWire(pin, [&](Ds18b20 &d) { d.reset(); any = true; }); return any; }
void wireWrite(int pin, uint8_t v) { std::lock_guard<std::mutex> hold(lock); onWire(pin, [&](Ds18b20 &d) { d.hear(v); }); }
uint8_t wireRead(int pin) { std::lock_guard<std::mutex> hold(lock); uint8_t v = 0xff; onWire(pin, [&](Ds18b20 &d) { v &= d.say(); }); return v; }
std::vector<std::vector<uint8_t>> wireAddresses(int pin) { std::lock_guard<std::mutex> hold(lock); std::vector<std::vector<uint8_t>> r; onWire(pin, [&](Ds18b20 &d) { r.emplace_back(d.rom, d.rom + 8); }); return r; }

bool echoPulse(int pin, double from, double &rise, double &fall) {
  std::lock_guard<std::mutex> hold(lock);
  auto *s = findOf<Sonar>([&](Sonar &x) { return x.echo == pin; });
  if (!s) return false;
  rise = s->rise; fall = s->fall;
  if (rise < from) rise = fall = -1;
  return true;
}
bool climateOn(int pin, float &celsius, float &humidity) {
  std::lock_guard<std::mutex> hold(lock);
  auto *c = findOf<Climate>([&](Climate &x) { return x.pin == pin && x.on; });
  if (!c) return false;
  celsius = c->celsius; humidity = c->humidity;
  return true;
}
static Device *answering(int sda, int scl, uint8_t address) {
  for (auto &d : all) if (d->address && d->address == address && d->sda == sda && d->scl == scl && d->on) return d.get();
  return nullptr;
}
bool i2cWrite(int sda, int scl, uint8_t address, const uint8_t *data, size_t size) {
  std::lock_guard<std::mutex> hold(lock);
  Device *d = answering(sda, scl, address);
  if (d && size) d->write(data, size);
  return d;
}
bool i2cRead(int sda, int scl, uint8_t address, uint8_t *data, size_t size) {
  std::lock_guard<std::mutex> hold(lock);
  Device *d = answering(sda, scl, address);
  if (d) d->read(data, size);
  return d;
}
int panelOpen(int cs, int sck, int data) {
  std::lock_guard<std::mutex> hold(lock);
  auto *p = findOf<Amoled>([&](Amoled &x) { return x.sda == cs && x.scl == sck && x.address == data; });
  return p ? p->id : 0;
}
size_t panelWrite(int panel, int command, const uint8_t *data, size_t size) {
  std::lock_guard<std::mutex> hold(lock);
  if (auto *p = findOf<Amoled>([&](Amoled &x) { return x.id == panel; })) p->take(command, data, size);
  return size;
}
void reportScreens() {
  std::lock_guard<std::mutex> hold(lock);
  for (auto &d : all) d->report();
}
}
