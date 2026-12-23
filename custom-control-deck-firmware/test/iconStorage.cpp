#include <cassert>
#include "iconStorage.h"

int main() {
  IconStorage<15,45,3200> icons;
  uint8_t extra[19][3200];
  int used=0;
  icons.begin([&](size_t bytes)->uint8_t* {
    assert(bytes==3200);
    return used<19?extra[used++]:nullptr;
  });
  assert(icons.available==34 && icons.available/15==2);
  for (int i=0;i<icons.available;i++) icons[i][3199]=i;
  for (int i=0;i<icons.available;i++) assert(icons[i][3199]==i);
  icons.clear();
  assert(!icons[33][3199]);
}
