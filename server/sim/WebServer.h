#pragma once
#include <functional>
#include <string>
#include <utility>
#include <vector>
#include "WiFi.h"
typedef enum { HTTP_ANY = 0, HTTP_GET = 1, HTTP_POST = 2, HTTP_PUT = 3, HTTP_PATCH = 4, HTTP_DELETE = 5, HTTP_HEAD = 6, HTTP_OPTIONS = 7 } HTTPMethod;
#define CONTENT_LENGTH_UNKNOWN ((size_t)-1)
/** Pages that the board serves. */
class WebServer {
  typedef std::function<void()> Handler;
  struct Route { std::string path; HTTPMethod method; Handler fn; };
  NetworkServer server; std::vector<Route> routes; Handler missing;
  NetworkClient now; std::string path, extra; HTTPMethod how = HTTP_GET; bool answered = false; size_t length = CONTENT_LENGTH_UNKNOWN; bool set = false;
  std::vector<std::pair<std::string, std::string>> args_, headers_;

public:
  explicit WebServer(int port = 80) : server((uint16_t)port) {}
  void begin(uint16_t = 0) { server.begin(); }
  void handleClient();
  void on(const String &p, Handler fn) { on(p, HTTP_ANY, fn); }
  void on(const String &p, HTTPMethod m, Handler fn) { routes.push_back({p.c_str(), m, fn}); }
  void on(const String &p, HTTPMethod m, Handler fn, Handler) { on(p, m, fn); }
  void onNotFound(Handler fn) { missing = fn; }
  String uri() { return path.c_str(); }
  HTTPMethod method() { return how; }
  NetworkClient client() { return now; }
  int args() { return (int)args_.size(); }
  String arg(const String &name);
  String arg(int i) { return i >= 0 && i < args() ? args_[(size_t)i].second.c_str() : ""; }
  String argName(int i) { return i >= 0 && i < args() ? args_[(size_t)i].first.c_str() : ""; }
  bool hasArg(const String &name);
  String header(const String &name);
  bool hasHeader(const String &name) { return header(name).length() > 0; }
  void collectHeaders(const char *[], size_t) {}
  bool authenticate(const char *, const char *) { return true; }
  void requestAuthentication() {}
  void sendHeader(const String &name, const String &value, bool = false) { extra += std::string(name.c_str()) + ": " + value.c_str() + "\r\n"; }
  void setContentLength(size_t n) { length = n; set = true; }
  void send(int code, const char *type = nullptr, const String &body = String());
  void send(int code, const String &type, const String &body) { send(code, type.c_str(), body); }
  void send_P(int code, const char *type, const char *body) { send(code, type, String(body)); }
  void sendContent(const String &s) { now.print(s); }
  void close() {}
  void stop() {}
  static String urlDecode(const String &s);
};
