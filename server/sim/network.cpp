#include "Arduino.h"
#if defined(BB_ESP32) || defined(ARDUINO_RASPBERRY_PI_PICO_W)
#include "runtime.h"
#include <algorithm>
#include <atomic>
#include <deque>
#include <map>
#include <mutex>
#include <time.h>
#include "HTTPClient.h"
#include "WebServer.h"
using bb::note; using bb::send; using bb::quote;

WiFiClass WiFi;
wl_status_t WiFiClass::begin(const char *ssid, const char *, int, const uint8_t *, bool) { name = ssid ? ssid : ""; if (how == WIFI_OFF) how = WIFI_STA; joined = bb::now() + 1200000; if (!name.length()) note("Wi-Fi needs the name of a network. Any name works here."); return WL_DISCONNECTED; }
wl_status_t WiFiClass::begin() { return begin(name.length() ? name.c_str() : "Saved network"); }
wl_status_t WiFiClass::status() { bb::poll(); if (joined < 0) return how == WIFI_OFF ? WL_NO_SHIELD : WL_DISCONNECTED; if (!name.length()) return WL_NO_SSID_AVAIL; return bb::now() >= joined ? WL_CONNECTED : WL_DISCONNECTED; }

// ---------------------------------------------------------------- Connections

struct BB_Socket { int id = 0; bool visitor = false; std::mutex m; int state = 0; /* 0 opening, 1 open, 2 ended, 3 refused */ std::string in, why, out; ~BB_Socket(); };
static std::mutex table;
static std::map<int, std::weak_ptr<BB_Socket>> sockets;
static std::deque<std::shared_ptr<BB_Socket>> visitors;
static std::atomic<int> count{0};
static std::shared_ptr<BB_Socket> find(int id) { std::lock_guard<std::mutex> h(table); auto it = sockets.find(id); return it == sockets.end() ? nullptr : it->second.lock(); }
static void close(BB_Socket &s) {
  int was; std::string out;
  { std::lock_guard<std::mutex> h(s.m); was = s.state; if (was < 2) s.state = 2; out.swap(s.out); }
  if (was >= 2 && !s.visitor) return;
  if (s.visitor) { if (s.id) send("{\"visited\":" + std::to_string(s.id) + ",\"data\":\"" + bb::base64((const uint8_t *)out.data(), out.size()) + "\"}"); s.id = 0; }
  else send("{\"net\":" + std::to_string(s.id) + ",\"op\":\"close\"}");
}
BB_Socket::~BB_Socket() { close(*this); std::lock_guard<std::mutex> h(table); sockets.erase(id); }
static const bool listening = [] {
  bb::onLine("net", [](const std::string &rest) {
    int id = 0, used = 0; char what[8] = "";
    if (sscanf(rest.c_str(), "%d %7s %n", &id, what, &used) < 2) return;
    auto s = find(id); if (!s) return;
    std::string data = bb::unbase64(rest.substr((size_t)used)), w = what;
    std::lock_guard<std::mutex> h(s->m);
    if (w == "open") s->state = 1; else if (w == "data") s->in += data; else if (w == "end") { if (s->state < 2) s->state = 2; } else if (w == "fail") { s->state = 3; s->why = data; }
  });
  bb::onLine("visit", [](const std::string &rest) {
    int id = 0, used = 0;
    if (sscanf(rest.c_str(), "%d %n", &id, &used) < 1) return;
    auto s = std::make_shared<BB_Socket>(); s->id = id; s->visitor = true; s->state = 1; s->in = bb::unbase64(rest.substr((size_t)used));
    std::lock_guard<std::mutex> h(table); visitors.push_back(s);
  });
  return true;
}();

int NetworkClient::open(const char *host, uint16_t port) {
  stop();
  if (WiFi.status() != WL_CONNECTED) { note("The code used the internet before Wi-Fi was connected."); return 0; }
  auto s = std::make_shared<BB_Socket>(); s->id = ++count;
  { std::lock_guard<std::mutex> h(table); sockets[s->id] = s; }
  at = s;
  send("{\"net\":" + std::to_string(s->id) + ",\"op\":\"open\",\"host\":" + quote(host) + ",\"port\":" + std::to_string(port) + ",\"tls\":" + (secret ? "true" : "false") + ",\"trusting\":" + (trusting ? "true" : "false") + "}");
  for (double end = bb::now() + patience * 1000.0;;) {
    { std::lock_guard<std::mutex> h(s->m); if (s->state == 1 || s->state == 2) return 1; if (s->state == 3) break; }
    if (bb::now() > end) break;
    delay(1);
  }
  if (!s->why.empty()) note(s->why);
  stop();
  return 0;
}
size_t NetworkClient::write(const uint8_t *d, size_t n) {
  if (!at) return 0;
  { std::lock_guard<std::mutex> h(at->m); if (at->state != 1) return 0; if (at->visitor) { if (at->out.size() + n > (1u << 20)) return 0; at->out.append((const char *)d, n); return n; } }
  for (size_t i = 0; i < n; i += 16384) send("{\"net\":" + std::to_string(at->id) + ",\"op\":\"write\",\"data\":\"" + bb::base64(d + i, std::min((size_t)16384, n - i)) + "\"}");
  return n;
}
int NetworkClient::available() { bb::poll(); if (!at) return 0; std::lock_guard<std::mutex> h(at->m); return (int)at->in.size(); }
int NetworkClient::read(uint8_t *d, size_t n) { bb::poll(); if (!at) return -1; std::lock_guard<std::mutex> h(at->m); n = std::min(n, at->in.size()); if (!n) return -1; memcpy(d, at->in.data(), n); at->in.erase(0, n); return (int)n; }
int NetworkClient::peek() { if (!at) return -1; std::lock_guard<std::mutex> h(at->m); return at->in.empty() ? -1 : (uint8_t)at->in[0]; }
void NetworkClient::stop() { if (at) { close(*at); at.reset(); } }
uint8_t NetworkClient::connected() { bb::poll(); if (!at) return 0; std::lock_guard<std::mutex> h(at->m); return at->state == 1 || !at->in.empty(); }

void NetworkServer::begin(uint16_t p) { if (p) port = p; send("{\"serves\":" + std::to_string(port) + "}"); }
bool NetworkServer::hasClient() { bb::poll(); std::lock_guard<std::mutex> h(table); return WiFi.reachable() && !visitors.empty(); }
NetworkClient NetworkServer::accept() { if (!hasClient()) return NetworkClient(); std::lock_guard<std::mutex> h(table); auto s = visitors.front(); visitors.pop_front(); return NetworkClient(s); }

// ---------------------------------------------------------------- Requests

static bool same(const std::string &a, const char *b) { return a.size() == strlen(b) && std::equal(a.begin(), a.end(), b, [](char x, char y) { return tolower((unsigned char)x) == tolower((unsigned char)y); }); }
bool HTTPClient::parse(const std::string &url) {
  size_t s = url.find("://"); if (s == std::string::npos) { note("A web address has to start with http:// or https://."); return false; }
  secret = url.compare(0, s, "https") == 0; size_t from = s + 3, slash = url.find_first_of("/?", from);
  host = url.substr(from, slash == std::string::npos ? std::string::npos : slash - from); path = slash == std::string::npos ? "/" : url.substr(slash); if (path[0] != '/') path = "/" + path;
  size_t colon = host.rfind(':'); port = secret ? 443 : 80; if (colon != std::string::npos) { port = (uint16_t)atoi(host.c_str() + colon + 1); host.resize(colon); }
  return !host.empty();
}
bool HTTPClient::line(std::string &out) {
  out.clear();
  for (double end = bb::now() + wait * 1000.0; bb::now() < end;) { int c = link->read(); if (c < 0) { if (!link->connected()) return false; delay(1); continue; } if (c == '\n') { if (!out.empty() && out.back() == '\r') out.pop_back(); return true; } out += (char)c; if (out.size() > 16384) return false; }
  return false;
}
int HTTPClient::once(const char *method, const uint8_t *body, size_t n) {
  if (!link) { own.reset(secret ? new NetworkClientSecure : new NetworkClient); link = own.get(); }
  got.clear(); size = -1; chunked = false;
  if (!link->connect(host.c_str(), port, reach)) return HTTPC_ERROR_CONNECTION_REFUSED;
  std::string r = std::string(method) + " " + path + (old ? " HTTP/1.0" : " HTTP/1.1") + "\r\nHost: " + host + ((port == 80 && !secret) || (port == 443 && secret) ? "" : ":" + std::to_string(port)) + "\r\nUser-Agent: " + agent + "\r\nConnection: close\r\n";
  if (n || !strcmp(method, "POST") || !strcmp(method, "PUT") || !strcmp(method, "PATCH")) r += "Content-Length: " + std::to_string(n) + "\r\n";
  r += sent + "\r\n"; if (n) r.append((const char *)body, n);
  if (link->write((const uint8_t *)r.data(), r.size()) != r.size()) return HTTPC_ERROR_SEND_HEADER_FAILED;
  std::string l; int code = 0;
  if (!line(l)) return link->connected() ? HTTPC_ERROR_READ_TIMEOUT : HTTPC_ERROR_CONNECTION_LOST;
  if (sscanf(l.c_str(), "HTTP/%*d.%*d %d", &code) != 1) return HTTPC_ERROR_NO_HTTP_SERVER;
  while (line(l) && !l.empty()) { size_t c = l.find(':'); if (c == std::string::npos) continue; size_t v = l.find_first_not_of(' ', c + 1); std::string name = l.substr(0, c), value = v == std::string::npos ? "" : l.substr(v); if (same(name, "content-length")) size = atoi(value.c_str()); if (same(name, "transfer-encoding") && same(value, "chunked")) chunked = true; got.emplace_back(name, value); }
  return code;
}
int HTTPClient::sendRequest(const char *method, uint8_t *body, size_t n) {
  if (host.empty()) return HTTPC_ERROR_NOT_CONNECTED;
  std::string m = method;
  for (int hop = 0;; hop++) {
    int code = once(m.c_str(), body, n);
    bool moved = code == 301 || code == 302 || code == 303 || code == 307 || code == 308;
    if (!moved || follow == HTTPC_DISABLE_FOLLOW_REDIRECTS || hop >= hops) return code;
    std::string to = header("Location").c_str(), was = host; if (to.empty()) return code;
    link->stop(); bool wasSecret = secret;
    if (to[0] == '/') path = to; else if (!parse(to)) return code;
    if (host != was) { size_t a = sent.find("Authorization:"); if (a != std::string::npos) sent.erase(a, sent.find("\r\n", a) + 2 - a); }
    if (secret != wasSecret) { if (!own) { note("The site sends this on to " + std::string(secret ? "https" : "http") + ", which this client can’t do. Use the address it ends at."); return code; } link = nullptr; }
    if (code == 303) { m = "GET"; body = nullptr; n = 0; }
  }
}
String HTTPClient::getString() {
  std::string all, l; if (!link) return "";
  auto take = [&](size_t want) { double end = bb::now() + wait * 1000.0; while (want && all.size() < (1u << 20)) { uint8_t b[1024]; int k = link->read(b, std::min(want, sizeof b)); if (k > 0) { all.append((char *)b, (size_t)k); want -= (size_t)k; end = bb::now() + wait * 1000.0; } else if (!link->connected() || bb::now() > end) return false; else delay(1); } return true; };
  if (chunked) while (line(l)) { size_t k = strtoul(l.c_str(), nullptr, 16); if (!k || !take(k)) break; line(l); } else take(size >= 0 ? (size_t)size : (size_t)-1);
  String s; s.reserve((unsigned)all.size() + 1); for (char c : all) s += c; return s;
}
String HTTPClient::header(const char *name) { for (auto &h : got) if (same(h.first, name)) return h.second.c_str(); return ""; }
void HTTPClient::setAuthorization(const char *u, const char *p) { std::string s = std::string(u) + ":" + p; addHeader("Authorization", ("Basic " + bb::base64((const uint8_t *)s.data(), s.size())).c_str()); }
String HTTPClient::errorToString(int code) { switch (code) { case -1: return "connection refused"; case -2: return "send header failed"; case -3: return "send payload failed"; case -4: return "not connected"; case -5: return "connection lost"; case -7: return "no HTTP server"; case -11: return "read Timeout"; } return ""; }

// ---------------------------------------------------------------- Pages the board serves

static std::string plain(const std::string &s) { std::string r; for (size_t i = 0; i < s.size(); i++) if (s[i] == '+') r += ' '; else if (s[i] == '%' && i + 2 < s.size()) { r += (char)strtoul(s.substr(i + 1, 2).c_str(), nullptr, 16); i += 2; } else r += s[i]; return r; }
String WebServer::urlDecode(const String &s) { return plain(s.c_str()).c_str(); }
String WebServer::arg(const String &n) { for (auto &a : args_) if (a.first == n.c_str()) return a.second.c_str(); return ""; }
bool WebServer::hasArg(const String &n) { for (auto &a : args_) if (a.first == n.c_str()) return true; return false; }
String WebServer::header(const String &n) { for (auto &h : headers_) if (same(h.first, n.c_str())) return h.second.c_str(); return ""; }
void WebServer::handleClient() {
  bb::poll();
  if (!server.hasClient()) return;
  now = server.accept(); args_.clear(); headers_.clear(); extra.clear(); answered = set = false;
  std::string all; uint8_t b[1024]; for (int k; (k = now.read(b, sizeof b)) > 0;) all.append((char *)b, (size_t)k);
  size_t end = all.find("\r\n\r\n"), eol = all.find("\r\n"); std::string head = all.substr(0, end), body = end == std::string::npos ? "" : all.substr(end + 4), first = head.substr(0, eol);
  size_t a = first.find(' '), z = first.find(' ', a + 1); std::string verb = first.substr(0, a), to = a == std::string::npos ? "/" : first.substr(a + 1, z - a - 1);
  static const char *verbs[] = {"", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}; how = HTTP_GET; for (int i = 1; i < 8; i++) if (verb == verbs[i]) how = (HTTPMethod)i;
  for (size_t p = eol; p != std::string::npos && p < head.size();) { size_t q = head.find("\r\n", p + 2); std::string l = head.substr(p + 2, q == std::string::npos ? q : q - p - 2); size_t c = l.find(": "); if (c != std::string::npos) headers_.emplace_back(l.substr(0, c), l.substr(c + 2)); p = q; }
  auto fields = [&](const std::string &s) { for (size_t p = 0; p < s.size();) { size_t q = std::min(s.find('&', p), s.size()); std::string f = s.substr(p, q - p); size_t e = f.find('='); if (!f.empty()) args_.emplace_back(plain(f.substr(0, e)), e == std::string::npos ? "" : plain(f.substr(e + 1))); p = q + 1; } };
  size_t q = to.find('?'); path = plain(to.substr(0, q)); if (q != std::string::npos) fields(to.substr(q + 1));
  if (!body.empty()) { if (!strncmp(header("Content-Type").c_str(), "application/x-www-form-urlencoded", 33)) fields(body); else args_.emplace_back("plain", body); }
  Handler fn = missing; for (auto &r : routes) if (r.path == path && (r.method == HTTP_ANY || r.method == how)) { fn = r.fn; break; }
  if (fn) fn();
  if (!answered) send(404, "text/plain", String("Not found: ") + uri());
  now.stop();
}
void WebServer::send(int code, const char *type, const String &body) {
  answered = true;
  const char *word = code == 200 ? "OK" : code == 302 ? "Found" : code == 303 ? "See Other" : code == 404 ? "Not Found" : code == 500 ? "Internal Server Error" : "OK";
  std::string h = "HTTP/1.1 " + std::to_string(code) + " " + word + "\r\nContent-Type: " + (type && *type ? type : "text/html") + "\r\n" + (set && length == CONTENT_LENGTH_UNKNOWN ? "" : "Content-Length: " + std::to_string(set ? length : body.length()) + "\r\n") + extra + "Connection: close\r\n\r\n";
  now.write((const uint8_t *)h.data(), h.size()); now.print(body);
}

// ---------------------------------------------------------------- The time

static long shift = 0; static bool asked = false;
#ifdef BB_ESP32
void configTime(long offset, int daylight, const char *, const char *, const char *) { shift = offset + daylight; asked = true; }
void configTzTime(const char *zone, const char *, const char *, const char *) { asked = true; setenv("TZ", zone, 1); tzset(); shift = LONG_MIN; }
bool getLocalTime(struct tm *out, uint32_t) { if (!asked) { note("The time needs configTime() first."); return false; } if (WiFi.status() != WL_CONNECTED) return false; time_t t; ::time(&t); if (shift == LONG_MIN) localtime_r(&t, out); else { t += shift; gmtime_r(&t, out); } return true; }
/** The certificates built into the chip's software, which code can name. The app does the checking here. */
extern "C" { extern const uint8_t binary_x509_crt_bundle_start[], binary_x509_crt_bundle_end[]; const uint8_t binary_x509_crt_bundle_start[1] = {0}, binary_x509_crt_bundle_end[1] = {0}; }
#endif
#endif
