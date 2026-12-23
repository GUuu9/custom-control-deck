#pragma once
#include "dashboard.h"

// IDs 1..8 share the dashboard icon order. ID 9 is the local time.
uint8_t tile[capacity]{};
uint16_t readings[8]{}, tileAccent=0xffff;
bool charging=false;

uint16_t buttonInk() {
  int luma=2*(buttonColor>>11)+3*((buttonColor>>5)&63)+(buttonColor&31);
  return luma>141?0:0xffff;
}

uint16_t pressedColor(uint16_t rgb) {
  return blend565(9,buttonInk(),rgb);
}

void tileLine(int kind,int y,int side,uint16_t *line,const uint8_t *image=nullptr) {
  int center=side/2;
  y-=center;
  uint16_t ink=buttonInk();
  auto glyph=[&](int x,int row,int width,int offset,int scale,uint16_t color) {
    for (int i=0;i<width/scale;i++) {
      int index=offset+(row*width+i)*scale;
      int a=width!=38 && clockFont.active ? clockFont.alpha(index) :
        (index%2?art[index/2]&15:art[index/2]>>4);
      if (a) line[x+i]=blend565((a*32+7)/15,color,buttonColor);
    }
  };
  int icon=kind==9?9:kind==4 && charging?8:kind-1;
  if (y>=-36 && y<2) {
    if (!image) glyph(center-19,y+36,38,colonOffset+icon*1444,1,tileAccent);
    else {
      // Sample the 64px palette image in the 38px glyph area, keeping live values below.
      const uint8_t *row=image+128+((2*(y+36)+1)*32/38)*48;
      for (int x=0;x<38;x++) {
        const int sx=(2*x+1)*32/38;
        const uint8_t *group=row+(sx/4)*3;
        const uint32_t packed=(uint32_t(group[0])<<16)|(group[1]<<8)|group[2];
        const int index=(packed>>(18-6*(sx%4)))&63;
        line[center-19+x]=image[index*2]|(image[index*2+1]<<8);
      }
    }
  }
  if (kind==9) {
    y-=21;
    if (y < -12 || y>=12) return;
    int digits[]={hours/10,hours%10,minutes/10,minutes%10};
    for (int i=0;i<4;i++) glyph(center-38+17*i+(i>=2?8:0),y+12,52,digits[i]*52*72,3,ink);
    if (abs(abs(y)-5)<=1) std::fill_n(line+center-1,3,ink);
    return;
  }
  if (y<11 || y>=31) return;
  int raw=readings[kind-1];
  if (raw==65535) {
    if (y>=19 && y<23) for (int x : {-13,3}) std::fill_n(line+center+x,10,ink);
    return;
  }
  bool network=kind==5 || kind==6, mega=network && raw>=1000;
  int value=min(999,raw-(mega?1000:0));
  int x=center+7*(value>=100?2:value>=10?1:0);
  if (network || kind==8) {
    if (y>=14 && y<29) {
      int bits=marks[kind==8?11:mega?10:9][(y-14)/3];
      for (int i=0;i<3;i++) if (bits&(4>>i)) std::fill_n(line+x+2+3*i,3,ink);
    }
  } else glyph(x,y-11,14,37440+10*280,1,ink);
  do {
    x-=14;
    glyph(x,y-11,14,37440+value%10*280,1,ink);
    value/=10;
  } while (value);
}
