"use client";

import { useId, useMemo, useRef, useState } from "react";
import { buildEgoGraphLayout } from "@/lib/billRelations.mjs";
import { describeProcStatus } from "@/lib/billStatus.mjs";
import { formatDate, formatProposer } from "@/lib/format";

const RELATION_META = {
  alternative: { label: "대안 연결", dash: "solid-bold" },
  same_law: { label: "같은 법률", dash: "solid" },
  similar: { label: "유사·경쟁안", dash: "dashed" },
  package: { label: "동시 패키지", dash: "dotted" },
};

/**
 * 법안 상세 '연결된 법안 네트워크' 블록 (#155, #157).
 * - 1-hop 인터랙티브 SVG Ego-Graph (포커스/호버 시 하단 요약 프리뷰 연동)
 * - 관계 유형별 접근성 탭(ArrowLeft/ArrowRight/Home/End) + 관련 법안 카드 목록
 * - 조문·요약 기반 인용·영향 법령 칩
 */
export default function BillRelationsBlock({
  bill,
  relations = null,
  alternative = null,
}) {
  const headingId = useId();
  const svgTitleId = useId();
  const tabBaseId = useId();
  const tabRefs = useRef(new Map());

  const sameLaw = relations?.same_law ?? [];
  const similar = relations?.similar ?? [];
  const pkg = relations?.package ?? [];
  const citedLaws = relations?.cited_laws ?? [];

  const graph = useMemo(
    () => buildEgoGraphLayout(bill, relations, alternative, { maxNodes: 10 }),
    [bill, relations, alternative],
  );

  const tabs = useMemo(() => {
    const groups = [];
    if (sameLaw.length > 0) {
      const total = relations?.same_law_total ?? sameLaw.length;
      groups.push({
        key: "same_law",
        label: `같은 법률 (${total})`,
        items: sameLaw.map((item) => ({ ...item, relationKind: "same_law" })),
      });
    }
    if (similar.length > 0) {
      groups.push({
        key: "similar",
        label: `유사·경쟁안 (${similar.length})`,
        items: similar.map((item) => ({ ...item, relationKind: "similar" })),
      });
    }
    if (pkg.length > 0) {
      const total = relations?.package_total ?? pkg.length;
      groups.push({
        key: "package",
        label: `동시 패키지 (${total})`,
        items: pkg.map((item) => ({ ...item, relationKind: "package" })),
      });
    }

    if (groups.length === 0) return [];

    const dedupAll = [];
    const seen = new Set();
    for (const group of groups) {
      for (const item of group.items) {
        if (seen.has(item.bill_id)) continue;
        seen.add(item.bill_id);
        dedupAll.push(item);
      }
    }

    if (groups.length === 1) return groups;
    return [
      { key: "all", label: `전체 (${dedupAll.length})`, items: dedupAll },
      ...groups,
    ];
  }, [sameLaw, similar, pkg, relations?.same_law_total, relations?.package_total]);

  const [selectedTab, setSelectedTab] = useState(() => tabs[0]?.key ?? "all");
  const activeTabKey = tabs.some((t) => t.key === selectedTab)
    ? selectedTab
    : (tabs[0]?.key ?? "");
  const activeTab = tabs.find((t) => t.key === activeTabKey) ?? null;

  const [activeNodeId, setActiveNodeId] = useState(
    () => graph.nodes[0]?.bill_id ?? "",
  );
  const previewNode =
    graph.nodes.find((n) => n.bill_id === activeNodeId) ?? graph.nodes[0] ?? null;

  if (!graph.nodes.length && !tabs.length && !citedLaws.length) {
    return null;
  }

  const handleTabKeyDown = (event, index) => {
    if (!tabs.length) return;
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      nextIdx = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx < 0) return;

    event.preventDefault();
    const target = tabs[nextIdx];
    setSelectedTab(target.key);
    tabRefs.current.get(target.key)?.focus();
  };

  const activeEdgeKinds = Object.entries(graph.counts)
    .filter(([, count]) => count > 0)
    .map(([kind]) => kind);

  return (
    <section className="section bill-relations" aria-labelledby={headingId}>
      <h2 id={headingId}>연결된 법안 네트워크</h2>
      <p className="subtle bill-relations-intro">
        같은 법률 개정안, 유사·경쟁 법안, 같은 날 함께 발의한 패키지 법안과 인용 법령을 규칙 기반으로 묶었습니다.
      </p>

      {graph.nodes.length > 0 ? (
        <figure className="bill-graph-figure">
          <div className="bill-graph-legend" aria-label="관계 선 유형 범례">
            {activeEdgeKinds.map((kind) => (
              <span key={kind} className={`bill-graph-legend-item kind-${kind}`}>
                <span className={`bill-graph-swatch swatch-${kind}`} aria-hidden="true" />
                <span>{RELATION_META[kind]?.label}</span>
              </span>
            ))}
          </div>

          <div className="bill-graph-canvas">
            <svg
              className="bill-graph-svg"
              viewBox={`0 0 ${graph.width} ${graph.height}`}
              role="img"
              aria-labelledby={svgTitleId}
            >
              <title id={svgTitleId}>
                {`${bill?.bill_name || "이 법안"}과 직접 연결된 법안 ${graph.nodes.length}건 관계도`}
              </title>

              {graph.edges.map((edge) => {
                const isActive = previewNode?.bill_id === edge.targetId;
                return (
                  <line
                    key={edge.id}
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                    className={`bill-graph-edge edge-${edge.kind}${isActive ? " is-active" : ""}`}
                  />
                );
              })}

              {graph.nodes.map((node) => {
                const isActive = previewNode?.bill_id === node.bill_id;
                return (
                  <a
                    key={node.bill_id}
                    href={node.href}
                    className={`bill-graph-node-link kind-${node.kind}${isActive ? " is-active" : ""}`}
                    aria-label={`${RELATION_META[node.kind]?.label || "연결"}: ${node.bill_name}`}
                    onMouseEnter={() => setActiveNodeId(node.bill_id)}
                    onFocus={() => setActiveNodeId(node.bill_id)}
                  >
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={isActive ? 11 : 9}
                      className={`bill-graph-node kind-${node.kind}`}
                    />
                    <text
                      x={node.x + node.labelDx}
                      y={node.y + node.labelDy}
                      textAnchor={node.textAnchor}
                      className="bill-graph-node-label"
                    >
                      {node.label}
                    </text>
                  </a>
                );
              })}

              <g className="bill-graph-center">
                <circle
                  cx={graph.center.x}
                  cy={graph.center.y}
                  r={14}
                  className="bill-graph-center-dot"
                />
                <rect
                  x={graph.center.x - 86}
                  y={graph.center.y + 20}
                  width={172}
                  height={26}
                  rx={6}
                  className="bill-graph-center-pill"
                />
                <text
                  x={graph.center.x}
                  y={graph.center.y + 37}
                  textAnchor="middle"
                  className="bill-graph-center-label"
                >
                  현재 법안
                </text>
              </g>
            </svg>
          </div>

          {previewNode ? (
            <div className="bill-rel-preview" aria-live="polite">
              <div className="bill-rel-preview-main">
                <span className={`badge bill-rel-kind-badge kind-${previewNode.kind}`}>
                  {RELATION_META[previewNode.kind]?.label || "연결"}
                </span>
                <a href={previewNode.href} className="bill-rel-preview-title">
                  {previewNode.bill_name}
                </a>
              </div>
              <div className="bill-rel-preview-meta">
                {previewNode.propose_date ? (
                  <span>{formatDate(previewNode.propose_date)} 발의</span>
                ) : null}
                {previewNode.proposer ? (
                  <span>{formatProposer(previewNode.proposer)}</span>
                ) : null}
                {previewNode.shared?.length ? (
                  <span>공통: {previewNode.shared.join(" · ")}</span>
                ) : null}
                <a href={previewNode.href} className="bill-rel-preview-go">
                  보기 →
                </a>
              </div>
            </div>
          ) : null}

          <figcaption className="bill-graph-caption">
            직접 연결된 법안 {graph.nodes.length}건 · 노드에 마우스를 올리거나 키보드로 포커스하면 요약을 확인하고 이동할 수 있습니다.
          </figcaption>
        </figure>
      ) : null}

      {tabs.length > 0 && activeTab ? (
        <div className="bill-rel-tabs">
          <div
            className="bill-rel-tablist"
            role="tablist"
            aria-label="연결된 법안 분류"
          >
            {tabs.map((tab, index) => {
              const selected = tab.key === activeTab.key;
              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.key, el);
                    else tabRefs.current.delete(tab.key);
                  }}
                  type="button"
                  id={`${tabBaseId}-tab-${tab.key}`}
                  role="tab"
                  className="bill-rel-tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setSelectedTab(tab.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            aria-labelledby={`${tabBaseId}-tab-${activeTab.key}`}
            className="bill-rel-panel"
          >
            <ul className="bill-rel-list">
              {activeTab.items.map((item) => {
                const status = describeProcStatus(item.proc_result);
                return (
                  <li key={`${item.relationKind}-${item.bill_id}`} className="bill-rel-card">
                    <div className="bill-rel-card-head">
                      <a href={item.href} className="bill-rel-card-title">
                        {item.bill_name}
                      </a>
                    </div>
                    <div className="badges">
                      <span className={`badge bill-rel-kind-badge kind-${item.relationKind}`}>
                        {RELATION_META[item.relationKind]?.label}
                      </span>
                      {item.propose_date ? (
                        <span className="badge">{formatDate(item.propose_date)} 발의</span>
                      ) : null}
                      {item.proposer ? (
                        <span className="badge">{formatProposer(item.proposer)}</span>
                      ) : null}
                      {item.proposer_party ? (
                        <span className="badge">{item.proposer_party}</span>
                      ) : null}
                      <span className={`badge vote-badge ${status.tone}`}>
                        {status.isPending ? "계류" : status.label}
                      </span>
                    </div>
                    {item.shared?.length ? (
                      <p className="subtle bill-rel-shared">
                        공통 키워드: {item.shared.join(" · ")}
                      </p>
                    ) : null}
                    {item.one_line_summary ? (
                      <p className="subtle bill-rel-summary">{item.one_line_summary}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {activeTab.key === "same_law" &&
            relations?.base_law &&
            (relations?.same_law_total ?? 0) > sameLaw.length ? (
              <p className="subtle bill-rel-more">
                <a href={`/bills/?q=${encodeURIComponent(relations.base_law)}`}>
                  {relations.base_law} 개정안 {relations.same_law_total + 1}건 전체 보기 →
                </a>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {citedLaws.length > 0 ? (
        <div className="bill-cited-laws">
          <span className="bill-cited-label">인용·영향 법령</span>
          <div className="bill-cited-chips">
            {citedLaws.map((law) => (
              <a
                key={law.name}
                href={`/bills/?q=${encodeURIComponent(law.name)}`}
                className="bill-cited-chip"
              >
                <span>{law.name}</span>
                {law.bill_count > 0 ? (
                  <span className="bill-cited-count">{law.bill_count}</span>
                ) : null}
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
