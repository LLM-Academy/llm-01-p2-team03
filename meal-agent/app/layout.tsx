import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "대전 구내식당 주간 점심 식단 설계",
  description: "위탁급식 영양사를 위한 주간 점심 식단·근거 리포트 생성 에이전트",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
