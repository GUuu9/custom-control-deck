#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// One page is guaranteed at link time. Optional pages compete with BLE and
// both clock font buffers, so allocate them only after driver initialization.
template<int Base,int Limit,int Bytes>
struct IconStorage {
  uint8_t first[Base][Bytes]{};
  uint8_t *slots[Limit]{};
  int available=Base;

  template<typename Allocate>
  void begin(Allocate allocate) {
    for (int i=0;i<Base;i++) slots[i]=first[i];
    while (available<Limit) {
      auto block=allocate(Bytes);
      if (!block) break;
      slots[available++]=block;
    }
  }
  uint8_t *operator[](int id) { return slots[id]; }
  void clear() {
    for (int i=0;i<available;i++) memset(slots[i],0,Bytes);
  }
};
