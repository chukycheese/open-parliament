import { serializeJsonLd } from "@/lib/structuredData.mjs";

/**
 * JSON-LD를 문서에 싣는 서버 컴포넌트 (이슈 #125).
 * data는 lib/structuredData.mjs 빌더의 반환값(또는 jsonLdGraph 결과)을 그대로 받는다.
 */
export default function JsonLd({ data }) {
  if (!data) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
