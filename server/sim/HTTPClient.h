#pragma once
#include <string>
#include <utility>
#include <vector>
#include "WiFi.h"
#include "WiFiClientSecure.h"
#define HTTPC_ERROR_CONNECTION_REFUSED (-1)
#define HTTPC_ERROR_SEND_HEADER_FAILED (-2)
#define HTTPC_ERROR_SEND_PAYLOAD_FAILED (-3)
#define HTTPC_ERROR_NOT_CONNECTED (-4)
#define HTTPC_ERROR_CONNECTION_LOST (-5)
#define HTTPC_ERROR_NO_HTTP_SERVER (-7)
#define HTTPC_ERROR_READ_TIMEOUT (-11)
typedef enum { HTTP_CODE_OK = 200, HTTP_CODE_CREATED = 201, HTTP_CODE_NO_CONTENT = 204, HTTP_CODE_MOVED_PERMANENTLY = 301, HTTP_CODE_FOUND = 302, HTTP_CODE_NOT_MODIFIED = 304, HTTP_CODE_BAD_REQUEST = 400, HTTP_CODE_UNAUTHORIZED = 401, HTTP_CODE_FORBIDDEN = 403, HTTP_CODE_NOT_FOUND = 404, HTTP_CODE_TOO_MANY_REQUESTS = 429, HTTP_CODE_INTERNAL_SERVER_ERROR = 500 } t_http_codes;
typedef enum { HTTPC_DISABLE_FOLLOW_REDIRECTS, HTTPC_STRICT_FOLLOW_REDIRECTS, HTTPC_FORCE_FOLLOW_REDIRECTS } followRedirects_t;
class HTTPClient {
  NetworkClient *link = nullptr; std::unique_ptr<NetworkClient> own;
  std::string host, path, agent = "ESP32HTTPClient", sent; uint16_t port = 80; bool secret = false, old = false, chunked = false;
  std::vector<std::pair<std::string, std::string>> got; std::vector<std::string> wanted;
  int size = -1, wait = 5000, reach = 5000, hops = 10; followRedirects_t follow = HTTPC_DISABLE_FOLLOW_REDIRECTS;
  bool parse(const std::string &url);
  bool line(std::string &out);
  int once(const char *method, const uint8_t *body, size_t n);

public:
  bool begin(const char *url) { own.reset(); link = nullptr; return parse(url); }
  bool begin(const String &url) { return begin(url.c_str()); }
  bool begin(const String &url, const char *) { return begin(url.c_str()); }
  bool begin(NetworkClient &c, const String &url) { own.reset(); link = &c; return parse(url.c_str()); }
  bool begin(NetworkClient &c, const String &h, uint16_t p, const String &u = "/", bool https = false) { own.reset(); link = &c; host = h.c_str(); port = p; path = u.c_str(); secret = https; return true; }
  bool begin(const String &h, uint16_t p, const String &u = "/") { own.reset(); link = nullptr; host = h.c_str(); port = p; path = u.c_str(); secret = false; return true; }
  void end() { if (link) link->stop(); sent.clear(); }
  bool connected() { return link && (link->connected() || link->available()); }
  void setReuse(bool) {}
  void setUserAgent(const String &a) { agent = a.c_str(); }
  void setAuthorization(const char *user, const char *password);
  void setTimeout(uint16_t ms) { wait = ms; }
  void setConnectTimeout(int32_t ms) { reach = ms; }
  void useHTTP10(bool v = true) { old = v; }
  void setFollowRedirects(followRedirects_t f) { follow = f; }
  void setRedirectLimit(uint16_t n) { hops = n; }
  void addHeader(const String &name, const String &value, bool = false, bool = true) { sent += std::string(name.c_str()) + ": " + value.c_str() + "\r\n"; }
  int GET() { return sendRequest("GET"); }
  int DELETE() { return sendRequest("DELETE"); }
  int POST(const String &b) { return sendRequest("POST", b); }
  int POST(uint8_t *b, size_t n) { return sendRequest("POST", b, n); }
  int PUT(const String &b) { return sendRequest("PUT", b); }
  int PATCH(const String &b) { return sendRequest("PATCH", b); }
  int sendRequest(const char *method, const String &b) { return sendRequest(method, (uint8_t *)b.c_str(), b.length()); }
  int sendRequest(const char *method, uint8_t *b = nullptr, size_t n = 0);
  int getSize() { return size; }
  NetworkClient &getStream() { static NetworkClient none; return link ? *link : none; }
  NetworkClient *getStreamPtr() { return link; }
  int writeToStream(Stream *s) { String b = getString(); return (int)s->print(b); }
  String getString();
  void collectHeaders(const char *names[], size_t n) { wanted.assign(names, names + n); }
  String header(const char *name);
  String header(size_t i) { return i < wanted.size() ? header(wanted[i].c_str()) : String(); }
  String headerName(size_t i) { return i < wanted.size() ? String(wanted[i].c_str()) : String(); }
  int headers() { return (int)wanted.size(); }
  bool hasHeader(const char *name) { return header(name).length() > 0; }
  String getLocation() { return header("Location"); }
  static String errorToString(int code);
};
