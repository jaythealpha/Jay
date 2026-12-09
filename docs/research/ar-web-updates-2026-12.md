# 웹 AR 기술 업데이트 점검 (2026-12-09)

> **적용 결과 (빌드 2026.12.09-b)**: §2의 1·2·3·4·6번을 반영했다 — Android 네이티브 `BarcodeDetector`(qr_code 지원 확인 후 사용, 실패 시 jsQR), model-viewer 3.5.0 → **4.4.0**(`tone-mapping="aces"`로 기존 색감 유지), AR 시트에 `ar-usdz-max-texture-size="1024"`, AR 시트의 `auto-rotate` 제거, `docs/ar-concept.md` 사실 정정. 5번(`<usermedia>` 요소)과 §3의 큰 항목은 보류(결정·실기기 확인 필요). 검증: `tools/tests/ar-3d.test.mjs`.

기준 문서: `docs/research/ar-qr-tech-research-2026-11.md`(2026-11-02), `docs/ar-concept.md` §2·§8.
조사 방법: npm 레지스트리 직접 조회, MDN browser-compat-data 8.1.12(2026-12-03 배포) tarball 분석, Fyrd/caniuse 원본 JSON(GitHub raw), Apple Safari 릴리스 노트 JSON(developer.apple.com) 직접 파싱, model-viewer GitHub 릴리스 페이지, 그리고 웹 검색 요약을 썼다.
접속이 차단된 곳: caniuse.com, developer.chrome.com, replicate.com, huggingface.co, runware.ai, devtalk.kakao.com. 이 출처의 내용은 "검색 요약"으로만 표시했다.

## 0. 먼저 고칠 사실 (기준 문서와 다른 점)

- **현재 iOS는 26.x가 아니라 27.x다.** Safari/iOS 27은 2026-09-14, 27.1은 2026-10-23, 27.2는 2026-10-26(현재 버전)에 나왔고 27.3은 베타다(BCD 기준). 기준 문서의 "iOS 26.3까지 WebXR 없음"은 "iOS 27.2까지 없음"으로 바꿔 써야 한다.
- **WebXR 평면 감지는 개발자 트라이얼이 아니다.** Chrome 147(2026-04-07)에서 정식 출시됐다.
- **우리가 동봉한 model-viewer는 4.4가 아니라 3.5.0(2024-04-18)이다.** `vendor/model-viewer.min.js`에 들어 있는 three.js REVISION 문자열이 "163"이고, npm의 3.5.0이 `three ^0.163.0`에 의존한다. 3.5.0 이후 2년 치 AR 수정이 빠져 있다.

## 1. 확인 결과 표

| 주제 | 변경/현재 상태 | 날짜 | 출처 | 신뢰도 |
|---|---|---|---|---|
| iOS WebXR | Safari iOS의 `XRSystem`, hit-test, plane 모두 `version_added:false`. Safari 27–27.3 노트의 WebXR 항목은 visionOS용(Layers, 뷰포트 수정)뿐이다. caniuse도 iOS 27.2까지 "n". **iPhone WebXR은 여전히 없다** | 27.2 = 2026-10-26 | [MDN BCD](https://github.com/mdn/browser-compat-data) `api.XRSystem`; [caniuse 원본](https://raw.githubusercontent.com/Fyrd/caniuse/main/fulldata-json/data-2.0.json) `webxr` | 1차 확인 |
| iOS BarcodeDetector | Safari/iOS 17부터 계속 "Shape Detection API" 설정 플래그 뒤에 있다(기본 비활성). Safari 27.x 노트에 언급 없음. **iOS는 여전히 폴리필/jsQR이 필요하다** | 2026-12 | BCD `api.BarcodeDetector` | 1차 확인 |
| **HTML `<model>`이 iPhone에 출시** | Safari 27 노트: "Added support for the `<model>` element on iOS, iPadOS, and macOS." 같은 릴리스에서 `<a rel="ar">`로 감싼 `<model>`이 바로 AR Quick Look으로 들어가도록 고쳤다. 지원 속성은 `src, ready, stageMode, entityTransform, autoplay, loop, environmentMap` 등. WWDC26 세션은 **USDZ를 권장 포맷**으로 소개하고 GLB는 언급하지 않는다. `<model>` 안에 넣은 `<img>`가 미지원 브라우저용 대체 화면이 되고, 배경은 항상 불투명이다 | 2026-09-14 (iOS 27) | [Safari 27 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes); BCD `api.HTMLModelElement`(safari_ios 27, webview_ios 27); [WWDC26 #215](https://developer.apple.com/videos/play/wwdc2026/215) | 1차 확인(노트·BCD), 세션은 요약 |
| `<model>` 후속 수정 | Safari 27.3 베타에서 `HTMLModelElement` 배경색 스펙 수정 | 27.3 베타 | Safari 27.3 노트 | 1차 확인 |
| iOS WebGPU | Safari iOS 26부터 `GPU` 지원. 기준 문서가 확인하지 못한 "iOS WebGPU 가용성"이 이제 확인됐다 | 26.0 (2025-09) | BCD `api.GPU` | 1차 확인 |
| Quick Look/USDZ (model-viewer 쪽) | 4.3.0: WKWebView 기반 브라우저(iOS Chrome, Google 앱)의 Quick Look 전환을 고치고 iOS WebGL 메모리 누수를 수정. 4.4.0: **iOS 서드파티 브라우저에서 `ios-src` 없이 Quick Look 동작**, `ar-placement="wall"` 수정, export 실패 복구. 4.x에는 `ar-usdz-max-texture-size` 속성이 새로 있다(기본 "auto" = 제한 없음). 4.4.0 코드에서 서드파티 판별 UA는 `CriOS|EdgiOS|FxiOS|GSA|DuckDuckGo`뿐이라 **카카오톡·네이버 인앱은 여기에 해당하지 않는다** | 4.3.0 = 2026-06-01, 4.4.0 = 2026-10-09 | [GitHub releases](https://github.com/google/model-viewer/releases); npm tarball 4.4.0 코드 확인 | 1차 확인 |
| Android BarcodeDetector | Chrome Android 83+, Samsung Internet 13+, **Android WebView 83+** 지원. 다만 Chrome 문서는 Google Play 서비스가 필요하다고 적고, `getSupportedFormats()`에 `qr_code`가 있는지 확인하라고 권한다 | 변화 없음 | BCD; [Chrome shape-detection 문서](https://developer.chrome.com/docs/capabilities/shape-detection)(검색 요약) | 1차(BCD) + 요약 |
| Android WebXR | hit-test 81+, anchors 85+, depth 90+, **plane detection(`XRFrame.detectedPlanes`) 147+ 정식**, `detectedMeshes`는 148+ 플래그. 이미지 트래킹은 BCD에 항목이 없다(미출시로 판단). Android WebView는 WebXR 미지원 | 147 = 2026-04-07 | BCD; [Chrome 147 notes](https://developer.chrome.com/release-notes/147)(검색 요약); [Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/FaVm-dsox4U) | 1차(BCD) |
| Chrome 현재 버전 | Stable 158(2026-11-17), Beta 159(2026-12-08). 158의 WebXR·Shape Detection 변경은 찾지 못함 | 2026-11/12 | BCD browsers; [helentech](https://helentech.jp/news-chrome-158-release-notes-for-admin-93291/) | 1차(날짜), 내용은 요약 |
| Chrome `<usermedia>` 요소 | 선언형 카메라 권한 요소. 한 번 거부한 권한을 페이지 안에서 다시 허용할 수 있다. Chrome 151부터, **Android WebView는 미지원**(카카오톡 Android 인앱은 해당 없음). `'HTMLUserMediaElement' in window`로 감지 | 블로그 2026-06-29, M151 | [Chrome blog](https://developer.chrome.com/blog/usermedia-html-element); [Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/V_ef1L9BtHw) | 검색 요약(공식 글) |
| Scene Viewer | 2026년 변경·종료 공지를 찾지 못함 | — | 검색 결과 없음 | 찾지 못함 |
| @google/model-viewer | 최신 4.4.0(2026-10-09, three ^0.183). 우리 것은 3.5.0. 4.0.0은 **기본 톤매핑이 PBR Neutral로 바뀐 breaking change**, 4.1.0은 hit-test를 optionalFeatures로 옮겨 더 많은 기기에서 WebXR이 켜진다. 4.4.0 min.js는 1,069,272B(gzip 288,592B), 현재 3.5.0은 935,194B(gzip 251,664B) | 2026-10-09 | [npm](https://registry.npmjs.org/@google/model-viewer); releases | 1차 확인 |
| zxing-wasm / barcode-detector | zxing-wasm 3.1.8, barcode-detector 3.2.5(둘 다 2026-11-24, MIT). 기준 문서 시점(3.1.6/3.2.3) 이후 2번 더 배포됐다. `zxing_reader.wasm` = 946,307B(gzip 약 411KB). **폴리필은 기본으로 jsDelivr CDN에서 .wasm을 받는다.** `prepareZXingModule({overrides:{locateFile}})`로 자체 호스팅 경로를 지정해야 한다. 비교: jsQR.js gzip 56,970B | 2026-11-24 | [npm zxing-wasm](https://registry.npmjs.org/zxing-wasm), [npm barcode-detector](https://registry.npmjs.org/barcode-detector) README | 1차 확인 |
| jsQR | 1.4.0(2021-04-24) 그대로 | — | npm | 1차 확인 |
| mind-ar | 1.2.5(2024-01-16) 그대로. 활발한 포크를 찾지 못함(`msc-ar` 1.2.5 = 2024-01 재배포, `mind-ar-ts` 2022). GitHub: 이슈 102개, PR 10개, 1인 관리. 대안 AR.js 3.4.8(2026-03-16), Zappar threejs 4.3.0(2025-12-16) | — | npm; [GitHub](https://github.com/hiukim/mind-ar-js) | 1차 확인 |
| @mediapipe/tasks-vision | **1.3.0(2026-12-03, Apache-2.0)**. 1.2.0(10-28)~1.3.0 사이 웹 관련 변경: 1.2.2(11-03) **non-SIMD Wasm 빌드 제거**(구형 기기 영향), 1.2.0 face blendshapes를 GPU delegate에서도 CPU로 실행, 1.3.0 WebGPU 헬퍼 통합·ImageSegmenter 버그 수정 | 2026-12-03 | npm; [GitHub releases](https://github.com/google-ai-edge/mediapipe/releases) | 1차 확인 |
| face-api.js | 0.22.2(2020-03-22) 이후 중단. 포크 @vladmandic/face-api 1.7.15(2025-02-05) | — | npm | 1차 확인 |
| three.js | 0.187.0(2026-10-30) | — | npm | 1차 확인 |
| transformers.js | @huggingface/transformers 4.3.2(2026-10-27), 4.4.0-next.1(11-25) | — | npm | 1차 확인 |
| Depth Anything | V2 Small(Apache-2.0)은 그대로. DA3(2025-11)는 Small/Base가 Apache-2.0, Large/Giant는 CC BY-NC로 보도됨. transformers.js용 커뮤니티 ONNX 존재 | — | [arXiv 2511.10647](https://arxiv.org/pdf/2511.10647v1); HF 커뮤니티 카드(검색 요약) | 검색 요약 |
| TRELLIS.2 on Replicate | 공식(Microsoft) 배포는 없다. **`fishwowater/trellis2`**: A100 80GB, 약 $0.82/run, 작성자가 "Replicate에서 설정에 4–8분" 경고, 입력 `generate_model`(GLB)·`pipeline_type`(기본 `1024_cascade`)·`return_no_background` 등. **`firtoz/trellis2`** 페이지도 있으나 examples 페이지에 "no enabled versions"라고 나와 지금 실행 가능한지 불명. 현행 `firtoz/trellis`(v1)는 약 $0.039/run으로 표시 | 2026-12 검색 | [fishwowater/trellis2](https://replicate.com/fishwowater/trellis2); [firtoz/trellis2](https://replicate.com/firtoz/trellis2) | 검색 요약(replicate.com 차단) |
| TRELLIS.2 다른 호스트 | fal `fal-ai/trellis-2`: 512p $0.25 / 1024p $0.30 / 1536p $0.35, 출력 `model_glb`(fal 자체 가이드 기준). Runware `microsoft:trellis-2@4b`(가격 미확인). 라이선스는 모델·코드 MIT(HF 카드·README). 단, 의존성 nvdiffrast 등은 별도 라이선스(자체 호스팅 시 확인 필요) | — | [fal guide](https://fal.ai/learn/devs/trellis-2-image-to-3d-prompt-guide); [HF card](https://huggingface.co/microsoft/TRELLIS.2-4B/blob/main/README.md) | 검색 요약 |
| 다른 이미지→3D 라이선스 | Hunyuan3D 2.0/2.1: 대한민국 제외 그대로. Hunyuan3D 3.x 오픈 라이선스는 미확인. Pixal3D(Tencent ARC, 2026-05)는 "MIT"라는 보도와 HF 카드의 "license: other + EU 제외"가 충돌 → 사용 보류. SAM 3D 라이선스 원문 미확인. Stability SF3D/SPAR3D는 연매출 $1M 미만만 무료(기존과 같음) | — | [Hunyuan3D-2 LICENSE](https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE); [Pixal3D card](https://huggingface.co/TencentARC/Pixal3D/blob/main/README.md) | 검색 요약 |
| 배경 제거 | `bria/remove-background`(Bria 공식, Replicate 약 30만 회 실행, "licensed data, commercial use", 가격 미확인). Cloudflare 경유 Bria는 $0.018/장. **RMBG-2.0 가중치는 CC BY-NC 4.0**이라 커뮤니티 래퍼(`camenduru/bria-rmbg`, `alexgenovese/remove-background-bria-2`)는 상업 사용 불가. BiRefNet 원본 가중치는 MIT. 커뮤니티 래퍼 `m-kunz/birefnet_portrait`는 약 $0.0003/run | — | [bria/remove-background](https://replicate.com/bria/remove-background); [RMBG-2.0 card](https://huggingface.co/briaai/rmbg-2.0); [Cloudflare](https://developers.cloudflare.com/ai/models/bria/remove-background/) | 검색 요약 |
| 카카오톡 인앱 카메라 | 공식 수정 소식 없음. 데브톡에는 Android NotAllowedError(150964), 권한 최초 허용 직후 무동작(150230), 2025-12 "신규 버전 인웹 카메라/마이크 권한 이슈"(147427, getUserMedia마다 팝업), 카카오톡 26.6.5 인앱뷰 검은 화면(152446) 글이 있다 | 2025-12 ~ 2026 | [devtalk 인앱 게시판](https://devtalk.kakao.com/c/inappbrowser/65) | 검색 요약 |
| 네이버 앱 인앱 | 2026년 공개 정보 못 찾음 | — | — | 찾지 못함 |
| 8th Wall | 2026-02-28 이전 완료, 호스팅 2027-02-28 종료, SLAM은 폐쇄 바이너리(@8thwall/engine-binary 1.0.0, 2026-04-03) 그대로. 11–12월 새 공지는 찾지 못함 | — | [8thwall.org](https://8thwall.org/docs/open-source); npm | 1차(npm) + 요약 |
| 기타 WebAR SDK | A-Frame 1.8.0(2026-06-23), Needle Engine 6.0.0-alpha.7(2026-10-12, 라이선스 표기 없음). 새 오픈소스 이미지 트래킹 SDK는 찾지 못함 | — | npm | 1차 확인 |

## 2. 지금 바로 할 수 있는 작은 개선 (빌드 단계 없음, 새 유료 서비스 없음, 우선순위순)

1. **Android에서는 네이티브 `BarcodeDetector`를 쓰고, 없으면 jsQR로 폴백**
   - 이유: Chrome Android·Samsung Internet·Android WebView에 이미 들어 있다. 다운로드가 0이고 네이티브 속도로 돌아 발열과 인식 지연이 줄어든다(효과는 실측 필요). `cornerPoints`가 시계 방향 4점이라 지금의 코너 추적 `pose()`에 그대로 넣을 수 있다.
   - 방법: `'BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')`일 때만 쓴다. 빈 배열(Play 서비스 없음 등)이거나 예외가 나면 jsQR을 쓴다. `detect()`는 비동기이므로 이전 호출이 끝나기 전에는 다음 호출을 하지 않는다.
   - 공수: 반나절(`scanQR()` 한 곳). 위험: 낮음(폴백 유지). 확인: jsQR 디코드 테스트와 Galaxy 실기기.
2. **model-viewer 3.5.0 → 4.4.0으로 교체(`vendor/` 파일 교체)**
   - 이유: 3.5.0 이후의 AR 수정을 받는다. 4.1 hit-test optional로 WebXR 진입 기기 증가, 4.3 iOS WebGL 메모리 누수와 WKWebView Quick Look 전환 수정, 4.4 iOS Chrome/Edge/Firefox/Google 앱에서 `ios-src` 없이 Quick Look 동작.
   - 주의: 4.0의 기본 톤매핑 변경(PBR Neutral) 때문에 모델 색감이 달라질 수 있다. 기존 느낌을 유지하려면 `tone-mapping="aces"`를 명시한다. 파일은 gzip 기준 약 +37KB 늘어난다. 카카오톡·네이버 인앱은 여전히 Quick Look 판별에서 빠지므로 인앱 탈출 관문은 그대로 둔다.
   - 공수: 1–2시간 + 회귀 스크린샷·테스트. 위험: 중하.
3. **`ar-usdz-max-texture-size="1024"` 추가**(2번 이후)
   - 이유: 기본값 "auto"는 텍스처 크기에 제한이 없다. iOS가 USDZ를 즉석 생성할 때 고해상도 TRELLIS 텍스처 때문에 메모리 부족이나 지연이 생길 수 있다.
   - 공수: 속성 한 줄(`event.html`의 MV 생성부와 시트 2곳). 위험: 낮음.
4. **AR이 켜진 시트의 `auto-rotate` 제거, 또는 AR 진입 전 정지**(`event.html` 485·628행)
   - 이유: 기준 문서가 지적한 #4732(auto-rotate 때문에 USDZ 방향이 틀어짐)가 4.4에서 고쳐졌는지 확인하지 못했다. 가장 싼 회피책이다.
   - 공수: 몇 분. 위험: 없음(시각적 차이만).
5. **카메라 거부 복구에 `<usermedia>` 요소를 점진적으로 적용**
   - 이유: Chrome 151+ 일반 브라우저에서 "카메라를 거부했던 사용자"가 설정 화면에 가지 않고 그 자리에서 다시 허용할 수 있다. 외부 브라우저로 탈출한 뒤의 Chrome이 대상이다.
   - 방법: `'HTMLUserMediaElement' in window`일 때만 보여 주고, 아니면 지금처럼 버튼 + `getUserMedia`를 쓴다. WebView(카카오 Android)는 미지원이다. i18n 4개 언어 문구가 필요하다.
   - 공수: 반나절. 위험: 낮음(감지 실패 시 기존 경로).
6. **문서 사실 정정**(`docs/ar-concept.md` §2·§8, 연구 문서)
   - iOS 27 기준으로 고치고, 평면 감지 Chrome 147 정식, 동봉 model-viewer 3.5.0, iOS WebGPU 26+를 반영한다.
   - 공수: 30분. 위험: 없음.

## 3. 결정이나 돈이 필요한 큰 항목

- **TRELLIS.2 전환**: Replicate에는 공식 배포가 없고 커뮤니티 모델만 있다(`fishwowater/trellis2` 약 $0.82/run, 설정 4–8분이라 콜드스타트 문제가 그대로다. `firtoz/trellis2`는 실행 가능 여부 불명). 콜드스타트 없는 선택지는 fal `fal-ai/trellis-2`(1024p $0.30)로, 새 벤더 계정과 키가 필요하다. 지금 쓰는 v1이 약 $0.039/run이라는 표시가 맞다면 단가는 약 8–20배 오른다. 품질 대비 가치는 샘플로 비교한 뒤 결정한다.
- **iOS용 zxing-wasm**: .wasm이 gzip 약 411KB로 jsQR(57KB)의 7배다. 반드시 자체 호스팅해야 한다(`locateFile` 재정의, CDN 금지 규칙). 인식률 개선을 실측한 뒤에 도입한다.
- **iOS 27 `<model>` 경로**: iPhone 페이지 안에서 3D를 네이티브로 렌더링하고 `<a rel="ar">`로 Quick Look에 바로 들어간다. 단, USDZ 사전 생성 파이프라인이 필요하다(로드맵 §8-5와 같은 작업). model-viewer가 이미 동작하므로 급하지 않다.
- **WebXR 평면 감지·자체 WebXR 세션**(Android Chrome 147+): model-viewer 밖에서 직접 구현해야 하므로 공수가 크다.
- **얼굴: face-api.js → MediaPipe Face Landmarker 1.3.0**: face-api.js는 2020년 이후 중단됐다. MediaPipe는 1.2.2부터 non-SIMD Wasm을 제거해서 아주 오래된 iOS·Android에서는 동작하지 않을 수 있다(최소 버전 미확인).
- **배경 제거 교체**: 상업용으로 안전한 선택지는 Bria 공식 모델(가격 미확인)이나 BiRefNet(MIT, 커뮤니티 래퍼라 유지보수 위험)이다. RMBG-2.0 커뮤니티 래퍼는 쓰지 않는다(CC BY-NC). 851-labs 모델의 기반 라이선스는 이번에 다시 확인하지 못했다.
- **깊이 패럴랙스**: 이번 조사로 iOS WebGPU(26+)가 확인돼 기기 내 추론의 장애물 하나가 줄었다. 그래도 모델 27MB를 받아야 하므로 제작 시점에 미리 계산하는 방식이 여전히 안전하다.
- **8th Wall 이주 마케팅**: 호스팅 종료(2027-02-28)까지 약 2.5개월 남았다.

## 4. 확인하지 못한 것

- caniuse.com, developer.chrome.com(157/158/159 노트), replicate.com, huggingface.co, runware.ai, fal.ai, devtalk.kakao.com 원문을 읽지 못했다. 이 출처의 내용은 모두 검색 요약이다.
- Replicate의 `firtoz/trellis2`·`fishwowater/trellis2` 현재 실행 가능 여부, 정확한 단가, 하드웨어, 출력 스키마. Bria 공식 모델의 Replicate 가격.
- TRELLIS.2의 실제 품질·시간(H100 약 17초는 모델 카드 수치이고 호스트별로 다르다). 의존성(nvdiffrast 등) 라이선스가 호스팅 서비스 이용에 영향을 주는지.
- model-viewer #4732(auto-rotate USDZ 방향), #4772, #4742가 4.4.0에서 해결됐는지.
- 국내 Galaxy 실기기에서 `BarcodeDetector`가 `qr_code`를 실제로 반환하는 비율(Play 서비스 의존).
- `<model>`이 GLB를 직접 받는지(WWDC는 "다른 포맷도 지원"이라고만 했다). iOS 27 보급률.
- WebXR 이미지 트래킹 상태(BCD에 항목이 없어 미출시로 판단했을 뿐, 플래그 상태는 확인 못함). Scene Viewer의 2026년 변경 여부.
- 카카오톡·네이버 인앱 브라우저의 2026년 카메라·WebXR 동작 변경(공식 공지 없음. 데브톡 글은 본문을 읽지 못했다). `kakaotalk://web/openExternal`이 계속 동작하는지.
- Hunyuan3D 3.x, SAM 3D, Pixal3D의 상업·지역 라이선스 원문.
- MediaPipe 1.3.0이 동작하는 iOS/Android 최소 버전. 8th Wall의 2026-11 이후 공지.
- Safari 27.1(10-23)과 27.2(10-26)의 날짜 간격이 3일로 이례적이다. BCD 표기를 그대로 옮겼다.
