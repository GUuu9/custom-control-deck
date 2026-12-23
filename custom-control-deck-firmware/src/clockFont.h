#pragma once
#include <memory>

// Two-bit coverage: ten clock digits, eleven small glyphs, then the colon.
constexpr int colonOffset=52*72*10+14*20*11;
constexpr int fontBytes=(colonOffset+24*72)/4;
constexpr int fontParts=(fontBytes+15)/16;
static_assert(fontBytes==10562 && fontParts==661,"Manager glyph layout");

struct ClockFont {
  std::unique_ptr<uint8_t[]> active, pending;
  int next=0;
  uint32_t hash=0;

  bool begin() {
    next=0;
    if (!pending) pending.reset(new(std::nothrow) uint8_t[fontBytes]);
    return bool(pending);
  }

  void append(int index,const uint8_t *data) {
    if (!pending || index!=next || index>=fontParts) return;
    int offset=index*16;
    memcpy(pending.get()+offset,data,std::min(16,fontBytes-offset));
    ++next;
  }

  int alpha(int index) const {
    return ((active[index/4]>>((index%4)*2))&3)*5;
  }
};
ClockFont clockFont;
