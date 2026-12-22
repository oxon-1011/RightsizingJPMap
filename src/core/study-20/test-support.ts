// 検討ページのテストで使う、値の組み立て。製品のコードからは使わない。

import type { Condition } from "./data";
import type { NearestColumns } from "./mesh-table";

/** どの傷病でも同じ最寄りの列にしたもの。一部の傷病だけを替えられる */
export const everyCondition = (
  columns: NearestColumns,
  patch: Partial<Record<Condition, NearestColumns>> = {},
): Readonly<Record<Condition, NearestColumns>> => ({
  severe: columns,
  stroke: columns,
  myocardial_infarction: columns,
  aortic_dissection: columns,
  perinatal: columns,
  child: columns,
  ...patch,
});
