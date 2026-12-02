import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BILL_CSV_COLUMNS,
  CSV_BOM,
  billsToCsv,
  buildCsvFilename,
  escapeCsvCell,
} from "./csv.js";

describe("csv helpers", () => {
  it("prepends UTF-8 BOM, uses exact header row, and joins rows with CRLF", () => {
    const csv = billsToCsv([
      {
        bill_id: "PRC_1",
        bill_name: "민생안정법",
        proposer: "홍길동",
        propose_date: "2026-11-01",
        proc_result: "원안가결",
        one_line_summary: "민생 지원을 확대한다.",
        tags: ["민생", "복지"],
      },
    ]);

    assert.equal(csv.startsWith(CSV_BOM), true);
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    assert.equal(lines.length, 2);
    assert.equal(
      lines[0],
      "bill_id,bill_name,proposer,propose_date,proc_result,one_line_summary,tags",
    );
    assert.equal(BILL_CSV_COLUMNS.join(","), lines[0]);
    assert.equal(
      lines[1],
      "PRC_1,민생안정법,홍길동,2026-11-01,원안가결,민생 지원을 확대한다.,민생; 복지",
    );
  });

  it("applies RFC 4180 quoting for commas, double quotes, and newlines", () => {
    assert.equal(escapeCsvCell("a,b"), '"a,b"');
    assert.equal(escapeCsvCell('say "hello"'), '"say ""hello"""');
    assert.equal(escapeCsvCell("line1\nline2"), '"line1\nline2"');
    assert.equal(escapeCsvCell("line1\r\nline2"), '"line1\r\nline2"');
  });

  it("preserves Korean text and applies null/empty defaults", () => {
    const csv = billsToCsv([
      {
        bill_id: "PRC_2",
        bill_name: "국민건강보험법 일부개정법률안",
        proposer: null,
        propose_date: undefined,
        proc_result: "",
        one_line_summary: "건강보험 보장성을 강화함.",
        tags: null,
      },
    ]);

    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    assert.equal(
      lines[1],
      "PRC_2,국민건강보험법 일부개정법률안,,,계류,건강보험 보장성을 강화함.,",
    );
  });

  it("neutralizes spreadsheet formula injection", () => {
    assert.equal(escapeCsvCell("=SUM(A1)"), "'=SUM(A1)");
    assert.equal(escapeCsvCell("+cmd"), "'+cmd");
    assert.equal(escapeCsvCell("-1"), "'-1");
    assert.equal(escapeCsvCell("@foo"), "'@foo");
    assert.equal(escapeCsvCell("=1,2"), `"'=1,2"`);
  });

  it("formats local-date CSV filename", () => {
    assert.equal(
      buildCsvFilename(new Date(2026, 11, 2)),
      "open-parliament-bills-2026-12-02.csv",
    );
    assert.equal(
      buildCsvFilename(new Date(2026, 0, 5)),
      "open-parliament-bills-2026-01-05.csv",
    );
  });
});
