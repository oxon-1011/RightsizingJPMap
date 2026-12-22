// 検討ページのテストで使う、値の組み立て。製品のコードからは使わない。

import type { Condition } from "./data";
import type { FireFacility, Hospital, NearestColumns } from "./mesh-table";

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

export const fireFacility = (idx: number, patch: Partial<FireFacility> = {}): FireFacility => ({
  kind: "fire",
  idx,
  ids: [`fire-${idx}`],
  type: "fire_station",
  hqName: "A 消防本部",
  name: `第${idx}消防署`,
  withHq: false,
  lon: 138,
  lat: 36,
  ambulances: 2,
  ambulancesAsOf: "2025-04-01",
  ...patch,
});

export const hospital = (idx: number, patch: Partial<Hospital> = {}): Hospital => ({
  kind: "medical",
  idx,
  ids: [`medical-${idx}`],
  name: `第${idx}病院`,
  address: "長野県長野市",
  lon: 138,
  lat: 36,
  beds: 100,
  asOf: "2026-06-01",
  conditions: [],
  ...patch,
});
