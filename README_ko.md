[English](README.md) · **한국어**

# Custom Control Deck

[판매 금지 약관](LICENSE) · 누구나 코드를 가져와 다른 프로젝트를 개발하거나 수정하고, 약관과 고지를 포함해 소스와 빌드 결과물을 무료로 공유할 수 있습니다. 판매, 유료 접근 제공, 펌웨어 설치 기기 등 유료 제품에 포함하는 행위는 금지됩니다.

ESP32 터치 화면을 macOS와 Windows의 단축 버튼 패널로 사용하는 프로젝트입니다. 화면에 앱과 파일을 배치하고, 음량이나 밝기를 조절하고, 남는 칸에 시계와 PC 상태를 표시할 수 있습니다. 사용하지 않을 때는 시계·상태판·사진 화면으로 전환됩니다.

Manager가 버튼 구성과 아이콘을 보내고, 보드는 터치한 버튼 번호를 돌려줍니다. 앱 실행, 단축키, 플러그인은 PC에서 처리하므로 **Manager를 실행한 상태로 유지하세요.** 창을 닫아도 트레이에서 계속 동작합니다.

## 첫 버튼 실행하기

1. **펌웨어 준비** · 데이터 전송용 USB 케이블로 보드를 연결합니다. 기존 펌웨어가 필요하면 먼저 백업합니다. 아래는 CrowPanel 2.8 예시입니다. 다른 모델은 두 명령의 환경 이름을 모두 바꾸세요.

   ```sh
   cd custom-control-deck-firmware
   pio run -e crowpanel28
   pio run -e crowpanel28 -t upload
   ```

   업로드는 기존 펌웨어를 교체합니다. 여러 보드가 연결돼 있으면 업로드 명령에 `--upload-port 포트명`을 추가하세요. 보정 표식이 나오면 순서대로 누르고 `Waiting for connection`이 표시될 때까지 기다립니다.

2. **Manager 실행** · Node.js 24.22.1 이상과 npm을 준비하고 상위 폴더에서 새 터미널을 엽니다. 보드 없이 편집기만 확인할 때는 여기서 시작하세요.

   ```sh
   cd custom-control-deck-manager
   npm ci
   npm run setup:electron
   npm run build
   npm start
   ```

   Manager의 기본 언어는 영어입니다. 아래 한국어 메뉴를 사용하려면 왼쪽 **Settings → Language → 한국어**를 선택하세요. 선택한 언어는 다음 실행에도 유지됩니다.

3. **기기 연결** · 왼쪽 아래에서 모델과 연결 방식을 선택합니다. USB는 시리얼 모니터를 닫고 해당 포트를 고릅니다. BLE는 목록에서 보드를 선택하고 OS 페어링과 보드의 6자리 기기 확인을 진행합니다. 동기화가 끝날 때까지 기다립니다.
4. **버튼 등록** · 버튼 편집에서 첫 칸을 선택한 뒤 앱 또는 파일 열기에서 계산기를 골라 **전체 저장**합니다. 보드에 아이콘이 나타나면 한 번 누르고 손을 떼세요. 대기 화면에서는 첫 터치로 화면을 깨운 뒤 다시 누릅니다.

버튼 편집에서 **아이콘 이미지 선택**을 누르면 원하는 사진이나 그림으로 바꿀 수 있습니다.

Linux용 Manager는 [x64와 ARM64 AppImage](docs/manager_ko.md#linux-appimage)로 패키징할 수 있습니다. Linux의 PC 제어와 키 입력은 아직 지원하지 않습니다.

## 문서

| 작업 | 문서 |
| --- | --- |
| USB·BLE 연결, 버튼 등록, 아이콘 변경, 화면 설정 | [Manager 사용법](docs/manager_ko.md) |
| 보드별 빌드·업로드, 터치 보정, 통신 규격 | [펌웨어](docs/firmware_ko.md) |
| ESP32와 LCD·터치 조합 추가, 모델 목록 갱신 | [장치 프로필 작성](docs/hardware_ko.md) |
| OBS·Discord 설치와 설정 | [플러그인 사용법](docs/manager_ko.md#앱-플러그인) |
| 새 기능, 설정 양식, 실시간 아이콘 구현 | [플러그인 SDK](docs/pluginSdk_ko.md) |
| Manager와 플러그인 번역 | [언어 추가](docs/languages_ko.md) |
| 소스 구조, 버튼 저장과 동기화, IPC, 검증 | [개발 가이드](docs/development_ko.md) |
| 배포 파일과 검증 범위 | [변경 이력](docs/update_ko.md) |
