#pragma once
#include "Arduino.h"
/** Files on a card or in the chip. They last for one run. */
#define FILE_READ "r"
#define FILE_APPEND "a"
#ifdef BB_ESP32
#define FILE_WRITE "w"
#else
#define FILE_WRITE "a+" // Off the ESP32, writing carries on at the end of the file.
#endif
enum SeekMode { SeekSet = 0, SeekCur = 1, SeekEnd = 2 };
struct BB_Open;
struct BB_Files;
class File : public Stream {
  BB_Open *open = nullptr;

public:
  File() {}
  explicit File(BB_Open *o) : open(o) {}
  File(const File &o);
  File &operator=(const File &o);
  ~File();
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t *d, size_t n) override;
  using Print::write;
  int available() override;
  int read() override;
  int peek() override;
  size_t read(uint8_t *d, size_t n);
  bool seek(uint32_t to, SeekMode mode = SeekSet);
  size_t position() const;
  size_t size() const;
  void close();
  explicit operator bool() const { return open; }
  const char *name() const;
  const char *path() const;
  bool isDirectory() const;
  File openNextFile(const char *mode = FILE_READ);
  void rewindDirectory();
};
class BB_FileSystem {
protected:
  BB_Files *files;
  bool ready = false;

public:
  BB_FileSystem();
  File open(const char *path, const char *mode = FILE_READ, bool create = false);
  File open(const String &path, const char *mode = FILE_READ, bool create = false) { return open(path.c_str(), mode, create); }
  bool exists(const char *path);
  bool exists(const String &p) { return exists(p.c_str()); }
  bool remove(const char *path);
  bool remove(const String &p) { return remove(p.c_str()); }
  bool rename(const char *from, const char *to);
  bool mkdir(const char *path);
  bool mkdir(const String &p) { return mkdir(p.c_str()); }
  bool rmdir(const char *path);
  uint64_t usedBytes();
};
namespace fs { typedef BB_FileSystem FS; typedef ::File File; }
using fs::FS;
