#pragma once
#include "../Arduino.h"
#ifdef BB_ESP32
#include <condition_variable>
#include <cstring>
#include <deque>
#include <mutex>
#include <thread>
#include <vector>
/** The ESP32's tasks, as threads. Priorities, cores and stack sizes make no difference here. */
typedef int32_t BaseType_t;
typedef uint32_t UBaseType_t;
typedef uint32_t TickType_t;
typedef void (*TaskFunction_t)(void *);
typedef struct BB_Task { std::mutex m; std::condition_variable c; uint32_t told = 0; } *TaskHandle_t;
typedef struct BB_Queue { std::mutex m; std::condition_variable c; size_t item, most; std::deque<std::vector<uint8_t>> in; } *QueueHandle_t;
typedef QueueHandle_t SemaphoreHandle_t;
#define pdTRUE 1
#define pdFALSE 0
#define pdPASS 1
#define pdFAIL 0
#define portMAX_DELAY 0xffffffffu
#define portTICK_PERIOD_MS 1
#define configTICK_RATE_HZ 1000
#define pdMS_TO_TICKS(ms) (ms)
#define tskIDLE_PRIORITY 0
#define tskNO_AFFINITY 0x7fffffff
struct BB_TaskOver {};
inline TaskHandle_t &bb_task() { static thread_local TaskHandle_t t = nullptr; if (!t) t = new BB_Task; return t; }
inline BaseType_t xTaskCreatePinnedToCore(TaskFunction_t fn, const char *, uint32_t, void *with, UBaseType_t, TaskHandle_t *out, BaseType_t) {
  auto *t = new BB_Task;
  if (out) *out = t;
  std::thread([=] { bb_task() = t; try { fn(with); } catch (const BB_TaskOver &) {} }).detach();
  return pdPASS;
}
inline BaseType_t xTaskCreate(TaskFunction_t fn, const char *name, uint32_t stack, void *with, UBaseType_t p, TaskHandle_t *out) { return xTaskCreatePinnedToCore(fn, name, stack, with, p, out, 0); }
/** A task can end itself. Ending another one isn't possible here. */
inline void vTaskDelete(TaskHandle_t t) { if (!t || t == bb_task()) throw BB_TaskOver{}; }
inline TickType_t xTaskGetTickCount() { return (TickType_t)millis(); }
inline void vTaskDelayUntil(TickType_t *last, TickType_t gap) { *last += gap; int32_t left = (int32_t)(*last - xTaskGetTickCount()); if (left > 0) delay((uint32_t)left); }
inline TaskHandle_t xTaskGetCurrentTaskHandle() { return bb_task(); }
inline BaseType_t xPortGetCoreID() { return 1; }
#define taskYIELD() delay(0)
template <class F> bool bb_wait(std::unique_lock<std::mutex> &hold, std::condition_variable &c, TickType_t ticks, F ready) { if (ticks == portMAX_DELAY) { c.wait(hold, ready); return true; } return c.wait_for(hold, std::chrono::milliseconds(ticks), ready); }
inline BaseType_t xTaskNotifyGive(TaskHandle_t t) { { std::lock_guard<std::mutex> h(t->m); t->told++; } t->c.notify_all(); return pdPASS; }
inline uint32_t ulTaskNotifyTake(BaseType_t clear, TickType_t ticks) { auto *t = bb_task(); std::unique_lock<std::mutex> h(t->m); if (!bb_wait(h, t->c, ticks, [&] { return t->told > 0; })) return 0; uint32_t v = t->told; t->told = clear ? 0 : v - 1; return v; }
inline QueueHandle_t xQueueCreate(UBaseType_t most, UBaseType_t item) { auto *q = new BB_Queue; q->most = most; q->item = item; return q; }
inline BaseType_t xQueueSend(QueueHandle_t q, const void *d, TickType_t ticks) { { std::unique_lock<std::mutex> h(q->m); if (!bb_wait(h, q->c, ticks, [&] { return q->in.size() < q->most; })) return pdFAIL; q->in.emplace_back((const uint8_t *)d, (const uint8_t *)d + (d ? q->item : 0)); } q->c.notify_all(); return pdPASS; }
#define xQueueSendToBack xQueueSend
#define xQueueSendFromISR(q, d, woke) xQueueSend(q, d, 0)
inline BaseType_t xQueueReceive(QueueHandle_t q, void *d, TickType_t ticks) { { std::unique_lock<std::mutex> h(q->m); if (!bb_wait(h, q->c, ticks, [&] { return !q->in.empty(); })) return pdFAIL; if (d) memcpy(d, q->in.front().data(), q->in.front().size()); q->in.pop_front(); } q->c.notify_all(); return pdPASS; }
inline UBaseType_t uxQueueMessagesWaiting(QueueHandle_t q) { std::lock_guard<std::mutex> h(q->m); return (UBaseType_t)q->in.size(); }
inline SemaphoreHandle_t xSemaphoreCreateBinary() { return xQueueCreate(1, 0); }
inline BaseType_t xSemaphoreGive(SemaphoreHandle_t s) { return xQueueSend(s, nullptr, 0); }
inline BaseType_t xSemaphoreTake(SemaphoreHandle_t s, TickType_t ticks) { return xQueueReceive(s, nullptr, ticks); }
#define xSemaphoreGiveFromISR(s, woke) xSemaphoreGive(s)
inline SemaphoreHandle_t xSemaphoreCreateMutex() { auto s = xSemaphoreCreateBinary(); xSemaphoreGive(s); return s; }
inline void vSemaphoreDelete(SemaphoreHandle_t s) { delete s; }
#endif
