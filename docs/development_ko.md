[English](development.md) · **한국어**

# 개발 가이드

[Manager](../custom-control-deck-manager/)에서 Electron Main은 파일·권한·운영체제 제어를 맡고 React 화면은 편집과 USB·BLE 동기화를 담당한다. [펌웨어](firmware_ko.md)는 버튼을 그리고 터치 결과를 보낸다. 두 프로젝트의 모델 목록은 [장치 프로필](hardware_ko.md)에서 생성한다.

## Manager 화면과 상태

[main.tsx](../custom-control-deck-manager/src/frontend/main.tsx)가 저장된 언어를 읽고 DI 초기화 후 React의 Deck을 표시한다. 언어가 없거나 유효하지 않으면 공통 기본값인 영어(en)를 사용한다. 초기화에 실패하면 편집기를 시작하지 않는다. pagehide와 HMR에서는 React 트리와 DI 자원을 해제한다.

### 상태 소유자

| 컴포넌트 | 상태와 초기값 | 갱신과 표시 |
|---|---|---|
| [Deck](../custom-control-deck-manager/src/frontend/scenes/deck.tsx) | tab은 edit, id는 1, buttons는 빈 배열, changes는 빈 Map | /deck과 개별 /icon을 읽고 화면 미리보기를 채운다. 편집과 드래그는 changes에 반영한다. |
| Deck | pageCount와 savedPages는 1 | deckPages를 모델과 기기의 슬롯 한도에 맞춰 제한한다. 배치는 모델별 방향 프로필에서 읽는다. |
| Deck | model은 deckModel에서 복원하며 없으면 미선택 | [모델 목록](../custom-control-deck-manager/src/frontend/utils/models.ts)에서 선택한 해상도로 버튼을 미리 본다. 미선택 시 첫 모델의 크기를 사용하고 연결을 막는다. |
| [Panel](../custom-control-deck-manager/src/frontend/scenes/panel.tsx) | state는 off, radio는 null, auto는 저장값이 off가 아니면 켜짐 | 왼쪽 연결 영역에서 검색과 연결을 시작한다. 연결 상태 on과 버튼 동기화 완료를 구분한다. |
| Panel | mode는 기본 PC 상태, seconds는 15, brightness는 100, sensitivity는 3 | 저장값에서 시작한다. 화면 설정의 미리보기 값을 편집하고 화면 설정 적용으로 확정한다. |
| Panel | status는 기본 CPU와 RAM, 갱신 간격 2초 | [StatusEditor](../custom-control-deck-manager/src/frontend/scenes/statusEditor.tsx)에서 편집한다. 수신 값은 Deck의 readings에도 반영해 정보 표시 칸을 갱신한다. |

### 편집과 동기화

- [공유 버튼 규칙](../custom-control-deck-manager/src/shared/deck.ts)이 페이지 상한을 계산한다. [모델 프로필](../custom-control-deck-manager/src/shared/modelProfiles.ts)은 펌웨어에서 node scripts/profiles.mjs로 생성한다.
- 저장한 버튼과 배치만 Panel의 동기화 대상이다. 미저장 편집은 미리보기에 남고 실행을 잠근다. [PluginEditor](../custom-control-deck-manager/src/frontend/scenes/pluginEditor.tsx)의 플러그인 관리와 [SDK 설정](pluginSdk_ko.md)은 별도 저장이다.
- [radio.ts](../custom-control-deck-manager/src/frontend/utils/radio.ts)의 Radio와 SerialLink는 ButtonSync를 공유한다. 모델 확인 후 배치와 슬롯을 전송하고 matches로 현재 구성을 확인한다. Panel의 효과가 교체될 때 타이머를 해제하고 이전 연결의 늦은 응답을 걸러낸다.
- [언어](../custom-control-deck-manager/src/shared/language.ts)는 [영어 원문 목록](../custom-control-deck-manager/src/shared/locales/en.ts)의 문구를 키로 사용한다. [한국어 번역](../custom-control-deck-manager/src/shared/locales/ko.ts)은 Message 타입으로 키를 검사한다. 번역이 없으면 영어 원문을 표시한다. 파일명과 사용자 정의 플러그인 이름은 번역 키로 쓰지 않는다.

## Manager 백엔드

Electron Main의 [진입점](../custom-control-deck-manager/src/backend/index.ts)과 [DI](../custom-control-deck-manager/src/backend/core/di.ts)가 창, IPC 통신, 버튼 저장소, 플러그인과 모니터 서비스를 구성한다. 공유 경로마다 DI 안에서 Bridge를 등록한다. 파일 경로는 아래 표에서 src/backend 기준이다.

| 요청 | 구현 | 책임 |
|---|---|---|
| /deck, /icon, /pick, /save, /run | usecases/deck.usecase.ts | 등록 목록, 대상 선택, 일괄 저장, 버튼 실행 |
| /plugins | services/plugin.service.ts, services/pluginRuntime.ts | [SDK](pluginSdk_ko.md) 설치, 설정과 권한 관리, 워커 실행 |
| /metrics | services/monitor.service.ts, services/sensors.ts | 요청한 PC 지표를 읽고 DI에서 페어링·검색 상태를 합친다. |
| /bluetooth, /cancel, /pin, /restore-device, /remember-ble | core/window.service.ts, core/bluetoothSearch.ts | 기기 선택·복원과 페어링 |
| /remember-port, /open-serial, /exchange-serial | core/window.service.ts, services/windowsSerial.ts | USB 식별 정보 저장, Windows 대체 포트 열기와 프레임 교환 |
| /language | core/window.service.ts | 메뉴와 트레이 언어 변경 |

### 버튼 하나의 수명

1. [DeckUsecase](../custom-control-deck-manager/src/backend/usecases/deck.usecase.ts)는 슬롯 번호를 검사하고 TargetService로 파일 선택 창을 연다. 선택한 경로를 Main의 pending에 보관하고 화면에는 파일명, 임시 토큰과 가능한 경우 아이콘을 반환한다.
2. 저장 시 등록 유형, 슬롯, 토큰 또는 이동 원본을 확인한다. [DeckRepository](../custom-control-deck-manager/src/backend/repository/deck.repository.ts)가 버튼 설정을 관리한다. 배치와 화면 설정은 [프런트엔드](#manager-화면과-상태)가 따로 관리한다.
3. 실행할 때 저장된 대상과 기능을 사용한다. OS별 처리는 services/target.service.ts, macControl.ts, pcLevel.ts, wirelessControl.ts에서 확인한다. 장치가 보내는 버튼 번호만으로 임의 경로나 명령을 설정할 수 없다.

## Electron IPC

[공유 경로 목록](../custom-control-deck-manager/src/shared/ipcRoutes.manifest.ts)의 path, method, channel이 각각 화면 경로, preload 메서드, Electron 채널을 정한다. [Main DI](../custom-control-deck-manager/src/backend/core/di.ts)가 경로별 handle 함수를 등록한다. 실제 담당 서비스는 [백엔드 표](#manager-백엔드)에 정리했다.

### 요청 처리

1. [IPC 통신](../custom-control-deck-manager/src/backend/communications/ipc/createIpc.ts)은 요청을 보낸 창, 메인 프레임과 로컬 페이지를 확인한다. 등록되지 않은 경로와 잘못된 인자는 거부한다.
2. [공유 계약](../custom-control-deck-manager/src/shared/ipc.contract.ts)은 JSON으로 표현 가능한 값만 허용한다. 유한한 숫자, 문자열, boolean, null, 배열과 일반 객체를 허용하며 순환 참조와 64 KiB를 넘는 값을 거부한다.
3. Bridge에서 해당 업무로 전달한다. 슬롯 번호나 플러그인 형식 등의 검증은 각 업무 코드에서 수행한다. 성공은 `{ ok: true, value }`, 실패는 `{ ok: false, error: 'IPC_REQUEST_FAILED' }` 형식이다.

종료 시 신규 호출을 막고 진행 중인 요청의 완료를 기다린다. Renderer에서 작업 대기를 취소해도 Main의 저장이나 PC 제어가 취소되지는 않는다.

[화면 API](../custom-control-deck-manager/src/frontend/apis/ipc.api.ts)는 [preload](../custom-control-deck-manager/src/preload/index.ts)를 통해 등록된 메서드만 호출한다. 경로를 변경할 때는 경로 목록, Main 등록, preload, 호출부를 함께 확인한다. `api.get(path, signal, payload)`의 두 번째 인자는 선택적인 AbortSignal이다.

### 이미지 저장과 전송

`/deck`에는 사용자 이미지 유무만 포함한다. `/icon`에 슬롯 번호를 보내면 기본 앱 아이콘, `{ id }`를 보내면 저장된 사용자 이미지를 읽는다. `{ id, image }`로 64×64 PNG를 한 장씩 임시 등록하고 반환된 토큰을 `/save`의 변경 목록에 넣는다. 전체 저장이 성공해야 버튼 설정과 이미지가 함께 교체된다. 전송할 때 투명 영역에 테마 배경을 합성하고 [펌웨어 아이콘 형식](firmware_ko.md#버튼-아이콘)으로 변환한다.

## 소스 관리

- 업무 코드와 DI는 src 아래에서 변경한다. 외부 입력을 검증하고 비밀번호나 내부 경로를 IPC 오류에 노출하지 않는다.
- `.composer/state.json`과 진단 파일, 생성기의 기준값과 검증 스크립트는 기능 추가를 위해 덮어쓰지 않는다. 기존 관리 명령은 유지하고 의존성 변경 시 npm으로 잠금 파일을 갱신한다.
- 실제 환경 설정은 커밋하지 않는다. 공개 양식에는 `.env.example`을 사용한다. dist, release, node_modules, .pio는 생성물이다.

## 개발과 검증

사용자 설정이 없는 별도 테스트 계정과 임시 사본에서 [Manager 설치 절차](manager_ko.md#설치와-실행)로 의존성과 Electron을 준비한다.

```sh
npm run check
npm test
npm run build
npm start
```

타입 검사, 테스트, 빌드 오류가 없어야 한다. 프런트엔드만 검사할 때는 `npm run check:frontend`, `npm run test:frontend`, `npm run build:frontend`를 사용한다.

1. 새 프로필에서 화면과 트레이가 영어로 표시되는지 확인한다. Settings → Language에서 한국어를 선택한 뒤 완전히 종료하고 다시 열어 선택이 유지되는지 확인한다.
2. 모델별로 허용된 마지막 페이지의 마지막 버튼을 등록하고 재시작한다. 방향을 변경해 번호가 유지되는지, 페이지를 줄였다가 복원해도 등록 정보가 남는지 확인한다.
3. USB와 BLE 각각에서 단색·사진형 아이콘, 정보 칸과 슬라이더를 섞어 등록한다. 변경 없는 반복 동기화, 일부 버튼 교체와 절전 복귀 후 표시 및 실행 대상이 맞는지 확인한다. 모델 불일치, 초기 동기화, 자동 재연결과 수동 해제를 확인한다. 네 방향에서 스와이프 중 앱이 실행되지 않고 표시 막대가 버튼과 겹치지 않아야 한다.
4. 플러그인 초기 목록이 비어 있는지 확인한다. 예제를 가져온 뒤 테스트 장면이나 음성 채널에서만 실행한다. 사용 중인 플러그인은 버튼에서 해제하고 저장한 뒤 삭제한다.

### 배포 파일 만들기

Manager 폴더에서 아래 명령을 실행한다. 결과는 `release/`에 생성된다.

| 명령 | 배포 대상 |
| --- | --- |
| `npm run build:dmg` | macOS DMG |
| `npm run build:exe` | Windows NSIS 설치 파일 |
| `npm run build:linux` | Linux AppImage 두 개(x64, ARM64) |
| `npm run build:desktop` | macOS, Windows, Linux 전체 |

Linux만 필요하면 `build:linux`를 사용한다. 전체 빌드는 macOS 패키징이 가능한 환경에서 실행한다. 각 대상의 빌드 환경과 서명, 실행 검증은 별도로 준비한다. Material Icons Round를 재배포할 때 [Apache 2.0 고지](../custom-control-deck-manager/MATERIAL-LICENSE.txt)를 포함한다.


### 기능별 확인

- IPC는 Manager에서 `node --test test/backend/ipc.test.ts test/frontend/ipc.test.ts`로 허용된 호출, 발신자 검증, 중단 및 오류 처리를 확인한다.
- 사용자 아이콘은 투명 PNG와 가로 사진을 여러 칸에 지정하고 다른 페이지로 이동한 뒤 저장한다. 재시작 후 유지되는지, 기본 아이콘 복원과 전체 취소가 의도대로 동작하는지 확인한다.
- 창을 닫아도 트레이에서 연결을 유지하고 완전히 종료하면 포트가 해제되어야 한다.
- 펌웨어 검사는 [장치 프로필 검증](hardware_ko.md#검증), 플러그인은 [SDK 검증](pluginSdk_ko.md#검증-순서)을 따른다.

## 버전별 배포 파일 보관

저장소 루트에서 Node.js 24.22.1 이상으로 실행한다. 빌드나 GitHub 업로드는 수행하지 않는다.

```sh
node scripts/archive.mjs
```

- `node scripts/archive.mjs manager`는 설치 파일 이름에서 버전을 읽어 `releases/manager/v<버전>/`에 복사한다. 실행 폴더, 디버그 로그와 blockmap은 제외한다.
- `node scripts/archive.mjs firmware`는 빌드가 있는 모델만 대상으로 앱의 모델·버전을 검사하고 `releases/firmware/v<버전>/<환경>/`에 .ccd와 각 .bin, 라이선스를 보관한다. Manager에서 초기 설치·복구 시 .ccd를 선택한다. .ccd 전체를 직접 플래시에 기록하면 안 된다.
- 각 폴더의 `SHA256SUMS.txt`로 파일을 확인한다. 동일한 파일은 건너뛰며 다른 플랫폼을 나중에 추가할 수 있다. 같은 이름의 파일 내용이 달라지면 중단한다. 새 배포본은 버전을 올려 다시 빌드한다. 원본과 GitHub 릴리스는 유지되며 루트 releases 폴더는 Git 추적 대상에서 제외한다.
