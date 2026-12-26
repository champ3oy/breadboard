#pragma once
#include "BLEDevice.h"
class BLE2902 : public BLEDescriptor { public: BLE2902() : BLEDescriptor((uint16_t)0x2902) {} void setNotifications(bool) {} void setIndications(bool) {} };
