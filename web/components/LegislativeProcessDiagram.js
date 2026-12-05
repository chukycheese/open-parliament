import { PROC_STATUS_GROUPS } from "@/lib/billStatus.mjs";
import {
  PROCESS_BRANCHES,
  PROCESS_EXITS,
  PROCESS_STAGES,
} from "@/lib/legislativeProcess.mjs";

/*
 * 대한민국 국회 입법 절차를 순수 SVG + CSS로 그린다(외부 라이브러리 없음).
 * 세로 흐름 한 장으로 만들어 viewBox(360) 폭이 그대로 모바일 화면에 맞고,
 * 데스크톱에서는 max-width로만 키워 글자 크기가 과해지지 않게 한다.
 * 색은 모두 CSS 변수(--status-*)라 라이트·다크 모드가 함께 바뀐다.
 */

const W = 360;
const PAD = 14;
const BOX_W = W - PAD * 2;
const STAGE_H = 56;
const ARROW = 22;
const BRANCH_TITLE_H = 22;
const BRANCH_ITEM_H = 32;
const BRANCH_PAD_BOTTOM = 12;
const EXIT_H = 62;
const TOP = 10;
const BOTTOM = 10;

const branchHeight = (count) =>
  BRANCH_TITLE_H + count * BRANCH_ITEM_H + BRANCH_PAD_BOTTOM;

const inkClass = (key) => `ld-ink-${key}`;

function layout() {
  const branchAfter = new Map(PROCESS_BRANCHES.map((branch) => [branch.after, branch]));
  const blocks = [];
  let y = TOP;
  let first = true;

  const place = (height) => {
    if (!first) y += ARROW;
    first = false;
    const blockY = y;
    y += height;
    return blockY;
  };

  PROCESS_STAGES.forEach((stage) => {
    blocks.push({ type: "stage", stage, y: place(STAGE_H), h: STAGE_H });

    const branch = branchAfter.get(stage.id);
    if (branch) {
      const h = branchHeight(branch.items.length);
      blocks.push({ type: "branch", branch, y: place(h), h });
    }
  });

  blocks.push({ type: "exit", y: place(EXIT_H), h: EXIT_H });

  return { blocks, height: y + BOTTOM };
}

const { blocks, height } = layout();

function Arrow({ from, to }) {
  return (
    <path
      className="ld-arrow"
      d={`M${W / 2} ${from} L${W / 2} ${to - 3}`}
      markerEnd="url(#ld-arrowhead)"
    />
  );
}

export default function LegislativeProcessDiagram({ counts = null }) {
  let previousBottom = null;

  return (
    <div className="process-layout">
      <figure className="process-figure">
        <svg
          className="process-svg"
          viewBox={`0 0 ${W} ${height}`}
          role="img"
          aria-labelledby="process-diagram-title process-diagram-desc"
        >
          <title id="process-diagram-title">국회 입법 절차 흐름도</title>
          <desc id="process-diagram-desc">
            발의·접수 → 소관 상임위 심사 → 법사위 체계·자구 심사 → 본회의 심의·표결
            → 정부 이송·공포 순서로 진행되며, 위원회 단계에서는 대안반영폐기와
            폐기로, 본회의에서는 가결과 부결로 갈라지고, 어느 단계에서든 철회와
            임기만료폐기로 끝날 수 있습니다.
          </desc>
          <defs>
            <marker
              id="ld-arrowhead"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L8,4 L0,8 Z" className="ld-arrow-head" />
            </marker>
          </defs>

          {blocks.map((block) => {
            const gap =
              previousBottom != null && block.y > previousBottom
                ? { from: previousBottom, to: block.y }
                : null;
            previousBottom = block.y + block.h;

            if (block.type === "stage") {
              const { stage, y } = block;
              return (
                <g key={stage.id}>
                  {gap ? <Arrow from={gap.from} to={gap.to} /> : null}
                  <rect
                    className="ld-box"
                    x={PAD}
                    y={y}
                    width={BOX_W}
                    height={STAGE_H}
                    rx="12"
                  />
                  <circle className="ld-step-dot" cx={PAD + 24} cy={y + STAGE_H / 2} r="11" />
                  <text
                    className="ld-step-num"
                    x={PAD + 24}
                    y={y + STAGE_H / 2 + 4}
                    textAnchor="middle"
                  >
                    {stage.step}
                  </text>
                  <text className="ld-step-title" x={PAD + 44} y={y + 24}>
                    {stage.title}
                  </text>
                  <text className="ld-step-detail" x={PAD + 44} y={y + 42}>
                    {stage.detail}
                  </text>
                </g>
              );
            }

            if (block.type === "branch") {
              const { branch, y, h } = block;
              return (
                <g key={branch.id}>
                  {gap ? <Arrow from={gap.from} to={gap.to} /> : null}
                  <rect
                    className="ld-branch"
                    x={PAD}
                    y={y}
                    width={BOX_W}
                    height={h}
                    rx="12"
                  />
                  <text className="ld-branch-title" x={PAD + 16} y={y + 20}>
                    {branch.title}
                  </text>
                  {branch.items.map((item, index) => {
                    const labelY = y + 42 + index * BRANCH_ITEM_H;
                    return (
                      <g key={`${branch.id}-${item.label}`}>
                        <circle
                          className={`ld-dot ${inkClass(item.key)}`}
                          cx={PAD + 20}
                          cy={labelY - 4}
                          r="3.5"
                        />
                        <text className="ld-outcome" x={PAD + 32} y={labelY}>
                          <tspan className={inkClass(item.key)}>{item.label}</tspan>
                        </text>
                        <text className="ld-outcome-note" x={PAD + 32} y={labelY + 14}>
                          {item.note}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            }

            return (
              <g key="exit">
                {gap ? <Arrow from={gap.from} to={gap.to} /> : null}
                <rect
                  className="ld-exit"
                  x={PAD}
                  y={block.y}
                  width={BOX_W}
                  height={block.h}
                  rx="12"
                />
                <text className="ld-branch-title" x={PAD + 16} y={block.y + 22}>
                  {PROCESS_EXITS.title}
                </text>
                <text className="ld-outcome" x={PAD + 16} y={block.y + 44}>
                  {PROCESS_EXITS.items.map((item, index) => (
                    <tspan key={item.label} className={inkClass(item.key)}>
                      {index > 0 ? " · " : ""}
                      {item.label}
                    </tspan>
                  ))}
                  <tspan className="ld-ink-muted"> → {PROCESS_EXITS.note}</tspan>
                </text>
              </g>
            );
          })}
        </svg>
        <figcaption className="process-caption">
          부칙·공포 유예 등 예외 절차는 뺀 일반적인 흐름입니다. 색은 아래 처리 상태
          구분과 같습니다.
        </figcaption>
      </figure>

      <div className="process-legend">
        <h3 className="process-legend-title">처리 상태 5분류</h3>
        <dl className="process-legend-list">
          {PROC_STATUS_GROUPS.map((group) => {
            const count = counts ? counts[group.key] : null;
            return (
              <div className={`process-legend-row ${group.tone}`} key={group.key}>
                <dt>
                  <span className="legend-dot" aria-hidden="true" />
                  <span className="process-legend-label">{group.label}</span>
                  {count != null ? (
                    <span className="process-legend-count">
                      {Number(count).toLocaleString("ko-KR")}건
                    </span>
                  ) : null}
                </dt>
                <dd>
                  {group.description}
                  {group.values.length ? (
                    <span className="process-legend-raw"> ({group.values.join(" · ")})</span>
                  ) : (
                    <span className="process-legend-raw"> (처리 결과 미기재)</span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </div>
  );
}
