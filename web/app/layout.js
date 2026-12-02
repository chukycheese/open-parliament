import "./globals.css";

export const metadata = {
  title: {
    default: "국회 법안 브리프",
    template: "%s · 국회 법안 브리프",
  },
  description:
    "22대 국회에 새로 발의된 법안을 원문 근거와 함께 요약해 보여주는 의정 모니터링 서비스입니다.",
  alternates: {
    types: {
      "application/rss+xml": [
        {
          url: "/feed.xml",
          title: "OpenParliament — 국회 법안 브리프",
        },
      ],
    },
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
