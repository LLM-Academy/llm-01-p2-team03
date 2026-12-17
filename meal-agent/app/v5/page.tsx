"use client";

import { useEffect, useMemo, useState } from "react";
import standards from "@/data/standards.json";
import { computeTargets } from "@/lib/targets";
import type { AgentResult } from "@/lib/agent";
import type { Report } from "@/lib/report";
import type { SwapOption } from "@/lib/swap";
import type { AgeGroup, ConfirmedWeek, Day, Food, MealTargets, MenuRules, MetricKey, MetricResult, Role } from "@/lib/types";
import { excludeBlock, findByName } from "@/lib/exclude";
import { DAYS, DEFAULT_RULES, ROLE_LABEL } from "@/lib/types";
import { ingredientsOf } from "@/lib/ingredients";
import { NO_PROTEIN, REPEAT_SUFFIX, SAME_ING_PREFIX } from "@/lib/validate";
import { priceText, shortDate, type PriceSnapshot } from "@/lib/price";

// 버전 4: 버전 3(5초 화면) + 구내식당 위탁 문서 20건 기준의 식단 규칙.
// - N일 이내 같은 메뉴 금지(기본 3일), 한 끼 같은 주재료 반찬 금지, 매끼 단백질 → 어기면 '확인 필요'
// - 몇 주 전 메뉴가 다시 나오는 것은 정보로만 표시 (최근 확정 4주)
// - 주재료를 주 안에서 다시 쓰는지(재료 공용) 한 줄로 표시. 특식 요일은 셈에서 뺀다
// 근거: research/구내식당_위탁문서_식단조항.md, 설계서: mvp.md

const TARGET_FIELDS: { key: keyof MealTargets; label: string; unit: string; step: number }[] = [
  { key: "kcal", label: "열량 목표", unit: "kcal", step: 10 },
  { key: "kcalTolerancePct", label: "열량 허용 폭", unit: "±%", step: 1 },
  { key: "sodiumMaxMg", label: "나트륨 상한", unit: "mg", step: 50 },
  { key: "sugarMaxPct", label: "당류 에너지 비율 상한", unit: "%", step: 1 },
  { key: "fiberMinG", label: "식이섬유 하한", unit: "g", step: 0.5 },
  { key: "carbMinPct", label: "탄수화물 비율 하한", unit: "%", step: 1 },
  { key: "carbMaxPct", label: "탄수화물 비율 상한", unit: "%", step: 1 },
];

/** 메인에 늘 보이는 지표 순서. 탄수화물 비율은 '모든 지표 보기'에서만 */
const MAIN_METRICS: MetricKey[] = ["kcal", "sodium", "sugar", "fiber"];
const EXTRA_METRICS: MetricKey[] = ["carb"];

const VERDICT_TEXT: Record<MetricResult["verdict"], string> = { ok: "적합", over: "기준 초과", under: "기준 미달", unknown: "판정 불가" };

type Tab = "menu" | "report" | "info";

type MenuLite = Pick<Food, "id" | "name" | "role" | "sugarG" | "kcal">;
const EXCLUDED_KEY = "meal-agent:excluded";
const BUDGET_KEY = "meal-agent:budget";
const RATIO_KEY = "meal-agent:food-ratio";
const COSTS_KEY = "meal-agent:menu-costs";
const readJson = <T,>(k: string, d: T): T => { try { const s = localStorage.getItem(k); return s ? (JSON.parse(s) as T) : d; } catch { return d; } };

export default function Page() {
  // 2026-12-10 피드백: 남녀는 비율로 받고 연령은 받지 않는다 (기준 연령대는 기본값 하나로 고정)
  const [malePct, setMalePct] = useState(60);
  const male = malePct, female = 100 - malePct;
  const ageGroup = standards.defaultAgeGroup as AgeGroup;
  // 쓰지 않을 메뉴, 식단가, 메뉴 1인 원가 (이 브라우저에 저장)
  const [menus, setMenus] = useState<MenuLite[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [budget, setBudget] = useState<number | null>(null);
  // 식단가 중 식재료비 비율(%). 업계 단일 기준이 없어 기본값 없이 영양사가 계약서대로 넣는다
  const [foodRatio, setFoodRatio] = useState<number | null>(null);
  const foodLimit = budget && foodRatio ? Math.round((budget * foodRatio) / 100) : null;
  const [costs, setCosts] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    setBudget(readJson<number | null>(BUDGET_KEY, null));
    setFoodRatio(readJson<number | null>(RATIO_KEY, null));
    setCosts(readJson<Record<string, number>>(COSTS_KEY, {}));
    fetch("/api/foods").then((r) => r.json()).then((j: { foods: MenuLite[] }) => {
      setMenus(j.foods);
      // 메뉴 DB가 바뀌어 없어진 메뉴는 목록에서 지운다
      const ids = new Set(j.foods.map((f) => f.id));
      const ex = readJson<string[]>(EXCLUDED_KEY, []).filter((id) => ids.has(id));
      setExcluded(ex); localStorage.setItem(EXCLUDED_KEY, JSON.stringify(ex));
    }).catch(() => {});
  }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2200); return () => clearTimeout(t); }, [toast]);
  const saveExcluded = (ex: string[]) => { setExcluded(ex); localStorage.setItem(EXCLUDED_KEY, JSON.stringify(ex)); };
  const nameOf = (id: string) => menus.find((f) => f.id === id)?.name ?? id;
  /** 빼기. 성공하면 null, 못 빼면 이유 */
  function exclude(id: string): string | null {
    const why = excludeBlock(menus as Food[], new Set(excluded), id);
    if (why) return why;
    saveExcluded([...excluded, id]);
    setToast(`${nameOf(id)}을(를) 뺐어요`);
    return null;
  }
  function restore(id: string) { saveExcluded(excluded.filter((x) => x !== id)); setToast(`${nameOf(id)}을(를) 다시 써요`); }
  function saveBudget(v: number | null) { setBudget(v); localStorage.setItem(BUDGET_KEY, JSON.stringify(v)); }
  function saveRatio(v: number | null) { setFoodRatio(v); localStorage.setItem(RATIO_KEY, JSON.stringify(v)); }
  function saveCost(id: string, v: number | null) {
    setCosts((c) => { const n = { ...c }; if (v === null) delete n[id]; else n[id] = v; localStorage.setItem(COSTS_KEY, JSON.stringify(n)); return n; });
  }
  const [mealRatio, setMealRatio] = useState(standards.assumptions.meal_ratio);
  const [overrides, setOverrides] = useState<Partial<Record<keyof MealTargets, number>>>({});
  const [rules, setRules] = useState<MenuRules>(DEFAULT_RULES);

  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentResult | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [tab, setTab] = useState<Tab>("menu");
  const [runId, setRunId] = useState(0); // 새로 만들 때만 바뀜 (메뉴 바꾸기로는 안 바뀜)

  const base = useMemo(() => {
    try { return computeTargets({ male, female, mealRatio, ageGroup }); } catch { return null; }
  }, [male, female, mealRatio, ageGroup]);

  const editedCount = Object.keys(overrides).length + (mealRatio !== standards.assumptions.meal_ratio ? 1 : 0)
    + (rules.repeatDays !== DEFAULT_RULES.repeatDays ? 1 : 0) + (rules.protein !== DEFAULT_RULES.protein ? 1 : 0);

  async function generate() {
    setBusy(true); setSteps([]); setError(null); setResult(null); setReport(null); setTab("menu");
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ male, female, mealRatio, ageGroup, overrides, rules, history: loadHistory(), excluded }),
      });
      if (!res.body) throw new Error("서버 응답이 없습니다.");
      if (!res.ok) throw new Error((await res.json()).error ?? `서버 오류 ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.type === "step") setSteps((s) => [...s, ev.message]);
          else if (ev.type === "result") { setResult(ev.result); setReport(ev.report); setRunId((n) => n + 1); }
          else if (ev.type === "error") setError(ev.message);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function resetTargets() {
    setOverrides({});
    setMealRatio(standards.assumptions.meal_ratio);
    setRules(DEFAULT_RULES);
  }

  return (
    <main>
      <header className="no-print">
        <h1>구내식당 주간 점심 식단 설계</h1>
        <p className="sub">인원을 넣으면 영양 기준에 맞춘 월~금 점심 식단표를 만들고, 기준에 맞지 않는 요일을 알려 줍니다.</p>
      </header>

      <section className="card no-print">
        <h2>식사 대상</h2>
        <div className="grid">
          <label>남성 비율 (%)<input type="number" min={0} max={100} step={5} value={malePct} onChange={(e) => setMalePct(Math.min(100, Math.max(0, Number(e.target.value))))} /></label>
          <label>여성 비율 (%)<input type="number" value={female} readOnly tabIndex={-1} className="readonly" /></label>
          <label>계약 식단가 (원/끼)
            <input type="number" min={0} step={100} placeholder="고객사 계약 1식 단가" value={budget ?? ""}
              onChange={(e) => saveBudget(e.target.value === "" ? null : Number(e.target.value))} />
          </label>
          <label>그중 식재료비 비율 (%)
            <input type="number" min={1} max={100} step={1} placeholder="계약서의 식재료비 비율" value={foodRatio ?? ""}
              onChange={(e) => saveRatio(e.target.value === "" ? null : Math.min(100, Math.max(1, Number(e.target.value))))} />
          </label>
        </div>
        <p className="note">연령은 입력하지 않습니다. 영양 기준은 {ageGroup}세 값을 남녀 비율로 가중평균합니다.
          {" "}쓰지 않을 메뉴 {excluded.length}개{foodLimit ? ` · 식재료비 한도 ${foodLimit.toLocaleString("ko-KR")}원 (식단가 ${budget!.toLocaleString("ko-KR")}원 × ${foodRatio}%)` : budget ? ` · 식단가 ${budget.toLocaleString("ko-KR")}원 (식재료비 비율을 넣어야 비교합니다)` : ""}</p>

        <ExcludeCard menus={menus} excluded={excluded} onExclude={exclude} onRestore={restore} nameOf={nameOf} />

        <details className="fold">
          <summary>
            기준 설정 <span className="hint">2025 한국인 영양소 섭취기준으로 자동 계산됨{editedCount > 0 && ` · 직접 바꾼 값 ${editedCount}개`}</span>
          </summary>
          <div className="grid" style={{ marginTop: 12 }}>
            <label>한 끼 비율 (하루 기준 대비)<input type="number" min={0.1} max={1} step={0.05} value={mealRatio} onChange={(e) => setMealRatio(Number(e.target.value))} /></label>
            {TARGET_FIELDS.map((f) => {
              const edited = f.key in overrides;
              const v = edited ? overrides[f.key] : base?.[f.key];
              return (
                <label key={f.key}>{f.label} ({f.unit})
                  <input type="number" step={f.step} className={edited ? "edited" : ""} value={v ?? ""}
                    onChange={(e) => setOverrides((o) => ({ ...o, [f.key]: Number(e.target.value) }))} />
                </label>
              );
            })}
          </div>
          <div className="grid" style={{ marginTop: 12 }}>
            <label>같은 메뉴 반복 금지 기간 (급식일)
              <select value={rules.repeatDays} onChange={(e) => setRules((r) => ({ ...r, repeatDays: Number(e.target.value) }))}>
                {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}일 이내 금지{n === 3 ? " (기본)" : ""}</option>)}
              </select>
            </label>
            <label>매끼 단백질
              <select value={rules.protein} onChange={(e) => setRules((r) => ({ ...r, protein: e.target.value as MenuRules["protein"] }))}>
                <option value="animal">동물성 필수 (기본)</option>
                <option value="plant">두부·콩도 인정</option>
                <option value="off">검사 안 함</option>
              </select>
            </label>
          </div>
          <p className="note">반복 금지 기간과 단백질 규칙은 구내식당 위탁 문서 20건(식당 14곳, 공공기관 위주·민간은 은행 1곳)의 조항을 따랐습니다. 식당 기준으로 3일 규칙 7곳·5일 규칙 1곳, 단백질 10곳입니다. 고객사 조건이 다르면 바꾸세요.</p>
          {editedCount > 0 && <div className="row"><button className="ghost" onClick={resetTargets}>기준값으로 되돌리기</button></div>}
        </details>

        <div className="row">
          <button className="primary" onClick={generate} disabled={busy || !base}>{busy ? "만드는 중…" : "식단 만들기"}</button>
          {busy && steps.length > 0 && <span className="note">{steps[steps.length - 1]}</span>}
          {!base && <span className="err">남성 비율은 0~100 사이로 넣어 주세요.</span>}
        </div>
      </section>

      {error && <section className="card no-print"><div className="err">{error}</div></section>}

      {result && report && (
        <>
          <nav className="tabs no-print">
            <button className={tab === "menu" ? "on" : ""} onClick={() => setTab("menu")}>식단표</button>
            <button className={tab === "report" ? "on" : ""} onClick={() => setTab("report")}>고객사 제출용 리포트</button>
            <button className={tab === "info" ? "on" : ""} onClick={() => setTab("info")}>계산 근거·한계</button>
          </nav>
          {tab === "menu" && <MenuView result={result} steps={steps} runId={runId} onReplace={(r, rep) => { setResult(r); setReport(rep); }}
            excluded={excluded} onExclude={exclude} budget={foodLimit} costs={costs} onCost={saveCost} />}
          {tab === "report" && <ReportView result={result} report={report} />}
          {tab === "info" && <InfoView report={report} />}
        </>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

/** 쓰지 않을 메뉴 (재고 없음·알레르기·선호도 낮음 등). 뺀 메뉴는 다음에 짜는 식단과 바꾸기 후보에서 빠진다 */
function ExcludeCard({ menus, excluded, onExclude, onRestore, nameOf }: {
  menus: MenuLite[]; excluded: string[]; onExclude: (id: string) => string | null; onRestore: (id: string) => void; nameOf: (id: string) => string;
}) {
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const ex = new Set(excluded);
  function submit() {
    const r = findByName(menus as Food[], q);
    if ("error" in r) { setErr(r.error); return; }
    const why = onExclude(r.food.id);
    if (why) { setErr(why); return; }
    setErr(null); setQ("");
  }
  const examples = menus.filter((f) => !ex.has(f.id) && f.sugarG !== null && f.role !== "rice" && f.role !== "kimchi")
    .sort((a, b) => (b.sugarG ?? 0) - (a.sugarG ?? 0)).slice(0, 4);
  return (
    <div className="subcard">
      <h3>쓰지 않을 메뉴 <span className="hint">재고 없음, 알레르기, 선호도 낮음 등</span></h3>
      <div className="row" style={{ marginTop: 6 }}>
        <input list="menu-names" value={q} placeholder="메뉴 이름 (일부만 써도 됨)" aria-label="뺄 메뉴 이름"
          onChange={(e) => { setQ(e.target.value); setErr(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
        <datalist id="menu-names">{menus.filter((f) => !ex.has(f.id)).map((f) => <option key={f.id} value={f.name} />)}</datalist>
        <button className="ghost" onClick={submit} disabled={!menus.length}>빼기</button>
      </div>
      {err && <div className="err">{err}</div>}
      <div className="note" style={{ marginTop: 8 }}>지금 뺀 메뉴 · 누르면 다시 씀</div>
      <div className="chips">
        {excluded.length ? excluded.map((id) => <button key={id} className="chip-btn" onClick={() => onRestore(id)}>{nameOf(id)} ✕</button>)
          : <span className="note">아직 뺀 메뉴가 없어요.</span>}
      </div>
      {examples.length > 0 && <>
        <div className="note" style={{ marginTop: 8 }}>예시 · 당류가 높은 메뉴</div>
        <div className="chips">
          {examples.map((f) => <button key={f.id} className="chip-btn add" onClick={() => { const w = onExclude(f.id); setErr(w); }}>＋ {f.name} <span className="hint">당류 {Math.round(f.sugarG!)}g</span></button>)}
        </div>
      </>}
      <p className="note">뺀 메뉴는 다음에 짜는 식단부터 빠집니다. 이미 짠 식단의 메뉴는 표에서 눌러 &lsquo;이 메뉴 빼기&rsquo;로 바꿉니다.</p>
    </div>
  );
}

const SHORT: Record<MetricKey, string> = { kcal: "열량", sodium: "나트륨", sugar: "당류", fiber: "식이섬유", carb: "탄수화물" };
const HISTORY_KEY = "meal-agent:confirmed-weeks";
const OLD_KEY = "meal-agent:last-confirmed-week"; // 버전 3 저장 형식 (1주)
const HISTORY_MAX = 4;

/** 확정 식단 이력 (최근 것부터, 최대 4주). 버전 3 저장값이 있으면 옮긴다 */
function loadHistory(): ConfirmedWeek[] {
  try {
    const s = localStorage.getItem(HISTORY_KEY);
    if (s) return JSON.parse(s) as ConfirmedWeek[];
    const old = localStorage.getItem(OLD_KEY);
    if (old) { const h = [JSON.parse(old) as ConfirmedWeek]; saveHistory(h); localStorage.removeItem(OLD_KEY); return h; }
  } catch { /* 저장값이 깨졌으면 빈 이력 */ }
  return [];
}
function saveHistory(h: ConfirmedWeek[]) { localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(0, HISTORY_MAX))); }

/** 요일별 문제를 짧은 말로: "나트륨 초과", "3일 내 반복", "같은 재료 반찬", "단백질 없음", "구성 오류" */
function dayProblems(d: AgentResult["days"][number], repeatDays: number): string[] {
  const out = d.metrics.filter((m) => m.verdict === "over" || m.verdict === "under").map((m) => `${SHORT[m.key]} ${m.verdict === "over" ? "초과" : "미달"}`);
  const kind = (e: string) => e.endsWith(REPEAT_SUFFIX) ? `${repeatDays}일 내 반복` : e.startsWith(SAME_ING_PREFIX) ? "같은 재료 반찬" : e.startsWith(NO_PROTEIN) ? "단백질 없음" : "구성 오류";
  for (const k of new Set(d.errors.map(kind))) out.push(k);
  return out;
}

/** 이번 주 주재료가 며칠에 쓰였는지 (특식 요일 제외, 밥·김치 제외) */
function ingredientUse(days: AgentResult["days"], special: Day | "") {
  const use = new Map<string, Day[]>();
  let unknown = 0;
  for (const d of days) {
    if (d.day === special) continue;
    for (const f of d.foods) {
      if (f.role === "rice" || f.role === "kimchi") continue;
      const ing = ingredientsOf(f.name);
      if (!ing.length) unknown++;
      for (const i of ing) { const l = use.get(i) ?? []; if (!l.includes(d.day)) l.push(d.day); use.set(i, l); }
    }
  }
  const list = [...use].map(([name, ds]) => ({ name, days: ds })).sort((a, b) => b.days.length - a.days.length);
  return { reused: list.filter((x) => x.days.length >= 2), once: list.filter((x) => x.days.length === 1), unknown };
}

/** 후보의 문제 문장을 짧게: "나트륨 초과", "3일 내 반복" … */
function shortIssue(e: string, repeatDays: number): string {
  const m = e.match(/^(.+?) 기준 (초과|미달)/);
  if (m) return `${m[1].replace(" 에너지 비율", "")} ${m[2]}`;
  if (e.endsWith(REPEAT_SUFFIX)) return `${repeatDays}일 내 반복`;
  if (e.startsWith(SAME_ING_PREFIX)) return "같은 재료 반찬";
  if (e.startsWith(NO_PROTEIN)) return "단백질 없음";
  return "구성 오류";
}

type Replaced = { day: Day; from: string; to: string };

/** 요일 1인 원가: 모든 메뉴의 원가가 있으면 합계, 하나라도 없으면 null과 빠진 수 */
function dayCost(d: AgentResult["days"][number], costs: Record<string, number>) {
  const missing = d.foods.filter((f) => costs[f.id] === undefined).length;
  return { sum: missing ? null : d.foods.reduce((a, f) => a + costs[f.id], 0), missing };
}

function MenuView({ result, steps, runId, onReplace, excluded, onExclude, budget, costs, onCost }: {
  result: AgentResult; steps: string[]; runId: number; onReplace: (r: AgentResult, rep: Report) => void;
  excluded: string[]; onExclude: (id: string) => string | null;
  budget: number | null; costs: Record<string, number>; onCost: (id: string, v: number | null) => void;
}) {
  const [exErr, setExErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [onlyProblem, setOnlyProblem] = useState(false);
  const [showIng, setShowIng] = useState(false);
  const [special, setSpecial] = useState<Day | "">("");
  const [history, setHistory] = useState<ConfirmedWeek[]>([]);
  const [saved, setSaved] = useState(false);
  // 영양사 확인 단계: 어울림은 규칙이 아니라 사람이 본다 (위탁 문서에 조리법·조화 조항 0건, 평가 항목으로만 나옴)
  const [reviewed, setReviewed] = useState<Set<Day>>(new Set());
  const [toChange, setToChange] = useState<Set<string>>(new Set()); // "요일:음식ID"
  const [replacedList, setReplacedList] = useState<Replaced[]>([]);
  const [swap, setSwap] = useState<{ day: Day; id: string; options: SwapOption[] | null; error?: string } | null>(null);
  // 주재료 단가: KAMIS 대전 소매 조사 가격 (lib/price.ts)
  const [prices, setPrices] = useState<{ connected: boolean; snapshot: PriceSnapshot | null } | null>(null);
  const [priceBusy, setPriceBusy] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [showPrice, setShowPrice] = useState(true);
  useEffect(() => { fetch("/api/prices").then((r) => r.json()).then(setPrices).catch(() => setPrices({ connected: false, snapshot: null })); }, []);
  async function refreshPrices() {
    setPriceBusy(true); setPriceError(null);
    try {
      const res = await fetch("/api/prices", { method: "POST" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `서버 오류 ${res.status}`);
      setPrices(j);
    } catch (e) { setPriceError(e instanceof Error ? e.message : String(e)); } finally { setPriceBusy(false); }
  }
  useEffect(() => {
    setHistory(loadHistory()); setSaved(false); setSpecial(""); setReviewed(new Set()); setToChange(new Set()); setReplacedList([]); setSwap(null);
  }, [runId]);

  async function openSwap(day: Day, id: string, ex: string[] = excluded) {
    setSwap({ day, id, options: null }); setExErr(null);
    try {
      const res = await fetch("/api/swap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ result, day, fromId: id, excluded: ex }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `서버 오류 ${res.status}`);
      setSwap({ day, id, options: j.options });
    } catch (e) { setSwap({ day, id, options: [], error: e instanceof Error ? e.message : String(e) }); }
  }

  async function applySwap(day: Day, fromId: string, opt: SwapOption) {
    const fromName = result.days.find((d) => d.day === day)?.foods.find((f) => f.id === fromId)?.name ?? fromId;
    const res = await fetch("/api/swap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ result, day, fromId, toId: opt.id, excluded }) });
    const j = await res.json();
    if (!res.ok) { setSwap((s) => s && { ...s, error: j.error ?? `서버 오류 ${res.status}` }); return; }
    setToChange((c) => { const n = new Set(c); n.delete(`${day}:${fromId}`); return n; });
    setReplacedList((l) => [...l, { day, from: fromName, to: opt.name }]);
    setSwap(null);
    onReplace(j.result, j.report);
  }
  const repeatDays = result.input.rules?.repeatDays ?? DEFAULT_RULES.repeatDays;

  /** 바꾸기 창의 '이 메뉴 빼기': 뺀 메뉴에 넣고, 같은 메뉴가 든 다른 요일도 '바꿀 메뉴'로 표시한 뒤 대체 후보를 다시 띄운다 */
  function excludeHere(day: Day, id: string) {
    const why = onExclude(id);
    if (why) { setExErr(why); return; }
    setToChange((c) => { const n = new Set(c); for (const d of result.days) if (d.foods.some((f) => f.id === id)) n.add(`${d.day}:${id}`); return n; });
    openSwap(day, id, [...excluded, id]);
  }

  const roles: Role[] = ["rice", "soup", "main", "side", "kimchi"];
  const keys = [...MAIN_METRICS, ...(showAll ? EXTRA_METRICS : [])].filter((k) => result.days[0]?.metrics.some((m) => m.key === k));
  const recomposed = result.attempts.length - 1;

  const costOf = result.days.map((d) => ({ day: d.day, ...dayCost(d, costs) }));
  const overBudget = (day: Day) => { const c = costOf.find((x) => x.day === day)!; return budget !== null && budget > 0 && c.sum !== null && c.sum > budget; };
  const problems = result.days.map((d) => ({ day: d.day, list: [...dayProblems(d, repeatDays), ...(overBudget(d.day) ? ["식재료비 초과"] : [])] }));
  const missingCost = new Map<string, { id: string; name: string }>();
  for (const d of result.days) for (const f of d.foods) if (costs[f.id] === undefined) missingCost.set(f.id, { id: f.id, name: f.name });
  const weekMenus = [...new Map(result.days.flatMap((d) => d.foods.map((f) => [f.id, f] as const))).values()];
  const isExcluded = new Set(excluded);
  const bad = problems.filter((p) => p.list.length > 0);
  const days = onlyProblem ? result.days.filter((d) => bad.some((b) => b.day === d.day)) : result.days;

  // 저장할 때 쓴 이력 = 이번 결과를 만들 때 쓴 이력. 확정을 누른 뒤에는 방금 저장한 주가 맨 앞에 있으므로 하나 건너뛴다
  const past = saved ? history.slice(1) : history;
  // 최근 확정 식단에 있던 메뉴 → 몇 주 전 무슨 요일 (밥·김치 제외). 정보로만 보여 준다
  const seenBefore = new Map<string, string>();
  past.forEach((w, i) => w.days.forEach((d) => d.foods.forEach((f) => {
    if (f.role !== "rice" && f.role !== "kimchi" && !seenBefore.has(f.id)) seenBefore.set(f.id, `${i + 1}주 전 ${d.day}`);
  })));
  const again = result.days.flatMap((d) => d.foods.filter((f) => seenBefore.has(f.id)).map((f) => ({ day: d.day, name: f.name, when: seenBefore.get(f.id)! })));
  const ing = ingredientUse(result.days, special);
  const snap = prices?.snapshot ?? null;
  /** 과일 가격 중 가장 최근 조사일. 이와 다른 과일은 조사일을 따로 붙인다 */
  const fruitDate = (snap?.fruits ?? []).reduce((d, e) => (e.date > d ? e.date : d), "");
  const priceOf = (name: string) => (snap ? ingredientsOf(name).map((i) => snap.entries[i]).filter(Boolean) : []);
  // 이번 주에 쓰는 주재료를 단가 비싼 순으로 (kg당 가격끼리만 비교, 특식 요일 제외)
  const weekPrices = snap
    ? [...ing.reused, ...ing.once].map((x) => ({ ...x, e: snap.entries[x.name] })).filter((x) => x.e && x.e.unitLabel === "kg").sort((a, b) => b.e.perUnit - a.e.perUnit)
    : [];
  const noPrice = snap ? [...ing.reused, ...ing.once].filter((x) => !snap.entries[x.name]).map((x) => x.name) : [];
  const totalMenus = result.days.reduce((a, d) => a + d.foods.length, 0);
  const changeList = result.days.flatMap((d) => d.foods.filter((f) => toChange.has(`${d.day}:${f.id}`)).map((f) => ({ day: d.day, id: f.id, name: f.name })));
  const allReviewed = result.days.every((d) => reviewed.has(d.day));
  const toggle = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  function confirmWeek() {
    if (changeList.length && !confirm(`바꿀 메뉴 ${changeList.length}개가 표시돼 있습니다. 표시한 채로 확정할까요?`)) return;
    const w: ConfirmedWeek = {
      review: { changed: changeList, replaced: replacedList, totalMenus },
      savedAt: new Date().toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" }),
      days: result.days.map((d) => ({ day: d.day, foods: d.foods.map((f) => ({ id: f.id, name: f.name, role: f.role })) })),
    };
    const h = [w, ...loadHistory()].slice(0, HISTORY_MAX);
    saveHistory(h);
    setHistory(h);
    setSaved(true);
  }

  function cancelConfirmed() {
    const h = loadHistory();
    if (!h.length) return;
    if (!confirm(`가장 최근 확정 식단(${h[0].savedAt})을 지울까요?`)) return;
    saveHistory(h.slice(1));
    setHistory(h.slice(1));
    setSaved(false);
  }

  return (
    <>
      {!result.foodIsPublic && (
        <div className="banner no-print">개발용 데이터로 만든 결과입니다. 식이섬유가 &lsquo;판정 불가&rsquo;로 나옵니다. 고객사 제출용으로 쓰지 마세요.</div>
      )}

      <section className="card summary" id="summary">
        <div className={`big ${bad.length > 0 ? "red" : "lime"}`}>
          {bad.length > 0 ? <>확인 필요 {bad.length}일</> : <>5일 모두 기준 충족</>}
        </div>
        {bad.length > 0 && (
          <div className="reasons">
            {bad.map((b) => <span key={b.day}><b>{b.day}</b> {b.list.join("·")}</span>)}
          </div>
        )}
        <div className="chips">
          {problems.map((p) => (
            <span key={p.day} className={`chip ${p.list.length > 0 ? "red" : "lime"}`} title={p.list.join(", ") || "기준 충족"}>
              {p.day} {p.list.length > 0 ? "✕" : "✓"}
            </span>
          ))}
        </div>
        <div className="sub-line">
          <b>재료 공용</b>{special && ` (특식 ${special}요일 제외)`} ·{" "}
          {ing.reused.length
            ? <>두 번 이상 쓰는 주재료 {ing.reused.length}개: {ing.reused.slice(0, 5).map((x) => `${x.name} ${x.days.length}회(${x.days.join("·")})`).join(", ")}{ing.reused.length > 5 && " 외"}</>
            : <>두 번 이상 쓰는 주재료 없음</>}
          {" · "}한 번만 쓰는 재료 {ing.once.length}개{ing.once.length > 0 && `: ${ing.once.slice(0, 6).map((x) => `${x.name}(${x.days[0]})`).join(", ")}${ing.once.length > 6 ? " 외" : ""}`}
          {ing.unknown > 0 && ` · 재료 미상 메뉴 ${ing.unknown}개`}
        </div>
        <div className="sub-line">
          <b>식재료비 한도</b> ·{" "}
          {!budget
            ? <>조건에서 계약 식단가와 식재료비 비율을 넣으면, 식단가 중 식재료비 몫과 요일별 1인 원가를 비교합니다.</>
            : missingCost.size === weekMenus.length
              ? <>{budget.toLocaleString("ko-KR")}원 · 메뉴 원가가 아직 없습니다. 아래 &lsquo;메뉴 1인 원가&rsquo;에 넣으면 요일별로 비교합니다.</>
              : <>{budget.toLocaleString("ko-KR")}원 기준 · {costOf.map((c) => c.sum === null ? `${c.day} 원가 미입력 ${c.missing}개` : `${c.day} ${c.sum.toLocaleString("ko-KR")}원${c.sum > budget ? ` (+${(c.sum - budget).toLocaleString("ko-KR")})` : ""}`).join(", ")}</>}
        </div>
        <div className="sub-line">
          <b>후식 과일 추천</b> ·{" "}
          {snap?.fruits?.length
            ? <>대전 소매 싼 순: {snap.fruits.map((e) => `${e.ingredient} ${priceText(e)}${e.date !== fruitDate ? ` (${shortDate(e.date)} 조사)` : ""}`).join(", ")} <span className="note">(KAMIS 조사일 {shortDate(fruitDate)} · 개당은 과일 크기가 달라 1인분 가격이 아닙니다 · 가격만 본 추천이며 당류는 식단 영양 계산에 넣지 않았습니다)</span></>
            : snap ? <>과일 가격이 없습니다{snap.fruitError ? `: ${snap.fruitError}` : ". '단가 새로 받기'를 누르세요."}</>
            : <>주재료 단가와 같은 KAMIS 대전 소매 가격으로 과일을 추천합니다. 아직 받은 가격이 없습니다.</>}
        </div>
        <div className="sub-line">
          <b>주재료 단가</b> ·{" "}
          {snap
            ? <>
                {weekPrices.length
                  ? <>비싼 순: {weekPrices.slice(0, 5).map((x) => `${x.name} ${priceText(x.e)}(${x.days.join("·")})`).join(", ")}{weekPrices.length > 5 && " 외"}</>
                  : <>이번 주 주재료 중 단가를 찾은 것이 없습니다</>}
                {noPrice.length > 0 && ` · 단가 없음 ${noPrice.length}개: ${noPrice.slice(0, 4).join(", ")}${noPrice.length > 4 ? " 외" : ""}`}
                {" · "}KAMIS 대전 소매 조사 가격, {new Date(snap.fetchedAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })}에 받음
              </>
            : prices === null ? <>불러오는 중…</>
            : prices.connected ? <>아직 받은 단가가 없습니다.</>
            : <>연결 안 됨. <code>.env.local</code>에 공공데이터포털 인증키(DATA_GO_KR_KEY)를 넣으면 주재료 단가가 표시됩니다.</>}
          {prices?.connected && <button className="link no-print" onClick={refreshPrices} disabled={priceBusy}>{priceBusy ? "받는 중…" : "단가 새로 받기"}</button>}
          {priceError && <span className="err"> {priceError}</span>}
          {snap && <div className="note">한국농수산식품유통공사(KAMIS)가 대전의 마트·시장에서 조사한 소매 가격의 평균입니다. 발주 사이트 가격이나 급식 계약 단가가 아니며, 1인 재료량 자료가 없어 한 끼 금액은 계산하지 않습니다.</div>}
        </div>
        <div className="sub-line">
          <b>영양사 확인 (메뉴 어울림)</b> · 확인한 요일 <b className={allReviewed ? "" : "red-ink"}>{reviewed.size}/{result.days.length}</b>
          {" · "}바꿀 메뉴 <b>{changeList.length}개</b> ({totalMenus}개 중){changeList.length > 0 && `: ${changeList.map((c) => `${c.day} ${c.name}`).join(", ")}`}
          {replacedList.length > 0 && <> · 바꾼 메뉴 <b>{replacedList.length}개</b>: {replacedList.map((x) => `${x.day} ${x.from} → ${x.to}`).join(", ")}</>}
          {!allReviewed && <span className="no-print"> · 표의 메뉴를 누르면 &lsquo;바꿀 메뉴&rsquo;로 표시되고, 요일 아래 &lsquo;어울림 확인&rsquo;에 체크하면 확정할 수 있습니다.</span>}
        </div>
        <div className="sub-line">
          <b>최근 확정 식단</b> ·{" "}
          {past.length
            ? again.length
              ? <>최근 {past.length}주 안에 나왔던 메뉴 {again.length}개: {again.map((o) => `${o.day} ${o.name}(${o.when})`).join(", ")}</>
              : <>최근 {past.length}주 안에 나왔던 메뉴 없음</>
            : <>아직 없습니다. &lsquo;이번 식단 확정&rsquo;을 누르면 다음 식단부터 {repeatDays}일 반복 검사와 이력 표시에 씁니다.</>}
          {saved && <span> · 이번 식단을 확정 저장했습니다.</span>}
          {history.length > 0 && <button className="link no-print" onClick={cancelConfirmed}>최근 확정 취소</button>}
        </div>
      </section>

      <section className="card">
        <div className="head-row">
          <h2>주간 점심 식단표</h2>
          <div className="row no-print" style={{ marginTop: 0 }}>
            <button className="ghost" onClick={confirmWeek} disabled={saved || !allReviewed} title={allReviewed ? "" : "모든 요일의 어울림을 확인해야 확정할 수 있습니다"}>
              {saved ? "확정 저장됨" : allReviewed ? "이번 식단 확정 (다음 비교용 저장)" : `이번 식단 확정 (어울림 확인 ${reviewed.size}/${result.days.length})`}
            </button>
            <button className="ghost" onClick={() => window.print()}>식단표 인쇄</button>
          </div>
        </div>

        <div className="row no-print filters">
          <span className="note">걸러 보기</span>
          <button className={`seg ${!onlyProblem ? "on" : ""}`} onClick={() => setOnlyProblem(false)}>전체 요일</button>
          <button className={`seg ${onlyProblem ? "on" : ""}`} onClick={() => setOnlyProblem(true)} disabled={bad.length === 0}>확인 필요한 요일만</button>
          <label className="check"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> 탄수화물 비율</label>
          <label className="check"><input type="checkbox" checked={showIng} onChange={(e) => setShowIng(e.target.checked)} /> 주재료</label>
          {snap && <label className="check"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} /> 주재료 단가</label>}
          <label className="check"><input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} /> 구성 의도</label>
          <label className="check">특식 요일
            <select value={special} onChange={(e) => setSpecial(e.target.value as Day | "")}>
              <option value="">없음</option>
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>

        <div className="table-wrap">
          <table className="menu">
            <thead>
              <tr><th></th>{days.map((d) => <th key={d.day} className={bad.some((b) => b.day === d.day) ? "bad-day" : ""}>
                {d.day}{d.day === special && <span className="badge core">특식</span>}
                <label className="review no-print"><input type="checkbox" checked={reviewed.has(d.day)} disabled={saved} onChange={() => setReviewed((r) => toggle(r, d.day))} /> 어울림 확인</label>
              </th>)}</tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role}>
                  <td className="role">{ROLE_LABEL[role]}</td>
                  {days.map((d) => (
                    <td key={d.day}>
                      {d.foods.filter((f) => f.role === role).map((f) => {
                        const when = seenBefore.get(f.id);
                        const ings = showIng && f.role !== "rice" && f.role !== "kimchi" ? ingredientsOf(f.name) : [];
                        return (
                          <div key={f.id} className={`menu-item ${when ? "hist" : ""} ${toChange.has(`${d.day}:${f.id}`) ? "change" : ""}`}
                            role="button" tabIndex={0} title="눌러서 '바꿀 메뉴' 표시/해제"
                            onClick={() => !saved && setToChange((c) => toggle(c, `${d.day}:${f.id}`))}
                            onKeyDown={(e) => { if (!saved && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setToChange((c) => toggle(c, `${d.day}:${f.id}`)); } }}>
                            <span className="menu-name">{f.name}</span>{isExcluded.has(f.id) && <span className="change-tag">뺀 메뉴</span>}{when && <span className="hist-tag">{when.replace(/ [월화수목금]$/, "")}</span>}
                            {toChange.has(`${d.day}:${f.id}`) && <span className="change-tag">바꿀 메뉴</span>}
                            {toChange.has(`${d.day}:${f.id}`) && !saved && (
                              <button className="link no-print swap-btn" onClick={(e) => { e.stopPropagation(); if (swap?.day === d.day && swap.id === f.id) setSwap(null); else openSwap(d.day, f.id); }}>
                                {swap?.day === d.day && swap.id === f.id ? "닫기" : "다른 메뉴로 바꾸기"}
                              </button>
                            )}
                            {swap?.day === d.day && swap.id === f.id && (
                              <div className="swap-box no-print" onClick={(e) => e.stopPropagation()}>
                                {isExcluded.has(f.id)
                                  ? <div className="note"><b>뺀 메뉴예요.</b> 아래에서 대체 메뉴를 고르세요.</div>
                                  : <button className="ghost small" onClick={() => excludeHere(d.day, f.id)}>이 메뉴 빼기 (앞으로 안 씀)</button>}
                                {exErr && <div className="err">{exErr}</div>}
                                {swap.error && <div className="err">{swap.error}</div>}
                                {!swap.options && <div className="note">후보 찾는 중…</div>}
                                {swap.options?.length === 0 && !swap.error && <div className="note">바꿀 후보가 없습니다.</div>}
                                {swap.options && swap.options.length > 0 && <div className="note">문제 적은 순 · 어울림은 직접 판단하세요</div>}
                                {swap.options?.map((o) => (
                                  <button key={o.id} className="swap-opt" onClick={() => applySwap(d.day, f.id, o)}>
                                    <b>{o.name}</b>
                                    <span className={o.dayIssues.length ? "red-ink" : "lime-ink"}>
                                      {o.dayIssues.length ? [...new Set(o.dayIssues.map((x) => shortIssue(x, repeatDays)))].join("·") : "기준 충족"}
                                    </span>
                                    <span className="note">나트륨 {o.sodiumMg}mg{costs[o.id] !== undefined && ` · 원가 ${costs[o.id].toLocaleString("ko-KR")}원`}{o.weekProblemDays > o.before && ` · 다른 요일 문제 +${o.weekProblemDays - o.before}`}</span>
                                    {priceOf(o.name).length > 0 && <span className="note">{priceOf(o.name).map((e) => `${e.ingredient} ${priceText(e)}`).join(" · ")}</span>}
                                  </button>
                                ))}
                              </div>
                            )}
                            {showIng && f.role !== "rice" && f.role !== "kimchi" && <div className="ing">{ings.join("·") || "재료 미상"}</div>}
                            {showPrice && f.role !== "rice" && f.role !== "kimchi" && priceOf(f.name).map((e) => (
                              <div key={e.ingredient} className="ing price" title={`${e.title} · 조사일 ${shortDate(e.date)} · ${e.markets.join(", ")}`}>{e.ingredient} {priceText(e)}</div>
                            ))}
                          </div>
                        );
                      })}
                    </td>
                  ))}
                </tr>
              ))}
              {budget ? (
                <tr className="metric">
                  <td className="role">1인 원가<div className="hint">식재료비 {budget.toLocaleString("ko-KR")}원 이하</div></td>
                  {days.map((d) => {
                    const c = costOf.find((x) => x.day === d.day)!;
                    return <td key={d.day} className={`num ${c.sum === null ? "unknown" : c.sum > budget ? "over" : "ok"}`}>
                      {c.sum === null ? <>—<div style={{ fontSize: 12 }}>미입력 {c.missing}개</div></> : <>{c.sum.toLocaleString("ko-KR")}원{c.sum > budget && <div style={{ fontSize: 12 }}>식재료비 초과</div>}</>}
                    </td>;
                  })}
                </tr>
              ) : null}
              {keys.map((k) => {
                const first = result.days[0].metrics.find((m) => m.key === k)!;
                return (
                  <tr key={k} className="metric">
                    <td className="role">
                      {first.label}
                      <div className="hint">{first.target}</div>
                    </td>
                    {days.map((d) => {
                      const m = d.metrics.find((x) => x.key === k)!;
                      return (
                        <td key={d.day} className={`num ${m.verdict}`} title={m.reason ?? ""}>
                          {m.value === null ? "—" : `${m.value}${m.unit}`}
                          {m.verdict !== "ok" && <div style={{ fontSize: 12 }}>{VERDICT_TEXT[m.verdict]}</div>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {showNotes && (
                <tr className="no-print">
                  <td className="role">구성 의도</td>
                  {days.map((d) => <td key={d.day} className="note">{d.note ?? ""}</td>)}
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <details className="fold no-print" open={!!budget && missingCost.size > 0 && missingCost.size < weekMenus.length}>
          <summary>메뉴 1인 원가 <span className="hint">이번 주 메뉴 {weekMenus.length}개 중 {weekMenus.length - missingCost.size}개 입력 · 이 브라우저에 저장, 다음 식단에도 씀</span></summary>
          <p className="note">한 끼 1인분에 드는 식재료비를 메뉴마다 넣습니다(업체 표준 레시피 원가·발주 단가 기준). 공개된 1인 재료량 자료가 없어 도구가 원가를 계산하지 않습니다.</p>
          <div className="cost-grid">
            {weekMenus.map((f) => (
              <label key={f.id}>{f.name} <span className="hint">{ROLE_LABEL[f.role]}</span>
                <input type="number" min={0} step={10} value={costs[f.id] ?? ""} placeholder="원"
                  onChange={(e) => onCost(f.id, e.target.value === "" ? null : Number(e.target.value))} />
              </label>
            ))}
          </div>
        </details>

        <details className="fold no-print">
          <summary>조합·검증 기록 <span className="hint">재조합 {recomposed}회 (최대 2회)</span></summary>
          <p className="note">조합: {result.composer}</p>
          <table>
            <thead><tr><th>시도</th><th>조합한 요일</th><th>코드 검증 후 남은 문제</th></tr></thead>
            <tbody>
              {result.attempts.map((a) => (
                <tr key={a.attempt}>
                  <td>{a.attempt === 0 ? "첫 조합" : `재조합 ${a.attempt}회차`}</td>
                  <td>{a.composedDays.join("·")}</td>
                  <td>{a.violations.length === 0 ? "없음" : a.violations.map((v) => <div key={v.day}><b>{v.day}</b>: {v.issues.join(" / ")}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {steps.length > 0 && (
            <>
              <h3>진행 단계</h3>
              <ul className="steps">{steps.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </>
          )}
        </details>

        {snap && (
          <details className="fold no-print">
            <summary>주재료 단가 근거 <span className="hint">단가를 찾은 재료 {Object.keys(snap.entries).length}개 · 못 찾은 재료 {snap.failed.length}개</span></summary>
            <p className="note">{snap.source}. 재료마다 대표 품목을 정하고, 가장 최근 조사일에 대전에서 조사한 가격의 평균을 썼습니다. 대표 품목은 팀이 정한 가정입니다.</p>
            <table>
              <thead><tr><th>주재료</th><th>대표 품목</th><th>단가</th><th>조사 품목</th><th>조사 시장</th><th>조사일</th></tr></thead>
              <tbody>
                {Object.values(snap.entries).map((e) => (
                  <tr key={e.ingredient}>
                    <td>{e.ingredient}</td><td>{e.rep}</td><td className="num">{priceText(e)}</td>
                    <td>{e.title}</td>
                    <td>{e.markets.join(", ")}</td><td className="num">{shortDate(e.date)}</td>
                  </tr>
                ))}
                {snap.failed.map((f) => <tr key={f.ingredient}><td>{f.ingredient}</td><td colSpan={5} className="note">단가 없음: {f.reason}</td></tr>)}
              </tbody>
            </table>
          </details>
        )}
      </section>
    </>
  );
}

function ReportView({ result, report }: { result: AgentResult; report: Report }) {
  const label = (k: MetricKey) => result.days[0]?.metrics.find((m) => m.key === k)?.label ?? k;
  return (
    <section className="card">
      <div className="head-row">
        <h2>{report.title}</h2>
        <button className="ghost no-print" onClick={() => window.print()}>리포트 인쇄 (PDF 저장)</button>
      </div>
      <p className="note">작성: {report.generatedAt}</p>

      <h3>이 식단이 관리하는 것</h3>
      {report.priorities.map((p) => (
        <p key={p.factor} style={{ margin: "6px 0" }}>
          <span className="pill">{p.factor}</span> {p.why}
          <span className="note"> → 관리 지표: {p.metrics.map(label).join(", ")}</span>
        </p>
      ))}

      <h3>기준</h3>
      <table>
        <thead><tr><th>지표</th><th>한 끼 기준</th><th>산출 근거</th></tr></thead>
        <tbody>
          {report.criteria.map((c) => (
            <tr key={c.metric}>
              <td>{c.metric}</td>
              <td>{c.mealTarget}</td>
              <td>{c.basis}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <details className="fold">
        <summary>대전 지역 건강 지표</summary>
        <table>
          <thead><tr><th>지표</th><th>대전</th><th>비교</th><th>자료</th></tr></thead>
          <tbody>
            {report.region.filter((r) => r.verified).map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="num">{r.value ?? "—"}</td>
                <td>{r.compare ?? "—"}</td>
                <td>{r.year}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <details className="fold">
        <summary>출처</summary>
        <ul className="plain src">
          {uniqueSources(report).map((s) => <li key={s.url ?? s.title}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</li>)}
        </ul>
      </details>

      <p className="note">집단 급식 기준의 식단입니다. 개인 진단·처방이 아닙니다.</p>
    </section>
  );
}

function uniqueSources(report: Report) {
  const all = [...report.criteria.flatMap((c) => c.sources), ...report.region.filter((r) => r.verified && r.source).map((r) => r.source!)];
  const seen = new Set<string>();
  return all.filter((s) => { const k = s.url ?? s.title; if (seen.has(k)) return false; seen.add(k); return true; });
}

function InfoView({ report }: { report: Report }) {
  return (
    <section className="card">
      <h2>계산 근거와 한계</h2>
      <p className="note">식단을 만든 방법과 아직 확인하지 못한 점입니다. 고객사 제출물에는 들어가지 않습니다.</p>

      <h3>가정</h3>
      <ul className="plain">{report.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>

      <h3>데이터</h3>
      <ul className="plain">{report.dataNotes.map((a) => <li key={a}>{a}</li>)}</ul>
      <p className="note">{report.sourceCaveat}</p>

      <h3>확인 중인 지역 지표</h3>
      <ul className="plain">
        {report.region.filter((r) => !r.verified).map((r) => <li key={r.label}>{r.label}: {r.value ?? r.pending ?? "값 없음"} ({r.year})</li>)}
      </ul>

      <h3>한계</h3>
      <ul className="plain">{report.limits.map((a) => <li key={a}>{a}</li>)}</ul>

      <h3>다루지 않는 것</h3>
      <ul className="plain">{report.notDoing.map((a) => <li key={a}>{a}</li>)}</ul>
    </section>
  );
}
