"""DuckDB 기반 서빙 데이터 조회 (하이브리드 전환)"""
import json
import duckdb


def get_all_bills(db_path: str = "bills_dlt.duckdb"):
    con = duckdb.connect(db_path, read_only=True)
    table_cols = {
        r[1] for r in con.execute("PRAGMA table_info('analyzed_bills')").fetchall()
    }
    has_key_articles = "key_articles" in table_cols
    extra_col = ", key_articles" if has_key_articles else ""
    rows = con.execute(
        "SELECT bill_id, bill_no, bill_name, proposer, propose_date, detail_link, "
        "proc_result, proc_dt, committee, cmt_proc_result, cmt_proc_dt, committee_dt, "
        "law_proc_dt, law_proc_result, one_line_summary, key_points, "
        "stakeholder_citizens, stakeholder_industry, issues_and_debates, tags, created_at"
        f"{extra_col} FROM analyzed_bills ORDER BY propose_date DESC, created_at DESC"
    ).fetchall()
    cols = [d[0] for d in con.description]
    con.close()
    results = []
    for r in rows:
        d = dict(zip(cols, r))
        entry = {
            "bill_id": d["bill_id"],
            "bill_no": d["bill_no"],
            "bill_name": d["bill_name"],
            "proposer": d["proposer"],
            "propose_date": d["propose_date"],
            "detail_link": d["detail_link"],
            "proc_result": d["proc_result"],
            "proc_dt": d["proc_dt"],
            "committee": d["committee"],
            "cmt_proc_result": d["cmt_proc_result"],
            "cmt_proc_dt": d["cmt_proc_dt"],
            "committee_dt": d["committee_dt"],
            "law_proc_dt": d["law_proc_dt"],
            "law_proc_result": d["law_proc_result"],
            "one_line_summary": d["one_line_summary"],
            "key_points": json.loads(d["key_points"]) if d["key_points"] else [],
            "stakeholder_citizens": d["stakeholder_citizens"],
            "stakeholder_industry": d["stakeholder_industry"],
            "issues_and_debates": d["issues_and_debates"],
            "tags": json.loads(d["tags"]) if d["tags"] else [],
            "created_at": str(d["created_at"]) if d["created_at"] is not None else None,
        }
        if has_key_articles and d.get("key_articles"):
            parsed_articles = json.loads(d["key_articles"])
            if parsed_articles:
                entry["key_articles"] = parsed_articles
        results.append(entry)
    return results


def get_committee_meetings(db_path: str = "bills_dlt.duckdb", bill_id: str = None):
    con = duckdb.connect(db_path, read_only=True)
    if bill_id:
        rows = con.execute(
            "SELECT conf_nm, conf_dt, conf_rslt FROM committee_meetings WHERE bill_id = ? ORDER BY ord",
            [bill_id],
        ).fetchall()
    else:
        rows = con.execute(
            "SELECT bill_id, conf_nm, conf_dt, conf_rslt FROM committee_meetings ORDER BY bill_id, ord"
        ).fetchall()
    con.close()
    if bill_id:
        return [{"nm": r[0], "dt": r[1], "rslt": r[2]} for r in rows]
    return rows
