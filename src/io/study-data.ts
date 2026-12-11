// 検討ページ（study-20）のデータの読み込み。JSON の取得と、DuckDB の結果を列ごとの配列で取り出すことだけを扱う。

import { err, ok, type Result } from "../core/result";
import type { BytesError } from "./bytes";
import type { DuckDb, DuckDbError } from "./duckdb";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** URL の JSON を読む。中身の検査は、呼び出し側が core の関数で行う */
export const fetchJson = async (url: string): Promise<Result<unknown, BytesError>> => {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return err({ kind: "read-failed", message: `HTTP ${response.status}` });
    }
    const value: unknown = await response.json();
    return ok(value);
  } catch (e) {
    return err({ kind: "read-failed", message: messageOf(e) });
  }
};

/** 問い合わせの結果の列。数の列は型付き配列、文字列の列などは普通の配列になる */
export type ColumnTable = {
  readonly numRows: number;
  readonly columns: ReadonlyMap<string, unknown>;
};

/**
 * SQL を実行し、結果を列ごとの配列で返す。数の列は、Arrow の持つ型付き配列をそのまま返す。
 * NULL を含む列を渡さないこと（型付き配列では NULL を表せない）。SQL の側で coalesce しておく。
 * 型の検査は、呼び出し側が core の関数で行う。
 */
export const queryColumns = async (
  duck: DuckDb,
  sql: string,
): Promise<Result<ColumnTable, DuckDbError>> => {
  try {
    const table = await duck.conn.query(sql);
    const columns = new Map<string, unknown>();
    table.schema.fields.forEach((field, index) => {
      columns.set(field.name, table.getChildAt(index)?.toArray());
    });
    return ok({ numRows: table.numRows, columns });
  } catch (e) {
    return err({ kind: "query-failed", sql, message: messageOf(e) });
  }
};
