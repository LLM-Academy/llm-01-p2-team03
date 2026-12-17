# 타슈 대여이력으로 대여소 쏠림(불균형) 확인
# 데이터: 공공데이터포털 15137219 (대전교통공사, 2025-12 ~ 2026-10)
# 사용: python tashu_imbalance.py <zip 경로> <결과 json 경로>
import sys, io, csv, json, zipfile
from collections import Counter, defaultdict
from datetime import datetime
from multiprocessing import Pool


def work(args):
    zpath, idx = args
    z = zipfile.ZipFile(zpath)
    info = z.infolist()[idx]
    out_h, in_h = Counter(), Counter()      # (대여소, 시) 평일
    day_out, day_in = Counter(), Counter()  # (대여소, 날짜) 평일
    am_od = Counter()                       # 평일 07~09시 (출발, 도착)
    names = {}
    last = {}                               # 자전거 -> 직전 반납 대여소
    moved_from, moved_to = Counter(), Counter()
    rows = wk_rows = moved = chained = 0
    with z.open(info) as f:
        r = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
        next(r)
        for row in r:
            if len(row) < 19:
                continue
            bike, t1, s1, n1, t2, s2, n2 = row[0], row[1], row[2], row[3], row[9], row[10], row[11]
            rows += 1
            names[s1] = (n1, row[6], row[7])
            if s2:
                names[s2] = (n2, row[14], row[15])
            # 사람이 타지 않고 옮겨진 자전거: 직전 반납 대여소와 이번 대여 대여소가 다름
            p = last.get(bike)
            if p is not None:
                chained += 1
                if p != s1:
                    moved += 1
                    moved_from[p] += 1
                    moved_to[s1] += 1
            if s2:
                last[bike] = s2
            try:
                d1 = datetime.strptime(t1, "%Y-%m-%d %H:%M:%S")
            except ValueError:
                continue
            if d1.weekday() < 5:
                wk_rows += 1
                out_h[(s1, d1.hour)] += 1
                day_out[(s1, t1[:10])] += 1
                if s2 and 7 <= d1.hour <= 9:
                    am_od[(s1, s2)] += 1
            if s2 and t2:
                try:
                    d2 = datetime.strptime(t2, "%Y-%m-%d %H:%M:%S")
                except ValueError:
                    continue
                if d2.weekday() < 5:
                    in_h[(s2, d2.hour)] += 1
                    day_in[(s2, t2[:10])] += 1
    return dict(rows=rows, wk_rows=wk_rows, moved=moved, chained=chained, out_h=out_h, in_h=in_h,
                day_out=day_out, day_in=day_in, names=names, moved_from=moved_from,
                moved_to=moved_to, am_od=am_od)


def main():
    zpath, outpath = sys.argv[1], sys.argv[2]
    n = len(zipfile.ZipFile(zpath).infolist())
    with Pool(min(n, 6)) as p:
        res = p.map(work, [(zpath, i) for i in range(n)])
    out_h, in_h, day_out, day_in = Counter(), Counter(), Counter(), Counter()
    moved_from, moved_to, am_od, names = Counter(), Counter(), Counter(), {}
    tot = Counter()
    for x in res:
        for k in ("rows", "wk_rows", "moved", "chained"):
            tot[k] += x[k]
        out_h.update(x["out_h"]); in_h.update(x["in_h"])
        day_out.update(x["day_out"]); day_in.update(x["day_in"])
        moved_from.update(x["moved_from"]); moved_to.update(x["moved_to"])
        am_od.update(x["am_od"]); names.update(x["names"])
    days = sorted({d for _, d in day_out})
    nd = len(days)
    st = {}
    for sid, (nm, gu, dong) in names.items():
        o = [out_h[(sid, h)] for h in range(24)]
        i = [in_h[(sid, h)] for h in range(24)]
        am = sum(i[7:10]) - sum(o[7:10])     # 오전 순유입(+쌓임, -빠짐)
        pm = sum(i[17:20]) - sum(o[17:20])
        st[sid] = dict(name=nm, gu=gu, dong=dong, out=sum(o), inn=sum(i),
                       am_net=am / nd, pm_net=pm / nd, day_net=(sum(i) - sum(o)) / nd,
                       am_out=sum(o[7:10]) / nd, am_in=sum(i[7:10]) / nd,
                       pm_out=sum(o[17:20]) / nd, pm_in=sum(i[17:20]) / nd,
                       moved_from=moved_from[sid], moved_to=moved_to[sid],
                       hour_net=[(i[h] - o[h]) / nd for h in range(24)])
    # 하루 단위: 사람 이동만으로 생긴 대여소별 순증감의 절댓값 합 / 2 = 되돌려야 하는 대수(하한)
    per_day = defaultdict(lambda: Counter())
    for (sid, d), v in day_in.items():
        per_day[d][sid] += v
    for (sid, d), v in day_out.items():
        per_day[d][sid] -= v
    daily_gap = {d: sum(abs(v) for v in c.values()) / 2 for d, c in per_day.items()}
    json.dump(dict(total=dict(tot), weekdays=nd, first=days[0], last=days[-1], stations=st,
                   daily_gap=daily_gap,
                   am_od=[[a, b, c] for (a, b), c in am_od.most_common(300)]),
              open(outpath, "w", encoding="utf-8"), ensure_ascii=False)
    print("done", dict(tot), nd, days[0], days[-1], len(st))


if __name__ == "__main__":
    main()
