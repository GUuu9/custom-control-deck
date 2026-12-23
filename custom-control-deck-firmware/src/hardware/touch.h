#pragma once

enum class TouchState { released, point, unstable };

inline bool rotateTouch(uint16_t &x,uint16_t &y,uint8_t rotation,int width,int height) {
  if (x>=width || y>=height) return false;
  uint16_t u=x,v=y;
  switch (rotation) {
    case 1: x=v; y=width-1-u; break;
    case 2: x=width-1-u; y=height-1-v; break;
    case 3: x=height-1-v; y=u; break;
  }
  return true;
}
