# 도서관 노트북 운영 — 노트북을 서버로 쓰는 구성

갱신일: 2026-11-10(공개 주소를 Cloudflare 터널에서 Tailscale Funnel로 변경). 학교 도서관 LED 전광판 한 대에 노트북 한 대를 연결해, **노트북이 서버(API·검수 작업자·DB)와 전광판 화면을 함께 맡는** 구성의 설치·운영 기준이다. 개발 PC에서 자동 시험과 2046×768 헤드리스 렌더링으로 확인했다. 실제 도서관 노트북·전광판·학교망에서 수행하는 현장 수락 시험(아래 7절)은 아직 하지 않았다.

## 1. 왜 노트북을 서버로 쓰는가

[전광판 노트북 문서](display-laptop.md)는 처음에 클라우드 서버를 권장했다. 다만 도서관 운영 조건에서는 노트북 하나로 운영하는 편이 더 단순하다.

| 조건 | 노트북 서버에 유리한 이유 |
| --- | --- |
| 전광판은 개관 시간에만 켠다 | 서비스가 필요한 시간이 노트북이 켜져 있는 시간과 같다. 전광판이 꺼지면 접수도 `DISPLAY_OFFLINE`으로 막힌다 |
| 표시를 시작한 글은 최대 1시간, 완료 구름은 최근 30개까지만 남는다 | 서버·화면 캐시 모두 장기 보관용 원문을 두지 않는다. 운영자 계정·장치 등록·접수 기록은 별도로 유지한다 |
| 직원은 켜기/끄기만 한다 | 아이콘 두 개로 끝난다. 클라우드 콘솔이나 월 서버 비용이 없다 |

**전제 조건:** 아래 조건을 충족하지 못하면 클라우드 구성으로 돌아간다.

- **학생 휴대폰이 노트북에 닿는 고정 HTTPS 주소.** Windows에 설치한 **Tailscale Funnel**을 쓴다. 무료이고 도메인 구매가 필요 없으며, `https://<노트북 이름>.<tailnet>.ts.net` 주소와 인증서를 Tailscale이 발급·갱신한다. 노트북에서 바깥쪽으로 나가는 연결만 사용하고, 학교망에 들어오는 포트는 열지 않는다.
  - `localhost`나 교내 사설 IP는 LTE 휴대폰이 접속할 수 없고, 학교 Wi-Fi는 보통 기기끼리 통신을 막는다. 사설 IP는 바뀌기도 하고 HTTPS를 쓸 수 없어서 운영 모드 서버가 시작을 거부한다.
  - 주소가 매번 바뀌는 임시 터널은 재시작할 때마다 QR과 장치 등록이 깨지므로 쓰지 않는다.
  - 도메인을 따로 사게 되면 그 주소를 `MOODWALL_PUBLIC_ORIGIN`에 넣고 Tailscale 대신 다른 터널을 써도 된다. 런처는 `.ts.net` 주소일 때만 Tailscale을 검사한다.
- **학교망 확인.** 학교 Wi-Fi에서 Tailscale 연결과 Gemini API(`generativelanguage.googleapis.com`)가 막히지 않는지 현장에서 확인한다(7절). 몇 시간마다 다시 로그인을 요구하는 Wi-Fi라면 유선 LAN을 쓴다.
- **노트북 사양.** RAM 8GB 이상이 필요하고, 감정 모델(`compose.gemini-emotion.yaml`)을 쓴다면 16GB를 권장한다. Docker Desktop(WSL2·가상화)을 설치할 관리자 권한이 처음 1회 필요하다.
- **복원 솔루션(재부팅 시 초기화) 없음.** 재부팅할 때마다 프로필과 DB가 지워지면 매일 장치를 다시 등록해야 한다.

## 2. 전광판 사양과 화면 반영

| 항목 | 값 |
| --- | --- |
| 해상도 | 2046 × 768 (2.664:1) |
| 실물 | 8000 × 3000 mm |
| 픽셀 피치 | 약 3.9 mm (P4급) |

- **화면 틀:** 2:1~3:1 비율의 화면은 빈 띠 없이 꽉 채운다. 기존에는 3:1로 고정되어 위아래에 43px씩 빈 띠가 생겼다. 1u는 화면 폭의 1%로, 이 전광판에서는 약 20.5px이다.
- **글자:** 뜻을 전하는 글자는 최소 1u(약 20px, 실물 약 8cm)로 맞췄다. 기존에는 0.7~0.875u(14~18px)였는데, LED에서는 한글 획이 뭉개진다.
- **QR:** 참여 주소는 약 400자이고 QR 15버전(81칸, 여백 포함)이 된다. 칸 하나가 정수 배의 실제 픽셀에 찍히도록 그린다([LedQr.jsx](../frontend/src/display/LedQr.jsx)).
  - 메인 QR과 15초 화면 QR 모두 칸당 3px이다. 실물로 칸 약 1.2cm, QR 약 95cm다.
  - 기존 15초 화면 QR은 칸당 1.16px이라 LED에서 읽히지 않았다.
- **Windows 설정:** 디스플레이 배율은 100%를 권장한다. 다른 배율에서도 정수 배를 계산하지만, 100%가 가장 선명하다.
- **동작 고정:** Windows "애니메이션 효과" 설정과 관계없이 구름이 움직인다. 공용 전광판에서는 노트북의 설정이 관람자의 선호를 뜻하지 않기 때문이다.
- **움직이는 구름 수:** 완료된 구름 중 아직 만료되지 않은 최근 30개만 남긴다. 제목의 개수와 무드 예보도 이 같은 목록으로 계산한다. 30개 제한은 서버·브라우저 캐시·[DisplayApp.jsx](../frontend/src/display/DisplayApp.jsx)에 함께 적용되므로 화면 상수만 바꾸어 정책을 변경하지 않는다.

## 3. 구성

```mermaid
flowchart LR
  Phone[학생 휴대폰 LTE·Wi-Fi] -->|https://…ts.net| Relay[Tailscale Funnel 중계]
  Relay -->|바깥쪽 연결, 암호화 유지| TS[Tailscale Windows 서비스]
  subgraph Laptop[도서관 노트북]
    TS -->|127.0.0.1:8000| API
    subgraph Docker
      API[api :8000] --> DB[(PostgreSQL)]
      Worker[검수 worker] --> DB
    end
    Browser[노트북 전용 브라우저] -->|같은 주소, 노트북 안에서 바로| TS
  end
  Worker -->|HTTPS| Gemini[Gemini API]
  Browser -->|HDMI| LED[LED 전광판 2046×768]
```

- TLS는 노트북의 Tailscale이 직접 푼다. 중계 서버는 암호화된 내용을 보지 못한다.
- 노트북 브라우저는 같은 주소를 쓰지만 노트북 안에서 바로 처리되므로 Funnel 대역폭을 쓰지 않는다.

**모든 곳에 주소 하나.** `.env`의 `MOODWALL_PUBLIC_ORIGIN`을 Funnel 주소로 둔다. QR, 운영자 화면, 전광판이 모두 이 주소를 쓴다.

- 노트북 브라우저도 `http://localhost:8000`이 아니라 이 주소로 연다. 서버는 모든 POST의 `Origin`이 이 값과 정확히 같아야 통과시킨다.
- 런처 설치 도구는 이 값을 `.env`에서 직접 읽고, 다르면 설치를 거부한다. `.ts.net` 주소면 Tailscale이 로그인되어 있는지, 이 노트북의 주소인지, Funnel이 `127.0.0.1:8000`으로 공개되어 있는지도 확인한다.
- 직원 설정 화면도 주소가 다르면 경고한다.

**검수 worker는 학교 DNS에 직접 묻는다.** `compose.library.yaml`의 worker에 `dns: [202.31.224.3, 202.31.240.2]`를 둔다.

- 이유: 이 노트북의 Windows는 응답하지 않는 Tailscale 어댑터의 IPv6 DNS(`fec0::…`)부터 묻는다. 그래서 캐시에 없는 주소를 찾는 데 12초가 걸리고, Docker는 4초 만에 포기한다. 이 설정이 없을 때는 한동안 조용하다가 들어온 첫 글의 검수 호출이 실패해 **준비 불가**(`PREPARATION_UNAVAILABLE`)로 끝났다(2026-12-09, 24건 중 10건).
- 학교가 DNS 서버를 바꾸거나 노트북을 다른 네트워크로 옮기면 모든 글이 **준비 불가**가 된다. `ipconfig /all`에서 이더넷의 DNS 서버를 확인해 `dns:` 값을 고치고 worker를 다시 만든다.
  ```powershell
  docker compose -f compose.yaml -f compose.frontend.yaml -f compose.claude.yaml -f compose.library.yaml up -d --no-build worker
  ```

## 4. 최초 1회 설치 (개발자 또는 관리자)

현장에서 순서대로 따라 할 체크리스트(사람·코딩 에이전트 겸용, 직원 안내 포함)는 [11.10 노트북 세팅](11.10-노트북-세팅.md)에 있다.

1. **노트북 확인:** 위 전제 조건, Edge 또는 Chrome, 전원 어댑터 상시 연결.
2. **Docker Desktop:** 설치 후 설정에서 *Start Docker Desktop when you sign in*을 켠다.
3. **저장소와 비밀값:** 저장소를 예를 들어 `C:\moodwall`에 받는다. 개발 PC의 `.env`를 복사하지 않는다. 그 파일에는 개발용 Gemini 키와 DB 비밀번호가 들어 있다.
   - 노트북에서 `python scripts/setup_gemini.py --start --create-operator --operator-name admin`을 실행한다([Gemini 실행 가이드](gemini-moderation-implementation.md)).
4. **Tailscale (한 번만 하면 이후 손댈 일이 없다):**
   1. [tailscale.com/download](https://tailscale.com/download)에서 Windows용을 설치하고 무료 계정으로 로그인한다. 계정 주인은 운영 책임자(담당 교수) 또는 인수인계할 수 있는 사람으로 정한다.
   2. 작업 표시줄의 Tailscale 아이콘 → Preferences → **Run unattended**를 켠다. 어느 Windows 계정으로 로그인하든, 로그인 전에도 연결된다.
   3. [관리 화면](https://login.tailscale.com/admin/machines)에서 이 노트북의 ⋯ 메뉴를 연다.
      - **Edit machine name**으로 `moodwall-library`처럼 바꾼다. 주소에 쓰이므로 나중에 바꾸면 QR 주소도 바뀐다.
      - **Disable key expiry**를 누른다. **빠뜨리면 180일 뒤 갑자기 공개 주소가 끊긴다.**
   4. 관리자 PowerShell에서 아래를 실행한다.
      ```powershell
      tailscale set --auto-update
      tailscale funnel --bg 8000
      tailscale funnel status
      ```
      처음에는 Funnel 사용 승인 링크가 나온다. 링크를 열어 승인하고 다시 실행한다. `--bg` 설정은 재부팅 뒤에도 유지된다. 마지막 줄에 나오는 `https://moodwall-library.<tailnet>.ts.net`이 공개 주소다. 처음 공개한 뒤 바깥에서 접속되기까지 최대 10분 정도 걸릴 수 있다.
   5. `.env`에 그 주소를 넣는다.
      ```
      MOODWALL_PUBLIC_ORIGIN=https://moodwall-library.<tailnet>.ts.net
      ```
5. **빌드와 실행:**
   ```powershell
   npm --prefix frontend ci; npm --prefix frontend run build
   docker compose -f compose.yaml -f compose.frontend.yaml -f compose.gemini.yaml -f compose.library.yaml up -d --build api worker
   ```
   LTE 휴대폰으로 `https://…ts.net/operator`가 열리고 로그인되면 공개 주소가 정상이다.
   감정 색 모델을 쓰면 `compose.library.yaml` 앞에 `-f compose.gemini-emotion.yaml`을 넣는다. 런처 설치 때도 `-ComposeFiles`에 같은 목록을 준다.
6. **Windows 설정** (직원 계정):
   - 전원 연결 시 절전 "안 함", 화면 끄기 "안 함"
   - 덮개를 닫을 때 "아무것도 안 함"
   - 화면 보호기 끄기, 알림은 방해 금지
   - Windows Update 사용 시간을 개관 시간으로 지정
   - `Win+P` → **두 번째 화면만**, 해상도 2046×768, 배율 100%
   - 화면이 보이는 동안에는 웹페이지도 Wake Lock으로 절전을 막는다. 다만 OS 설정이 먼저 맞아야 한다.
7. **아이콘 설치** (직원 Windows 계정에서):
   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\ops\display-launcher\Install.ps1" -ServerRoot "C:\moodwall" -AutoStart
   ```
   바탕화면에 **무드월 켜기**, **무드월 끄기**, **무드월 직원 설정·점검**이 생긴다. `-AutoStart`를 주면 Windows 로그인 직후 켜기가 자동으로 실행된다. 주소는 `.env`에서 읽는다. Tailscale 설정이 빠졌으면 무엇을 해야 하는지 알려 주며 설치를 거부한다.
8. **전광판 등록:**
   - **무드월 켜기**를 누른 뒤, 로고만 보이면 창을 `Alt+F4`로 닫는다.
   - **직원 설정·점검 → 등록·설정 열기**를 누른다.
   - 휴대폰에서 `https://…ts.net/operator`에 로그인해 등록 코드를 발급하고, 노트북에 입력한다.
   - 운영자 화면에서 **접수 재개·송출 재개**를 누른다.
   - 설정 창을 닫고 **무드월 켜기**를 다시 누른다.
   - 장치 등록은 전광판을 쓰는 동안 자동으로 연장된다. **180일 동안 한 번도 켜지 않았거나** 운영자가 장치를 해지했을 때만 같은 방법으로 다시 등록한다.

### LED 플레이어(NovaStar TU15Pro·ViPlex)로 송출하는 경우

HDMI 대신 TU15Pro 플레이어가 ViPlex Express의 **웹페이지** 위젯으로 `/display`를 여는 구성이다. 이때 노트북은 서버만 맡는다.

- **노트북은 서버만 켠다.** 런처를 `-LaptopDisplay Off`로 다시 설치한다. 그러면 **무드월 켜기**(로그인 시 자동 실행 포함)는 Docker·컨테이너·Tailscale 공개 주소까지만 확인하고 노트북에 전광판 창을 열지 않는다. 이후 **무드월 업데이트**도 이 선택을 유지한다.
  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\ops\display-launcher\Install.ps1" -ServerRoot "C:\moodwall" -AutoStart -LaptopDisplay Off
  ```
  전광판 등록은 한 번에 한 기기만 유지된다. 노트북 창을 등록하면 TU15Pro의 등록이 풀리고, 반대도 마찬가지다. 이 구성에서는 노트북의 **직원 설정·점검** 화면에 등록 코드를 넣지 않는다.
- **절전을 끈다.** 노트북에 전광판 창이 없으면 웹페이지의 Wake Lock도 없다. 전원 연결 시 절전을 "안 함"으로 두지 않으면 15분 뒤 서버가 잠든다. 화면 끄기는 상관없다.
  ```powershell
  powercfg /change standby-timeout-ac 0
  ```
  - 지금 도서관 서버는 노트북이 아니라 데스크톱이다. 데스크톱은 정전 뒤 전원이 다시 들어와도 저절로 켜지지 않는다. 바이오스(UEFI)의 "Restore on AC Power Loss"(제조사마다 이름이 다르다)를 "Power On"으로 두면 PC가 다시 켜진다. 그 뒤에는 자동 로그인과 **무드월 켜기** 자동 실행으로 서버까지 돌아온다.
  - 노트북으로 운영할 때는 전원에 연결해 둔다. 덮개를 닫아 둘 거라면 "덮개를 닫을 때"를 "아무것도 안 함"으로 둔다.
- **최초 1회 등록** (운영자 계정 필요):
  1. `https://…ts.net/operator`에서 **연결 코드 발급**을 누른다. 코드는 5분 동안 유효하다.
  2. ViPlex 웹페이지 주소를 `https://…ts.net/display/setup#code=<코드>`로 두고 TU15Pro에 게시한다. 플레이어가 페이지를 열면 자동으로 등록되고 `/display`로 넘어간다. `#` 뒤의 코드는 서버로 전송되지 않는다.
  3. 화면에 QR이 나오면 주소를 `https://…ts.net/display`로 바꾸고 다시 게시한다.
- **평소:** ViPlex에서 `https://…ts.net/display` 웹페이지로 스케줄을 만들고 **게시**만 누른다. 등록은 플레이어 브라우저의 쿠키에 남는다. 화면을 열 때마다 쿠키가 다시 발급되므로, 180일 이상 쓰지 않은 경우가 아니면 다시 등록할 필요가 없다.
- **다시 등록할 때:** 전광판에 로고와 하트만 있는 기본 배경이 계속 보이면 플레이어 등록이 풀린 것이다. 다른 기기를 등록했거나, 운영자가 해지했거나, 플레이어 저장소가 초기화된 경우다. 위의 최초 등록을 다시 한다.
- **아직 확인하지 않은 것:** ViPlex 재게시·플레이어 펌웨어 업데이트·플레이어 재부팅 뒤에도 쿠키가 남는지 현장에서 한 번 확인한다. 남지 않으면 게시할 때마다 등록이 필요하다.

## 5. 직원용 안내 (한 장)

> **출근할 때**
> 1. 노트북을 켜고 로그인합니다.
> 2. 1~3분 기다리면 전광판에 무드월이 나옵니다. 자동으로 안 나오면 바탕화면의 **무드월 켜기**를 두 번 누릅니다.
> 3. "무드월을 켜고 있어요" 화면이 나오면 그대로 기다립니다.
>
> **퇴근할 때**
> 1. 바탕화면의 **무드월 끄기**를 두 번 누릅니다. 전광판이 닫히고 "이제 노트북을 꺼도 괜찮아요"가 나옵니다.
> 2. 노트북을 끕니다.
>
> **이럴 때는**
> - "인터넷 주소 연결 프로그램(Tailscale)이 꺼져 있어요"가 나오면: 화면 오른쪽 아래 Tailscale 아이콘을 눌러 **Connect**를 누르고 **무드월 켜기**를 다시 누릅니다.
> - "무드월을 켜지 못했어요"가 나오면: 인터넷을 확인하고 노트북을 다시 시작한 뒤 **무드월 켜기**를 누릅니다. 그래도 안 되면 담당 선생님께 알립니다.
> - 전광판에 MOOD WALL 로고만 계속 보이면: **무드월 끄기** → **무드월 켜기**. 계속되면 담당 선생님께 알립니다(장치 등록 만료일 수 있음).
> - 이상한 글이 보이면: 담당 선생님께 알립니다. 운영자 화면에서 숨길 수 있습니다.
> - 브라우저 데이터 지우기, 다른 프로그램으로 화면 덮기는 하지 않습니다.

### 담당자 유지보수

| 항목 | 누가 | 주기 |
| --- | --- | --- |
| Tailscale 주소·인증서 갱신·재연결·업데이트 | 자동(4절 설정 뒤) | 없음 |
| Docker·DB·검수 작업자 시작 | 자동(**무드월 켜기**) | 없음 |
| 전광판 장치 재등록 | 담당자 | 보통 없음. 켤 때마다 자동 연장되고, 180일 넘게 안 켰거나 해지했을 때만(4절 8단계) |
| Gemini 키·결제 | 담당 교수 | 키를 바꿀 때만 |
| Tailscale 계정 인수인계 | 담당자 | 담당자가 바뀔 때. 계정이 바뀌면 주소가 바뀌어 `.env` 수정과 아이콘 재설치가 필요하다(화면 QR은 자동으로 바뀐다) |
| 코드 업데이트 | 담당자가 요청하면 직원 | `main`에 수정이 병합될 때마다 바탕화면 **무드월 업데이트** 한 번(아래) |

### 코드 업데이트 (`main` 병합 뒤)

`main`에 병합한 수정은 노트북이 받아 빌드해야 전광판에 반영된다. 매일 자동으로 받지는 않는다. 팀이 실수로 깨진 코드를 병합해도 다음 날 아침 전광판이 바로 망가지지 않게 하려는 것이다. 폐관 뒤나 이용자가 적은 시간에 진행한다.

**`0010_cloud_retention` 최초 적용:** 기존에 설치된 업데이트 아이콘만 실행하면 구버전 updater가 API를 켠 채 DB를 변경할 수 있다. 새 소스를 먼저 받은 뒤 [새 런처를 재설치하는 절차](../ops/display-launcher/README.md#0010_cloud_retention-최초-업그레이드)를 거쳐 아이콘을 실행하거나, 아래 수동 절차로 진행한다. 노트북 브라우저만 닫아서는 별도 전광판에서 들어오는 구버전 API 쓰기를 막을 수 없다.

**평소: 바탕화면 [무드월 업데이트] 한 번.** 묻는 창에서 "예"를 누르면 나머지는 자동이다. 보통 3~10분 걸린다. [Update-Moodwall.ps1](../ops/display-launcher/Update-Moodwall.ps1)이 하는 일은 다음과 같다.

1. 전광판 창을 닫는다.
2. 팀 저장소의 `main`을 받는다. 노트북이 `main`이 아니거나, 노트북에서 고친 파일이 있거나, 팀 저장소와 갈라져 있으면 아무것도 바꾸지 않고 멈춘다.
3. 바뀐 곳만 다시 만든다.
   - `frontend/`·`clients/`가 바뀌었으면 화면을 빌드한다.
   - `backend/`·`infra/`·`compose*.yaml`이 바뀌었으면 서버 이미지를 빌드하고, `api`·`worker`를 중지한 뒤 DB 마이그레이션(이미 적용된 것은 건너뜀)을 실행한다. 성공한 뒤에만 같은 버전의 서버를 다시 켠다.
   - `ops/display-launcher/`가 바뀌었으면 바탕화면 아이콘과 스크립트를 다시 설치한다. 최초 설치 때 고른 compose 파일과 자동 시작 설정은 그대로 둔다.
   - 마지막으로 빌드한 커밋을 `%LOCALAPPDATA%\Moodwall\DisplayLauncher\update-state.json`에 기록한다. 기록이 없거나 누가 손으로 받았으면 화면과 서버를 모두 다시 만든다.
4. 끝나면 **무드월 켜기**를 자동으로 실행한다.
5. 실패하면 이유를 창으로 알린다. DB 마이그레이션을 시도하기 전에 실패했으면 이전 버전으로 되돌리고 다시 빌드한다. 마이그레이션을 시도한 뒤 실패하면 서버를 멈춘 상태로 유지하며, 구버전으로 자동 롤백하지 않는다. 담당자가 오류를 해결한 뒤 같은 버전으로 다시 업데이트한다. 자세한 기록은 `%LOCALAPPDATA%\Moodwall\DisplayLauncher\Logs\update.log`에 남는다.

새 버전이 없으면 "이미 최신 버전이에요"라고 알리고 끝난다.

**처음 한 번만: 아이콘이 아직 없을 때.** 이 기능이 생기기 전에 설치한 노트북에는 아이콘이 없다. 저장소 폴더(예: `C:\moodwall`)의 PowerShell에 아래 한 줄을 붙여 넣는다. 받기, 화면·서버 전체 빌드, 아이콘 추가, 전광판 켜기까지 한 번에 된다.
```powershell
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw '새 소스를 받지 못했습니다.' }
powershell -NoProfile -ExecutionPolicy Bypass -File .\ops\display-launcher\Update-Moodwall.ps1 -Yes
```
그다음부터는 바탕화면 **무드월 업데이트**만 쓴다.

확인: 휴대폰으로 글을 하나 보내 15초 동안 표시된 뒤 구름으로 남는지 본다.

#### 수동 절차 (아이콘이 실패할 때)

아래는 아이콘이 하는 일을 손으로 하는 방법이다. **무드월 끄기**로 전광판을 끈 상태에서 진행한다.

1. 저장소 폴더(예: `C:\moodwall`)에서 PowerShell을 연다. 현장에서 고친 파일이 없는지 확인한다. 출력이 비어 있어야 한다(`frontend/dist`는 `.gitignore` 대상이라 나오지 않는다).
   ```powershell
   git status --short
   ```
2. 새 코드를 받는다. 무엇이 바뀌었는지도 확인한다.
   ```powershell
   git pull --ff-only origin main
   git diff --stat "HEAD@{1}" HEAD
   ```
3. 화면을 다시 빌드한다. 화면(`frontend/`·`clients/`)만 바뀐 업데이트는 이것으로 끝이다. `frontend/dist`가 컨테이너에 직접 연결돼 있으므로 서버를 다시 시작할 필요가 없다.
   ```powershell
   npm --prefix frontend ci; npm --prefix frontend run build
   ```
4. **`backend/`·`infra/`·`compose*.yaml`이 바뀐 경우** 서버를 다시 빌드한다. 최초 설치(4절 5단계)와 같은 compose 파일 목록을 쓴다. 감정 모델을 쓰면 `compose.library.yaml` 앞에 `-f compose.gemini-emotion.yaml`을 넣는다. 구버전 `api`·`worker`를 먼저 중지하고 DB 마이그레이션을 실행한다(이미 적용된 것은 건너뜀). 각 단계가 성공한 뒤에만 다음 단계를 진행하며, 마이그레이션 실패 시 서비스를 멈춘 상태로 유지한다.
   ```powershell
   $c = "-f","compose.yaml","-f","compose.frontend.yaml","-f","compose.gemini.yaml","-f","compose.library.yaml"
   docker compose @c build api worker migrate
   if ($LASTEXITCODE -ne 0) { throw '서버 빌드 실패' }
   docker compose @c stop --timeout 30 api worker
   if ($LASTEXITCODE -ne 0) { throw '구버전 서버 중지 실패: 마이그레이션을 진행하지 않습니다.' }
   docker compose @c run --rm migrate
   if ($LASTEXITCODE -ne 0) { throw 'DB 업데이트 실패: 서버를 멈춘 상태로 유지합니다.' }
   docker compose @c up -d --no-build api worker
   if ($LASTEXITCODE -ne 0) { throw '새 서버 시작 실패: 이전 버전으로 되돌리지 않습니다.' }
   ```
5. **무드월 켜기**를 누른다. 화면 HTML은 캐시하지 않으므로(`Cache-Control: no-store`) 새로 연 창은 새 코드를 쓴다. 이미 열려 있던 창은 끄고 다시 켠다.
6. 확인한다. 휴대폰으로 글을 하나 보내 15초 동안 표시된 뒤 구름으로 남는지 본다.

DB 마이그레이션을 시도한 뒤에는 성공 여부와 관계없이 이전 코드로 재기동하지 않는다. `0010_cloud_retention`은 이전 버전과 완료 순번 계약이 다르고, 최신 30개를 초과한 완료 본문을 삭제하므로 데이터 복원 없는 downgrade를 지원하지 않는다. 오류를 해결한 뒤 같은 버전으로 다시 배포한다. 화면만 바꾼 업데이트에서 문제가 생겼고 DB 마이그레이션을 시도하지 않았다면 이전 버전의 화면으로 되돌릴 수 있다.
```powershell
git checkout "HEAD@{1}"; npm --prefix frontend run build
```
되돌린 뒤 `main`으로 돌아가려면 `git checkout main`을 실행한다.

## 6. 자정·운영 시간

- **운영 시간:** 직원이 켜고 끄는 시간이 곧 운영 시간이다. 전광판이 꺼져 있으면 30초 안에 온라인 허가가 끝나고, 새 접수는 기존 `DISPLAY_OFFLINE`으로 거절된다. 폐관 뒤 글이 아무에게도 보이지 않고 사라지는 것은 의도한 동작이다. 요일·공휴일별 자동 일정은 없다.
- **글과 구름 퇴장:** 최초 표시 시작 승인 후 1시간 또는 31번째 완료 시 가장 먼저 완료된 글부터 서버 원문과 브라우저 캐시에서 제거한다. 글 없는 윤곽만 만료 시 약 0.9초, 개수 제한 시 약 1.2초 동안 사라지는 효과를 보여준다. 대기·재생 중 글은 30개 제한에 포함하지 않는다.
- **00시 초기화:** 노트북이 켜져 있으면 KST 자정에 화면의 남은 구름이 모두 지워진다. 1시간 이내 글도 해당하며, 기준은 서버 시각이다.
  - 브라우저 저장소도 함께 비운다. 꺼져 있었다면 다음 시작 때 전날 캐시를 먼저 지운다.
  - 서버는 자정 20초 전부터 새 접수와 재생 시작을 막고, 전날 글은 `DAY_ENDED`로 끝낸다.
  - 자동 시험: [playback-bubble-cache.test.mjs](../clients/display/playback-bubble-cache.test.mjs)의 "KST midnight clears every cloud…".

## 7. 현장 수락 시험 (미실행)

같은 노트북·케이블·전광판·학교망에서 실행하고 날짜와 확인자를 기록한다.

1. 휴대폰 LTE로 QR → 제출 → 15초 재생 → 구름까지 확인한다. QR은 3m, 6m, 10m 거리에서 각각 인식되는지 본다.
2. 출근 동작: 전원 → 로그인 → 자동 또는 **무드월 켜기** → 전광판 표시까지 걸린 시간.
3. **무드월 끄기** 뒤 학생 접수가 막히는지, 다음 날 **켜기** 뒤 전날 구름이 남지 않는지 확인한다.
4. 인터넷 10분 단절 뒤 자동 복구, Windows 재부팅 뒤 장치 등록 유지.
5. 6시간 연속 표시 중 발열과 끊김. 구름 30개를 채운 상태로 본다.
6. 학교 Wi-Fi에 연결한 휴대폰으로도 QR 접속이 되는지 확인한다. 웹필터가 `ts.net`이나 Gemini를 막을 수 있다. 403 차단 페이지가 오면 화면은 조용히 재시도한다.
7. 쉬는 시간처럼 수십 명이 동시에 QR을 찍는 상황에서 페이지가 늦게 열리지 않는지 본다. 무료 Funnel에는 공개되지 않은 대역폭 제한이 있다.

## 8. 남은 한계와 후속 제안

- **QR 밀도(백엔드):** 서명된 JWT ticket(약 340자) 때문에 QR이 15버전이다. ticket을 짧은 형식으로 바꾸면 7버전 안팎(45칸)이 되어 같은 크기에서 칸이 약 1.7배 커지고, 더 멀리서 인식된다.
- **IP 기준 한도:** Funnel 뒤에서는 모든 학생 요청이 노트북 내부 주소 하나로 보인다. 학생 입장 IP 한도(분당 600)를 학생 전체가 나눠 쓴다. 도서관 규모에서는 충분하지만, 보안 이벤트의 IP 정보는 의미가 없다.
- **재생 시간:** 대기량과 관계없이 15초 고정이다. 기존 `.env`의 `MOODWALL_PLAYBACK_MAX_SECONDS`·`MOODWALL_PLAYBACK_MIN_SECONDS`·`MOODWALL_PLAYBACK_RELAXED_BACKLOG` 값은 무시한다. 업데이트 전에 시작한 시도만 저장된 재생 시간을 유지한다.
- **구름과 제목 겹침:** 구름이 가운데 제목 뒤를 지나며 글자와 겹친다. 기존 시안의 동작이며 디자인 담당과 정할 사항이다.
