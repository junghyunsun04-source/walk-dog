# 산책갈개 — AR 강아지 산책

휴대폰 카메라 속 실제 바닥 위에 실제 크기의 강아지(말티즈·푸들·포메라니안)가 나타나 함께 산책하는 웹앱.

**주소:** https://junghyunsun04-source.github.io/walk-dog/

| 기기 | 동작 |
|---|---|
| 안드로이드 Chrome | WebXR AR — 바닥·장애물 스캔, 실제 크기 배치, ARCore 조명 추정 |
| 아이폰 Safari | 카메라 모드 — 카메라 화면 + 자이로 + 걸음 감지, 크기는 '내 키'로 맞춤 |
| PC | 가상 공원 미리보기 (W A S D 걷기, 드래그로 둘러보기) |
| PC 웹캠 시험 | 주소 끝에 `#camera` |

## 파일

- `index.html` — 배포본 (이 파일 하나로 동작, three.js는 CDN)
- `src/` — 편집용 원본 (`js/`가 순서대로 이어 붙여짐)
- `build.py` — `python3 build.py` 하면 `src/`를 합쳐 `index.html`을 다시 만듦
