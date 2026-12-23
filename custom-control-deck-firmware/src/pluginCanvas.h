#pragma once
#include <memory>
#include "iconTransfer.h"

// Four theme colors per pixel, four pixels per byte. Only allocate while in use.
struct PluginCanvas {
  static constexpr int bytes=160*120/4;
  std::unique_ptr<uint8_t[]> active, staging;
  uint8_t sequence=0, displayed=0;
  bool interactive=false, portrait=false, receiving=false;

  bool begin(uint8_t seq,bool delta) {
    receiving=false;
    if (delta && !active) return false;
    if (!staging) staging.reset(new(std::nothrow) uint8_t[bytes]);
    if (!staging) return false;
    if (delta) memcpy(staging.get(),active.get(),bytes);
    else memset(staging.get(),0,bytes);
    sequence=seq;
    receiving=true;
    return true;
  }

  void append(uint8_t seq,int part,const uint8_t *data) {
    if (receiving && seq==sequence && part>=0 && part<bytes/16)
      memcpy(staging.get()+part*16,data,16);
  }

  bool commit(uint8_t seq,uint32_t hash,uint8_t flags) {
    if (!receiving || seq!=sequence || flags>3) return false;
    receiving=false;
    if (fingerprint(staging.get(),bytes)!=hash) return false;
    active.swap(staging);
    displayed=seq;
    portrait=flags&1;
    interactive=flags&2;
    return true;
  }
};
