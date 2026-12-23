#include <cassert>
#include <cstdint>
#include "../src/layout.h"

int main() {
  assert(!openLevel(0,800) && openLevel(1,0) && openLevel(2,0));
  assert(!openLevel(3,479) && openLevel(4,480));
  const LevelTrack tracks[]={{320,240},{240,320},{480,320},{320,480}};
  for (auto t:tracks) {
    assert(!t.hit(t.width-24,24));
    assert(t.hit(t.left()-15,t.bottom()) && t.hit(t.right()+12,t.top()));
    for (int light=0;light<=1;light++) {
      assert(t.percent(0,light)==100 && t.percent(t.height,light)==(light?5:0));
      for (int v=light?5:0;v<=100;v++) assert(t.percent(t.position(v,light),light)==v);
    }
  }
  TapGuard tap;
  tap.sample(10,0,0,true);
  assert(!tap.canTap());
  tap.sample(52,3,-3,true);
  assert(tap.canTap() && !tap.released(151) && tap.released(152));
  tap.sample(95,8,8,true);
  tap.sample(140,0,0,true);
  assert(!tap.canTap());

  tap=TapGuard{};
  tap.sample(100,0,0,true);
  tap.sample(145,1,0,false);
  tap.sample(190,0,0,true);
  assert(!tap.canTap());

  tap=TapGuard{};
  tap.cancel(200);
  tap.sample(245,0,0,true);
  tap.sample(290,0,0,true);
  assert(!tap.canTap());
  tap.cancel(370);
  assert(!tap.released(450) && tap.released(470));

  for (uint8_t flags=0;flags<8;flags++) {
    Layout layout{flags};
    int dx=layout.vertical()?0:-60, dy=layout.vertical()?-60:0;
    tap=TapGuard{};
    tap.sample(500,0,0,true);
    tap.cancel(550);
    tap.sample(600,dx,dy,true);
    assert(!tap.canTap() && layout.swipe(dx,dy)==1);
    assert(layout.swipe(-dx,-dy)==-1 && !layout.swipe(dy,dx));
  }

  tap=TapGuard{};
  tap.sample(UINT32_MAX-70,0,0,true);
  tap.sample(UINT32_MAX-30,1,1,true);
  assert(tap.canTap() && !tap.released(20) && tap.released(70));
}
