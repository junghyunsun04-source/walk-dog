# 산책갈개 — AR 강아지 산책

휴대폰 카메라 속 실제 바닥 위에 실제 크기의 강아지(말티즈·푸들·포메라니안)가 나타나 함께 산책하는 웹앱.

**주소:** https://junghyunsun04-source.github.io/walk-dog/

| 기기 | 동작 |
|---|---|
| 안드로이드 Chrome (ARCore) | WebXR AR — 바닥·장애물 스캔, 실제 크기, 6DoF 고정, 깊이 센서로 사물 가림, ARCore 조명 추정 |
| 아이폰 Safari (및 WebXR 없는 폰) | 8th Wall 엔진 SLAM — 6DoF 고정, 바닥·장애물 스캔, 스캔된 장애물 뒤로 가림 |
| 위가 안 될 때 | 카메라 모드 — 자이로 + 걸음 감지 (크기는 '내 키'로 맞춤) |
| PC | 가상 공원 미리보기 (W A S D 걷기, 드래그로 둘러보기) · 웹캠 시험은 주소 끝에 `#camera` |

## 자연스러움을 위한 처리
- 폰을 흔들거나 둘러보는 것과 실제로 걷는 것을 구분(몸 위치 저역 필터 + 1.2초 순이동 거리) → 폰을 움직여도 강아지는 걷기 시작하지 않음
- 강아지는 카메라가 보는 방향이 아니라 내가 걷는 방향 기준으로 약 1m 앞에서 걸음
- 카메라 영상 분석으로 색온도·노출·그림자 색·노이즈를 맞춤

## 파일
- `index.html` — 배포본 (three.js는 CDN)
- `src/` — 편집용 원본, `python3 build.py`로 합쳐서 `index.html` 생성
- `external/xr/` — 8th Wall 엔진 (원본 그대로)
- `tests/walksim.js` — 산책 동선 시뮬레이션 (미리보기 모드에서 실행, 화면 안 노출률·끌림·튐 측정)

## 서드파티 고지
This product includes the XR Engine software developed by Niantic Spatial, Inc.
8th Wall XR Engine은 Niantic Spatial XR Engine License에 따라 원본 그대로 배포합니다 — 전문은 `external/xr/LICENSE`.
Copyright © 2026 Niantic Spatial, Inc. All rights reserved. The XR Engine is provided "AS IS" without warranties (라이선스 4조 참고).
