// 検索パレットの候補。病院、消防の施設、二次医療圏を、名前の一部で探す。

import type { Focus, FocusSources } from "./focus";
import { type Facility, FIRE_FACILITY_TYPE_LABELS } from "./mesh-table";

export type SearchItem = {
  readonly focus: Focus;
  readonly name: string;
  /** 名前の右に添える言葉。同じ名前の施設（南部消防署など）を見分ける */
  readonly note: string;
};

type IndexedItem = SearchItem & {
  /** 正規化した名前を、空白で区切ったもの。病院の名前は、法人の名前と病院の名前の間に空白を置くことが多い */
  readonly words: readonly string[];
  /** 名前のほかに、入力と突き合わせる言葉。正規化してある */
  readonly extra: string;
};

export type SearchIndex = readonly IndexedItem[];

/** 全角と半角、大文字と小文字、「ヶ」と「ケ」の違いをなくす */
const normalize = (text: string): string =>
  text.normalize("NFKC").toLowerCase().replaceAll("ヶ", "ケ");

const wordsOf = (text: string): readonly string[] =>
  normalize(text)
    .split(/\s+/u)
    .filter((word) => word !== "");

const facilityItem = (facility: Facility): IndexedItem => {
  const { kind, idx, name } = facility;
  const common = { focus: { kind, idx }, name, words: wordsOf(name) };
  return facility.kind === "fire"
    ? {
        ...common,
        note:
          facility.name === facility.hqName
            ? FIRE_FACILITY_TYPE_LABELS[facility.type]
            : facility.hqName,
        extra: normalize(facility.hqName),
      }
    : { ...common, note: facility.address.replace(/^長野県/u, ""), extra: "" };
};

/** 圏域の名前は、地図の表示と同じに「医療圏」を付ける。市の名前と同じものがあるので、付けないと見分けられない */
const areaItem = (name: string): IndexedItem => ({
  focus: { kind: "area", name },
  name: `${name}医療圏`,
  note: "二次医療圏",
  words: [normalize(`${name}医療圏`)],
  extra: normalize(`${name}二次医療圏`),
});

/** 検索のための索引。圏域、消防の施設、病院の順に並べる */
export const buildSearchIndex = ({ facilities, areas }: FocusSources): SearchIndex => [
  ...areas.map((area) => areaItem(area.name)),
  ...facilities.fire.map(facilityItem),
  ...facilities.medical.map(facilityItem),
];

/** 一致の度合い。0 は名前の語のはじめ、1 は名前の途中、2 は名前のほかの言葉。一致しなければ null */
const rankOf = (item: IndexedItem, query: string): number | null =>
  item.words.some((word) => word.startsWith(query))
    ? 0
    : item.words.some((word) => word.includes(query)) || item.words.join("").includes(query)
      ? 1
      : item.extra.includes(query)
        ? 2
        : null;

/**
 * 入力に一致する候補を、すべて返す。入力を空白で区切ったときは、どの語にも一致するものだけにする。
 * 一致の度合いの順に並べ、同じ度合いの中では、名前の短い順、索引の順にする。入力が空なら、候補を出さない。
 */
export const searchItems = (index: SearchIndex, input: string): readonly SearchItem[] => {
  const queries = wordsOf(input);
  if (queries.length === 0) return [];
  return index
    .flatMap((item) => {
      let worst = 0;
      for (const query of queries) {
        const rank = rankOf(item, query);
        if (rank === null) return [];
        worst = Math.max(worst, rank);
      }
      return [{ item, rank: worst }];
    })
    .sort((a, b) => a.rank - b.rank || a.item.name.length - b.item.name.length)
    .map(({ item: { focus, name, note } }) => ({ focus, name, note }));
};
