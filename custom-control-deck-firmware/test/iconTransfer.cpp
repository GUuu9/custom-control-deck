#include <cassert>
#include "iconTransfer.h"

int main() {
  IconTransfer rx;
  uint8_t dest[3200]={42}, expected[3200];
  uint8_t run[]={7,17,0,199,1,2,3};
  for (int i=0;i<3184;i++) expected[i]=1+i%3;
  memset(expected+3184,9,16);
  uint32_t hash=fingerprint(expected,sizeof expected), bad=hash+1;
  uint8_t last[20]={7,17,199,1};
  memset(last+4,9,16);
  assert(!rx.append(last,20));
  assert(rx.append(run,7));
  assert(!rx.commit(17,dest,&hash));
  last[3]=2;
  assert(!rx.append(last,20));
  last[3]=1;
  assert(rx.append(last,20));
  assert(!rx.commit(17,dest,&bad) && dest[0]==42);
  assert(rx.append(run,7) && rx.append(last,20));
  assert(!rx.commit(16,dest,&hash));
  assert(rx.commit(17,dest,&hash) && !memcmp(dest,expected,sizeof dest));
  assert(!rx.commit(17,dest,&hash));
  last[2]=0; last[3]=200;
  memset(expected,9,sizeof expected);
  hash=fingerprint(expected,sizeof expected);
  assert(rx.append(last,20) && rx.commit(17,dest,&hash));
  assert(!memcmp(dest,expected,sizeof dest));
  run[3]=0;
  assert(!rx.append(run,7) && !rx.append(run,6));
  uint8_t old[19]={7,0};
  for (int i=0;i<200;i++) { old[2]=i; assert(rx.append(old,19)); }
  assert(rx.commit(0,dest,nullptr) && !dest[0]);
}
