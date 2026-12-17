# 조건 입력 SLM · 식단 에이전트 — 팀 공유 (2026-12-14)

내 PC에서 돌아가는 오픈소스 모델(EXAONE 3.5 7.8B, Ollama)이 **영양사의 말**을 조건·명령으로 바꾸고, 코드가 검사한 뒤 식단을 만듭니다. Claude 사용량 0.

## 들어 있는 것
| 경로 | 내용 |
|---|---|
| `agent/조건입력_SLM_v1.html` | 조건 한 줄 입력 → 조건 표 → 식단 만들기 |
| `agent/식단에이전트_v12.html` | 식단 에이전트 (① 최적화만: 요청사항 칸을 SLM이 읽음, 채팅 수정도 SLM) |
| `agent/highs.js`, `agent/highs_wasm.js` | v12가 쓰는 최적화 계산기 (지우면 안 됨) |
| `agent/src/조건입력_SLM_template.html` | 조건 입력 화면 원본 (데이터 넣기 전) |
| `tools/데이터_넣기.py` | 팀 데이터(JSON)를 두 화면에 넣는 스크립트 |
| `llm/eval_*.py` | 시험 스크립트 (조건: `eval_conditions.py` dev 50개, 요청: `eval_requests.py`) |
| `docs/` | 결과 정리, 데이터 형식, 설정 문서 |

> 두 HTML에는 지금 임시 데이터(메뉴 698개)가 들어 있습니다. 팀 데이터로 바꾸는 방법은 아래 4번.

## 필요한 것
- Windows 10/11, 디스크 여유 약 6GB
- 메모리 16GB 권장. NVIDIA GPU(VRAM 8GB 이상)가 있으면 빠르고, 없으면 CPU로 느리게 돎
- 인터넷 (처음 설치·모델 받을 때만)
- EXAONE 3.5 라이선스는 연구·비상업 용도

## 1. Ollama 설치
명령 프롬프트(cmd)에서:
```
winget install --id Ollama.Ollama -e
```
winget이 없으면 https://ollama.com/download 에서 Windows용을 받아 설치.

확인:
```
ollama --version
```

## 2. 브라우저 화면이 Ollama를 부를 수 있게 허용
```
setx OLLAMA_ORIGINS "*"
```
그다음 작업 표시줄 오른쪽 아래 Ollama 아이콘 → Quit Ollama → 시작 메뉴에서 Ollama 다시 실행.
(cmd 창도 새로 여세요. `setx`는 새 창부터 적용됩니다.)

## 3. 모델 받기 (약 4.8GB)
```
ollama pull hf.co/LGAI-EXAONE/EXAONE-3.5-7.8B-Instruct-GGUF:Q4_K_M
ollama cp hf.co/LGAI-EXAONE/EXAONE-3.5-7.8B-Instruct-GGUF:Q4_K_M exaone
ollama run exaone "안녕"
```
마지막 줄은 모델을 미리 깨우는 것. 답이 나오면 `/bye`로 나옵니다. 모델은 5분 동안 안 쓰면 내려가서, 다음 첫 요청은 6~10초 걸립니다.

## 4. (팀 데이터 쓸 때) 데이터 넣기
Python 3.11이 없으면:
```
winget install --id Python.Python.3.11 -e
```
압축 푼 폴더에서 (팀 데이터 파일 이름은 바꿔서):
```
cd 압축푼폴더\조건입력_SLM_팀공유
py tools\데이터_넣기.py C:\경로\팀데이터.json
```
형식은 `docs/데이터_형식.md`. 형식이 틀리면 아무것도 바꾸지 않고 오류를 알려 줍니다. 원래 HTML은 `.html.bak`으로 남습니다.

## 5. 화면 열기
```
cd 압축푼폴더\조건입력_SLM_팀공유
py -m http.server 8000
```
브라우저에서:
- 조건 입력: http://localhost:8000/agent/조건입력_SLM_v1.html
- 식단 에이전트: http://localhost:8000/agent/식단에이전트_v12.html

조건 입력 화면에서 예: `다음 달 점심, 메뉴 5개, 단백질은 고기랑 두부 같이, 공휴일은 쉬어` → **조건 읽기** → 틀린 칸만 고치고 → **이 조건으로 식단 만들기**.

## 6. (선택) 시험 돌리기
```
py -m pip install ollama
cd 압축푼폴더\조건입력_SLM_팀공유\llm
py eval_conditions.py
```
모델이 `exaone3.5:2.4b`도 비교하는데, 없으면 건너뜁니다.

## 안 될 때
| 증상 | 해결 |
|---|---|
| "오픈소스 모델에 연결하지 못했어요" | Ollama가 켜져 있는지, 2번(OLLAMA_ORIGINS) 후 Ollama를 다시 켰는지 |
| 응답 404 | 3번의 `ollama cp ... exaone`을 안 함 → `ollama list`에 `exaone`이 있어야 함 |
| 첫 요청만 10초 | 정상 (모델 로딩). 발표 전 `ollama run exaone "안녕"` |
| claude.ai 아티팩트에서 조건 읽기 안 됨 | 정상. 아티팩트 안에서는 내 PC의 Ollama에 연결되지 않음 → 위 5번처럼 로컬로 열기 |
