# MoodWall (무드월)

전주대학교 도서관 대형 LED 전광판(`2046×768`, NovaStar TU15Pro)과 연동되는 **실시간 익명 감정 공유 서비스**입니다.
학생이 전광판의 QR 코드를 스캔해 한 줄 메시지를 남기면, 비동기 검수·감정 분석을 거쳐 15초 단독 재생 후 전주대 실시간 날씨 하늘 위에 구름으로 떠다니며 당일 무드 예보를 구성합니다.

## 실제 구동 화면

<table>
  <tr>
    <td width="73%" valign="top">
      <img src="docs/assets/moodwall-display-preview.png" alt="MoodWall 2046x768 LED 전광판 실제 구동 화면" width="100%" />
      <br />
      <sub><strong>대형 LED 전광판 (<code>/display</code>, 2046×768)</strong> — 전주대 실시간 날씨 하늘, 제이제이 컬러 QR, 떠다니는 구름, 7개 감정 무드 예보</sub>
    </td>
    <td width="27%" valign="top">
      <img src="docs/assets/moodwall-student-preview.png" alt="MoodWall 학생 QR 제출 실제 구동 화면" width="100%" />
      <br />
      <sub><strong>학생 QR 제출 (<code>/student</code>)</strong> — 3D 제이제이 · 30자 익명 작성</sub>
    </td>
  </tr>
</table>

---

## 시스템 아키텍처 & 4인 팀 역할 분담

학부 연구생 4인 팀(2026.10 – 2026.12)으로 진행했으며, 협업 중 감정 분석 모델이 초기 SLM → Gemini → Claude Haiku로 교체되어도 API·프론트가 깨지지 않도록 **OpenAPI · JSON Schema 계약과 CI 검증(`docs/checks/verify_contracts.py`)**으로 경계를 분리했습니다.

```mermaid
flowchart LR
  subgraph CORE["시스템 핵심 · 백엔드 · DB · React 3앱 · 현장 운영 (임철건 주도)"]
    direction TB
    FE["React 19 3앱 통합<br/>/display 구름·날씨·QR · /student · /operator<br/>clients/display 재생 엔진·캐시"]
    API["FastAPI + PostgreSQL 17<br/>Alembic 10 마이그레이션 · 부분 인덱스<br/>SSE + 스냅샷 · 슬라이딩 인증 · ACK 캐시"]
    OPS["현장 배포 · 무중단 운영<br/>2046×768 NovaStar LED · Tailscale Funnel<br/>비개발자 원클릭 실행기 (ops/display-launcher/)"]
    FE <--> API
    API --- OPS
  end

  subgraph CONTRACT["계약 경계 (CI 검증)"]
    SCHEMA["OpenAPI 3.1<br/>JSON Schema<br/>verify_contracts.py"]
  end

  subgraph TEAM["팀원 분담 영역"]
    direction TB
    AI["감정 분석 AI 모델<br/>초기 SLM · Claude Haiku 교체<br/>어휘 사전 (lexicon-production.json)"]
    ART["3D 연출 · 초기 시안<br/>3D 제이제이 감정 배경·점프<br/>이스터에그 · 초기 디자인 시안"]
  end

  API <--> SCHEMA
  SCHEMA <--> AI
  FE <--> ART
```

| 구분 | 담당 범위 | 주요 경로 |
| --- | --- | --- |
| **백엔드 · DB · 계약** | FastAPI API, PostgreSQL 17 스키마·Alembic 10 마이그레이션, Procrastinate 비동기 큐, OpenAPI·JSON Schema 계약 CI, 실시간 날씨 API | `backend/app/`, `docs/checks/verify_contracts.py` |
| **React 3앱 핵심 · 재생 엔진** | 전광판 구름 레이아웃·모션, 전주대 날씨 하늘(`WeatherSky`), 제이제이 컬러 QR(`cute-qr`), 학생 하늘 UI, 운영자 화면, 저속망 복구 재생 컨트롤러 | `frontend/src/{display,student,operator}/`, `clients/display/` |
| **현장 배포 · 운영 자동화** | NovaStar TU15Pro 2046×768 LAN 송출, Tailscale Funnel 공개 주소, 비개발자 담당자 원클릭 실행기·업데이터 | `ops/display-launcher/`, `compose*.yaml` |
| **팀원 분담 영역** | 감정 분류 모델(초기 SLM 학습·Claude Haiku 분석기 교체·어휘 사전), 3D 제이제이 감정 배경·점프·이스터에그, 초기 UI 시안 | `backend/inference/claude_*`, `frontend/src/display/background/`, `moodwall-design/` |

---

## 핵심 엔지니어링 검증 내역

### 1. 대량 데이터(1만 건) 전광판 스냅샷 조회 93% 단축 (`21.215ms → 1.494ms`)
- **원인**: 화면에는 40건만 노출하는데도 당일 멘션 전체를 읽어 `Full Scan + 3,483KB 메모리 정렬` 발생 (`21.215ms`)
- **해결**: 노출 대상 행만 색인하는 **부분 인덱스(`0003_ambient_order.py`, 동적 `now()` 미사용)** + **ID Index Only Scan 후 PK 40행만 조회하는 2단계 쿼리** 적용
- **측정 조건**: 로컬 PostgreSQL 17.8 격리 DB(`moodwall_review_test`), 합성 10,000건 적재 후 `VACUUM ANALYZE`, 재현 스크립트 `backend/tools/explain_display.py`
- **결과 및 명시한 한계**: `offset 0` 기준 `21.215ms → 1.494ms (-93%)`, `offset 5,000` `1.652ms`, `offset 9,960` `2.972ms`. 캐시가 있는 로컬 단일 측정이며 `COUNT`와 깊은 `OFFSET`은 여전히 `O(n)`이라는 한계를 [추가 검수와 DB 최적화 기록](docs/standards-review.md)에 명시했습니다.

### 2. 저속·패킷 유실 교내 네트워크 및 대형 LED 전광판 무중단 운영
- **공개 송출과 진단 분리**: 공개 화면(`/display`)에서 오류 UI 노출을 원천 차단하고, 직원 설정·진단 경로(`/display/setup`)로 분리
- **장애·지연 복구**: 완료 ACK 캐시, 슬라이딩 장치 인증 자동 연장, SSE 단절 시 스냅샷 재동기화, 15초 고정 단독 재생 보장
- **노트북 1대 운영 단순화**: Redis·Celery 대신 PostgreSQL 기반 `Procrastinate` 비동기 워커로 AI 추론을 격리하고 로컬 욕설·PII 필터 + `UNCERTAIN` 보수 차단 적용
- **자동화 회귀 테스트**: 백엔드 `48개 pytest` 파일(저속·유실 네트워크 복구, 재생 영수증, 진단·날씨 API, 보안 포함) + 프론트 `16개 Vitest` 파일 + 계약 CI

---

## 화면 및 실행 안내

| 화면 | 경로 | 주요 기능 |
| --- | --- | --- |
| **학생 모바일** | `/`, `/join#ticket=…`, `/student` | QR 입장 · 익명 세션 · 30자 작성 · 접수 완료 및 동일 요청 복구 |
| **LED 전광판** | `/display` | 장치 등록 · 제이제이 컬러 QR · 전주대 실시간 날씨 하늘 · 15초 단독 재생 · 당일 구름 · 7감정 무드 예보 · 저속망 재동기화 |
| **운영자** | `/operator` | 로그인 · 등록 코드 발급 · 접수/송출 중단 및 재개 · 글/말풍선 숨김 · 현장 진단 |

### 빠른 시작
1. **백엔드·DB 실행**: [백엔드 실행 가이드](backend/README.md)에 따라 Docker Compose로 DB·API·워커를 실행하고 운영자 계정을 생성합니다.
2. **프론트 빌드 및 통합 서빙**: `frontend/`에서 `npm ci && npm run build` 후 `docker compose -f compose.yaml -f compose.frontend.yaml up -d --build api worker`로 API와 UI를 함께 제공합니다. ([프론트 실행 가이드](frontend/README.md))
3. **LLM 검수·분석 연결**:
   - Claude Haiku 분석기 구성: `compose.claude.yaml` 및 [도서관 노트북 운영 가이드](docs/library-laptop-operation.md) 참고
   - Gemini 검수 연결: `python scripts/setup_gemini.py --start` ([Gemini 연결·실행 가이드](docs/gemini-moderation-implementation.md))
   - 학생 모델 v0 연결: [실제 모델 연결·검증 가이드](docs/student-model-integration.md) / [사전 릴리스 모델 bundle](https://github.com/eouleoul827/moodwall/releases/tag/student-model-v0-0c45710941f2)

---

## 설계 및 운영 문서

- **아키텍처·정책**: [전체 구조와 서비스 정책](docs/architecture.md) · [전체 흐름](docs/service-flow.md) · [구현 상태](docs/implementation-status.md) · [역할 분담과 구현 순서](docs/implementation-plan.md)
- **백엔드·DB·성능**: [추가 검수와 DB 최적화 기록](docs/standards-review.md) · [합성 1만 건 실행 계획](docs/checks/db-plan-2026-10-29.json) · [DB 스키마](docs/schema.sql) · [트랜잭션 및 장애 복구](docs/data-and-recovery.md) · [클래스·오류·재시도·조회 계약](docs/backend-contracts.md)
- **API·AI 계약**: [HTTP API 계약 (OpenAPI)](docs/openapi.json) · [AI 담당과의 연결 계약](docs/ai-contract.md) · [AI 작업 분담 요청서](docs/ai-team-request.md) · [게시 허용과 차단 기준](docs/content-policy.md) · [욕설 정규화·필터 정책](docs/profanity-policy.md)
- **재생·UX·현장 운영**: [세부 재생 설계](docs/playback-design.md) · [로컬 구현·연결 가이드](docs/playback-local-implementation.md) · [디자인 연결 기준](docs/design-integration.md) · [학생 UX 기준](docs/student-ux.md) · [전광판 노트북 운영](docs/display-laptop.md) · [도서관 노트북 운영](docs/library-laptop-operation.md) · [권한과 운영](docs/security-and-operations.md) · [검증 기준](docs/verification.md) · [전광판·모바일 HTML 시안](prototypes/README.md)
