#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>
/** What the Arduino calls (runtime.cpp) and the simulated chips (devices.cpp) share. */
namespace bb {
double now();                       // Microseconds since the board started.
void sleepUntil(double us);         // Runs interrupts while it waits.
void poll();                        // Called by everything a waiting loop might spin on.
void send(const std::string &json); // One line to the app.
void note(const std::string &text); // Something worth telling, once.
std::string base64(const uint8_t *data, size_t size);
std::string quote(const std::string &text);

bool deviceCommand(const std::string &verb, const char *rest); // "dev" and "set" lines. False if it isn't one.
void trigger(int pin, bool driven, bool level);                // The code changed a pin: the modules on it listen.
bool deviceLevel(int pin, double at, bool &level);             // False if no module is putting a level on that pin.
bool outputOf(int pin, bool &level);                           // False if the code isn't driving that pin.
bool pinHigh(int pin, double at);
void edgeAt(int pin, bool level, double at);                   // Something will change that pin then, which can set off an interrupt.
bool echoPulse(int pin, double from, double &rise, double &fall);
bool climateOn(int pin, float &celsius, float &humidity);
bool i2cWrite(int sda, int scl, uint8_t address, const uint8_t *data, size_t size); // False if nothing answers.
bool i2cRead(int sda, int scl, uint8_t address, uint8_t *data, size_t size);
void drivePin(int pin, bool low, bool again);                  // Something on the board pulls a pin low, or lets go of it.
int panelOpen(int cs, int sck, int data);                      // The number of the screen on those pins, or 0.
size_t panelWrite(int panel, int command, const uint8_t *data, size_t size); // Below zero: more of the last command.
void reportScreens();
void tell(int device, const uint8_t *data, size_t size, int light = 255); // What a module shows now, for the app to draw.

/** Sends bytes over SPI to whatever is selected on those pins, and gives back what it answers. */
void spi(int sck, int mosi, int miso, const uint8_t *out, uint8_t *in, size_t size);
bool cardOn(int sck, int mosi, int miso, int cs);               // Whether a card reader with a card in it is wired there.
void pixels(int pin, const uint8_t *rgb, size_t count);        // Colours for the lights on a pin.
bool wireReset(int pin);                                       // 1-Wire. False if nothing answers.
void wireWrite(int pin, uint8_t v);
uint8_t wireRead(int pin);
std::vector<std::vector<uint8_t>> wireAddresses(int pin);

/** Does something on the sketch's own thread, the next time it waits. */
void later(std::function<void()> work);
/** Lines from the app that belong to one of the libraries: `verb` is its first word. */
void onLine(const std::string &verb, std::function<void(const std::string &rest)> fn);
std::vector<uint8_t> unhex(const std::string &hex);
std::string hex(const uint8_t *data, size_t size);
std::string unbase64(const std::string &text);

/** One serial port: the pins it's on, and what has come in. */
struct Uart { int port, rx = -1, tx = -1; double baud = 0; std::string in; };
void uartOpen(Uart *u);
void uartClose(Uart *u);
void uartWrite(Uart *u, const uint8_t *data, size_t size);
int uartRead(Uart *u, bool keep);
int uartCount(Uart *u);
}
