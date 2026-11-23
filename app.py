"""
국회 최신 법안 AI 요약 대시보드 (Streamlit)
"""
import os
import streamlit as st
from dotenv import load_dotenv
from db import init_db, get_all_bills, save_bill, is_bill_analyzed
from fetch_bills import get_recent_bills, fetch_bill_text
from summarize_bill import summarize_bill, get_nim_client

load_dotenv()
init_db()

# 페이지 설정
st.set_page_config(
    page_title="국회 법안 AI 브리프 | OpenParliament",
    page_icon="🏛️",
    layout="wide",
    initial_sidebar_state="expanded"
)

# 커스텀 CSS 스타일링
st.markdown("""
<style>
    .main-header {
        font-size: 2.1rem;
        font-weight: 700;
        margin-bottom: 0.2rem;
    }
    .sub-header {
        font-size: 1.05rem;
        color: #555;
        margin-bottom: 1.5rem;
    }
    .bill-card {
        background-color: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 1.2rem;
        margin-bottom: 1rem;
        box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    .badge {
        display: inline-block;
        background-color: #edf2f7;
        color: #2d3748;
        border-radius: 6px;
        padding: 2px 8px;
        font-size: 0.82rem;
        margin-right: 6px;
        font-weight: 500;
    }
    .one-line {
        font-size: 1.05rem;
        font-weight: 600;
        color: #1a202c;
        margin: 0.8rem 0;
        line-height: 1.5;
    }
</style>
""", unsafe_allow_html=True)

# 헤더
st.markdown('<div class="main-header">🏛️ 국회 법안 AI 브리프</div>', unsafe_allow_html=True)
st.markdown('<div class="sub-header">국회에 새로 발의된 법안을 AI(NVIDIA NIM)가 실시간 분석하여 한눈에 읽기 쉽게 전달합니다.</div>', unsafe_allow_html=True)

# 사이드바 컨트롤
with st.sidebar:
    st.header("⚙️ 컨트롤 패널")
    
    assembly_key = os.getenv("ASSEMBLY_API_KEY")
    nvidia_key = os.getenv("NVIDIA_API_KEY")
    model_name = os.getenv("NVIDIA_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
    
    st.caption(f"🤖 AI 모델: `{model_name}`")
    
    fetch_count = st.slider("가져올 최신 법안 수", min_value=1, max_value=10, value=3)
    
    if st.button("🔄 최신 법안 수집 & AI 분석 실행", type="primary", use_container_width=True):
        if not assembly_key or not nvidia_key:
            st.error(".env 파일에 API 키가 설정되지 않았습니다.")
        else:
            with st.spinner("국회 오픈 API에서 최신 법안을 수집하고 있습니다..."):
                try:
                    bills = get_recent_bills(page_size=fetch_count)
                    nim_client = get_nim_client()
                    
                    progress_bar = st.progress(0)
                    new_count = 0
                    
                    for i, b in enumerate(bills):
                        bill_id = b["bill_id"]
                        if is_bill_analyzed(bill_id):
                            continue
                            
                        st.text(f"분석 중: {b['bill_name']}...")
                        text = fetch_bill_text(bill_id)
                        if text:
                            summary = summarize_bill(b["bill_name"], text, client=nim_client)
                            save_bill(b, summary.model_dump())
                            new_count += 1
                        progress_bar.progress((i + 1) / len(bills))
                        
                    progress_bar.empty()
                    st.success(f"성공! {new_count}건의 신규 법안 분석이 완료되었습니다.")
                    st.rerun()
                except Exception as e:
                    st.error(f"분석 중 오류 발생: {e}")

    st.divider()
    st.markdown("""
    **💡 감시 포인트**
    - **시민 영향**: 내 일상, 권리, 비용의 변화
    - **산업 영향**: 규제 완화 혹은 신규 의무
    - **핵심 쟁점**: 법안 통과 시 예상되는 찬반 논점
    """)

# 데이터 로드
bills = get_all_bills()

# 필터 및 검색 바
col_search, col_filter = st.columns([3, 1])
with col_search:
    search_query = st.text_input("🔍 법안명, 의원명, 또는 키워드로 검색", placeholder="예: 소방, 장애인, 편의시설, 용혜인...")
with col_filter:
    proposers = sorted(list(set(b["proposer"] for b in bills if b.get("proposer"))))
    selected_proposer = st.selectbox("발의자 필터", ["전체"] + proposers)

# 필터링 로직
filtered_bills = bills
if selected_proposer != "전체":
    filtered_bills = [b for b in filtered_bills if b["proposer"] == selected_proposer]

if search_query:
    q = search_query.strip().lower()
    filtered_bills = [
        b for b in filtered_bills
        if q in b["bill_name"].lower()
        or q in b["one_line_summary"].lower()
        or q in b["proposer"].lower()
        or any(q in t.lower() for t in b["tags"])
    ]

# 메인 콘텐츠 영역
st.write(f"총 **{len(filtered_bills)}**건의 법안이 분석되어 있습니다.")

if not filtered_bills:
    st.info("조건에 맞는 법안이 없습니다. 사이드바에서 [최신 법안 수집 & AI 분석 실행] 버튼을 눌러보세요!")
else:
    for b in filtered_bills:
        with st.container():
            st.markdown(f"### 📄 {b['bill_name']}")
            
            # 메타 정보 뱃지
            badge_html = f"""
            <div>
                <span class="badge">📅 {b['propose_date']} 발의</span>
                <span class="badge">👤 {b['proposer']}</span>
                <span class="badge">🔢 의안번호 {b['bill_no']}</span>
            </div>
            """
            st.markdown(badge_html, unsafe_allow_html=True)
            
            # 한줄 요약
            st.markdown(f"**📌 핵심:** {b['one_line_summary']}")
            
            # 상세 내용 아코디언
            with st.expander("🔍 세부 분석 및 영향도 보기", expanded=False):
                col1, col2 = st.columns(2)
                with col1:
                    st.markdown("#### 👥 일반 시민에게 미치는 영향")
                    st.write(b["stakeholder_citizens"])
                    
                with col2:
                    st.markdown("#### 🏢 기업 / 산업계에 미치는 영향")
                    st.write(b["stakeholder_industry"])
                
                st.markdown("#### 🔑 주요 개정 골자")
                for pt in b["key_points"]:
                    st.markdown(f"- {pt}")
                    
                st.markdown("#### ⚖️ 찬반 및 잠재적 쟁점")
                st.info(b["issues_and_debates"])
                
                if b.get("detail_link"):
                    st.link_button("🏛️ 국회 의안 원문 페이지 바로가기", b["detail_link"])
            
            # 태그 표시
            if b.get("tags"):
                tags_str = " ".join([f"`{t}`" for t in b["tags"]])
                st.caption(f"태그: {tags_str}")
                
            st.divider()
