#pragma once
#include <stdint.h>
#include <string.h>

inline uint32_t fingerprint(const uint8_t *data, size_t length) {
  uint32_t hash=2166136261u;
  for (size_t i=0;i<length;++i) hash=(hash^data[i])*16777619u;
  return hash;
}

struct IconTransfer {
  uint8_t bytes[3200];
  int slot=-1, next=0;
  bool legacy=false;

  bool append(const uint8_t *packet,size_t length) {
    if (length!=19 && length!=20 && length!=7) return false;
    const int id=packet[1], start=packet[2];
    const bool old=length==19;
    const int count=old ? 1 : packet[3];
    if (!count || start+count>200) return false;
    if (!start) { slot=id; next=0; legacy=old; }
    if (slot!=id || next!=start || legacy!=old) return false;
    auto out=bytes+16*start;
    if (length==7) {
      // Four packed palette indices occupy three bytes.
      for (int i=0;i<16*count;i++) out[i]=packet[4+i%3];
    } else {
      for (int i=0;i<count;i++) memcpy(out+16*i,packet+(old?3:4),16);
    }
    next+=count;
    return true;
  }

  bool commit(int id,uint8_t *dest,const uint32_t *expected) {
    if (slot!=id || next!=200 || legacy!=(expected==nullptr)) return false;
    slot=-1;
    if (expected && fingerprint(bytes,sizeof bytes)!=*expected) return false;
    memcpy(dest,bytes,sizeof bytes);
    return true;
  }
};
