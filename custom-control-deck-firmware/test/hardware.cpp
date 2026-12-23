#include <cassert>
#include <cstdint>
#include "layout.h"
#include "hardware/touch.h"

int main() {
  for (int flags=0;flags<8;++flags) {
    Layout layout{uint8_t(flags)};
    auto profile=layout.profile();
    for (int multiple=0;multiple<2;multiple++) {
      const auto &g=layout.grid(multiple);
      assert(g.width*g.height==panelLong*panelShort);
      int right=g.width-(multiple && layout.vertical()?pageRail:0);
      int bottom=g.height-(multiple && !layout.vertical()?20:0);
      assert(g.left>=4 && g.left+g.cols*g.pitch-6<=right-4);
      assert(g.top>=4 && g.top+g.gridHeight<=bottom-4);
      if (multiple && layout.vertical()) {
        assert(g.left+g.cols*g.pitch-6<=g.width-pageRail);
        assert(g.slot(g.width-6,g.height/2)==-1);
        assert(layout.travel()==g.gridHeight+6);
      } else if (multiple) assert(g.top+g.gridHeight+20<=g.height);
      assert(g.side==profile.side && g.cols==profile.cols);
      for (int id=0;id<profile.count();++id) {
        int x=g.left+id%g.cols*g.pitch, y=g.top+id/g.cols*g.pitch;
        assert(g.slot(x,y)==id && g.slot(x+g.side-1,y+g.side-1)==id);
        assert(g.slot(x+g.side,y)==-1 && g.slot(x,y+g.side)==-1);
      }
    }
    const auto &g=layout.grid();
    for (int corner=0;corner<4;++corner) {
      uint16_t x=(corner&1)?panelShort-1:0, y=(corner&2)?panelLong-1:0;
      assert(rotateTouch(x,y,(flags+1)%4,panelShort,panelLong));
      assert((x==0 || x==g.width-1) && (y==0 || y==g.height-1));
      if (!corner) {
        assert(x==(((flags+1)%4>=2)?g.width-1:0));
        assert(y==(((flags+1)%4==1 || (flags+1)%4==2)?g.height-1:0));
      }
    }
  }
  uint16_t x=panelShort,y=0;
  assert(!rotateTouch(x,y,1,panelShort,panelLong));
}
