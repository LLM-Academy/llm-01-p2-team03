  $("basis-body").innerHTML=`
  <div class="limit"><b>메뉴 영양값·1인 원가는 우리 자료입니다.</b> ${esc(DATA_SRC.food)} (${esc(DATA_SRC.foodDate)}, 메뉴 ${won(DATA_SRC.foodN)}개). 원가는 레시피 파일의 재료 단가로 계산했고, 단가의 기준일은 원본에 없습니다.</div>
  <div class="limit"><b>주재료 단가·과일 가격</b>은 KAMIS 대전 소매 조사 가격입니다(대부분 2026-12-09, 오렌지만 12-02). 소매가라 급식 납품가와 다릅니다.</div>
  <div class="limit"><b>특식</b>은 저장된 저당 레시피 3가지(2026-12-16 실행)를 1주일에 한 번 중식 주찬 칸에 고정합니다. 새 유행 판정을 받은 적이 없어 '유행 확인 안 됨'입니다. 간장·CJ 제품 등 값이 없는 영양소는 0으로 셌고, 원가에는 CJ 제품 가격이 빠져 있습니다.</div>
  <div class="limit"><b>지역 건강 지표는 시·도 단위 설문입니다.</b> 이 사업장 직원의 건강 상태로 쓰지 않습니다.</div>
  <div class="limit"><b>조건 문장은 모의 SLM이 읽습니다.</b> Ollama 연결 대신 간단한 규칙으로 흉내 냅니다. 채팅도 모의입니다(Claude를 쓰지 않음).</div>
  <div class="limit"><b>메뉴 조합은 코드가 합니다(AI 아님).</b> 우리 조합 방식: 요일마다 출발점 8개에서 한 칸씩 바꿔 점수를 낮추고, 한 주 전체를 5일 평균 점수로 다시 다듬습니다. 맛·조리법 어울림은 판단하지 못합니다.</div>
  <div class="two">
    <div class="box"><h3 style="margin:0 0 8px;font-size:var(--fs-md)">판정 규칙 (우리 기준, 2026-12-14)</h3><table class="t"><tbody>
      <tr><td class="l">판정 방식</td><td class="l">영양은 그 주 급식일의 <b>5일 평균</b>으로 판정. 하루 값은 참고로만 보여 줌 (학교급식법 시행규칙 [별표 3] "연속 5일씩 1인당 평균영양공급량을 평가")</td></tr>
      <tr><td class="l">열량</td><td class="l num">목표 ${won(t.kcal)} kcal의 ±10% (${won(t.kcalLo)}~${won(t.kcalHi)} kcal) 밖이면 기준 밖</td></tr>
      <tr><td class="l">나트륨</td><td class="l num">숫자만 보여 줌 (참고 ${won(t.na)} mg). 특식 날·평소 날 모두 문제로 세지 않음</td></tr>
      <tr><td class="l">당류 비율</td><td class="l">당류 g × 4 ÷ 열량 × 100이 ${t.sugarPct}% 넘으면 기준 밖</td></tr>
      <tr><td class="l">식이섬유</td><td class="l num">${t.fiber.toFixed(1)} g보다 적으면 부족</td></tr>
      <tr><td class="l">탄수화물·단백질·지방</td><td class="l">에너지 비율 ${t.carb[0]}~${t.carb[1]}% · ${t.prot[0]}~${t.prot[1]}% · ${t.fat[0]}~${t.fat[1]}% 밖이면 기준 밖</td></tr>
      <tr><td class="l">포화지방</td><td class="l">에너지 비율 ${t.sat}% 이상이면 기준 밖</td></tr>
      <tr><td class="l">비타민·무기질</td><td class="l">비타민 A·티아민·리보플라빈·비타민 C·칼슘·철: 평균필요량보다 적으면 '부족', 권장섭취량보다 적으면 '최소 기준만 충족'(문제로 세지 않음)</td></tr>
      <tr><td class="l">반복</td><td class="l">국·주찬·부찬이 앞의 급식일 ${S.cond.repeat}일 안에 나오면 위반. 앞 주까지 이어서 셈. 밥·김치 제외</td></tr>
      <tr><td class="l">같은 재료</td><td class="l">한 끼 안에서 주재료가 겹치는 반찬이 둘 이상이면 위반 (밥 제외)</td></tr>
      <tr><td class="l">단백질</td><td class="l">${PROT_RULE[S.cond.protein]||PROT_RULE.animal}</td></tr>
      <tr><td class="l">식재료비</td><td class="l">하루 1인 원가가 식단가 × 식재료비 비율(${won(t.cost)}원)을 넘으면 그 요일 확인 필요</td></tr>
      <tr><td class="l">기간·휴무</td><td class="l">기간 안 고른 요일만 급식일. 공휴일(화면에 든 목록, 원자료 확인 전)과 사업장 휴무일은 빼고 계산</td></tr>
      <tr><td class="l">메뉴 수</td><td class="l">${MK().map(m=>MEALS[m].ko+" "+COMP[S.cond.comp[m]||6].label).join(" · ")}. 빠진 칸은 계산하지 않음. 4개 구성은 주찬 칸이 없어 특식을 넣지 않음</td></tr>
      <tr><td class="l">확정</td><td class="l">맛·조리법 조화는 코드가 판단하지 않음. 영양사가 식단을 보고 주차·끼니마다 확정</td></tr>
    </tbody></table></div>
    <div class="box"><h3 style="margin:0 0 8px;font-size:var(--fs-md)">기준값 출처</h3><table class="t"><thead><tr><th class="l">값</th><th class="l">출처</th></tr></thead><tbody>
      <tr><td class="l">열량 남 2,500 / 여 1,900 kcal, 나트륨 2,300 mg, 당류 20%, 식이섬유 남 30 / 여 20 g, 탄수화물 50~65%</td><td class="l">2025 한국인 영양소 섭취기준 30~49세 (원문 확인 2026-12-09·12-14)</td></tr>
      <tr><td class="l">단백질 10~20%, 지방 15~30%, 포화지방 7% 미만</td><td class="l">2025 섭취기준 요약표 '에너지적정비율'(한국영양학회), 보건복지부 보도자료(2025-12-31) 붙임3, 복지부 요약본 62쪽</td></tr>
      <tr><td class="l">비타민·무기질 판정, 5일 평균, 열량 ±10%</td><td class="l">학교급식법 시행규칙 [별표 3] (직장 급식에는 법정 영양 기준이 없어 참고로 빌려 씀)</td></tr>
      <tr><td class="l">끼니 비율 ${MK().map(m=>MEALS[m].ko+" "+fr(S.cond.share[m])).join(" · ")}</td><td class="l">기본 1/3: 학교급식 영양관리기준이 하루 섭취기준의 1/3을 한 끼 기준으로 씀. 직장 급식의 공식 비율은 찾지 못함</td></tr>
      <tr><td class="l">식이섬유·비타민·무기질 남녀 합치기</td><td class="l">단순 영양밀도법 — IOM(2003) Dietary Reference Intakes: Applications in Dietary Planning 4장</td></tr>
    </tbody></table>
