import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // API 라우트가 fs 로 읽는 데이터 파일을 배포 묶음에 포함한다
  outputFileTracingIncludes: { "/api/**/*": ["./data/foods.json", "./data/prices.json"] },
  // 첫 화면 = 동료 화면(v197) + 우리 자료·기준·식단 짜기·특식 (public/mvp/index.html, 2026-12-17).
  // 이전 화면: 조건입력 SLM v1은 /slm/조건입력_SLM_v1.html, 최종 MVP v2는 /final-mvp.html, 버전 5는 /v5. 동료 원본 비교용: /mvp/v197_화면만.html
  async rewrites() {
    return [{ source: "/", destination: "/mvp/index.html" }];
  },
};

export default nextConfig;
