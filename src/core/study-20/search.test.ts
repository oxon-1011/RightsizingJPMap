import { describe, expect, it } from "vitest";
import { buildSearchIndex, searchItems } from "./search";
import { fireFacility, hospital } from "./test-support";

const area = (name: string) =>
  ({ name, position: [138, 36], bounds: [137, 35, 139, 37], outline: [] }) as const;

const index = buildSearchIndex({
  areas: [area("長野"), area("佐久")],
  facilities: {
    fire: [
      fireFacility(0, { name: "南部消防署", hqName: "佐久広域連合消防本部" }),
      fireFacility(1, { name: "南部消防署", hqName: "北アルプス広域消防本部" }),
      fireFacility(2, { name: "長野市消防局", hqName: "長野市消防局", type: "hq" }),
    ],
    medical: [
      hospital(0, {
        name: "長野県厚生農業協同組合連合会　佐久総合病院　佐久医療センター",
        address: "長野県佐久市中込",
      }),
      hospital(1, { name: "桔梗ケ原病院", address: "長野県塩尻市宗賀" }),
      hospital(2, { name: "ナカジマ外科病院" }),
    ],
  },
});

const names = (input: string): readonly string[] => searchItems(index, input).map((i) => i.name);

describe("searchItems", () => {
  it("入力が空なら、候補を出さない", () => {
    expect(names("")).toEqual([]);
    expect(names("　 ")).toEqual([]);
  });

  it("圏域は「医療圏」を付けた名前で、二次医療圏としても探せる", () => {
    expect(searchItems(index, "長野医療圏")).toEqual([
      { focus: { kind: "area", name: "長野" }, name: "長野医療圏", note: "二次医療圏" },
    ]);
    expect(names("二次医療圏")).toEqual(["長野医療圏", "佐久医療圏"]);
  });

  it("名前の語のはじめに一致するもの、名前の途中、消防本部の名前の順に並べる", () => {
    expect(names("佐久")).toEqual([
      "佐久医療圏",
      "長野県厚生農業協同組合連合会　佐久総合病院　佐久医療センター",
      "南部消防署",
    ]);
    expect(names("病院")).toEqual([
      "桔梗ケ原病院",
      "ナカジマ外科病院",
      "長野県厚生農業協同組合連合会　佐久総合病院　佐久医療センター",
    ]);
  });

  it("同じ名前の署は、消防本部の名前を足して絞れて、添える言葉で見分けられる", () => {
    expect(searchItems(index, "南部").map((i) => i.note)).toEqual([
      "佐久広域連合消防本部",
      "北アルプス広域消防本部",
    ]);
    expect(searchItems(index, "アルプス 南部").map((i) => i.focus)).toEqual([
      { kind: "fire", idx: 1 },
    ]);
  });

  it("署の名前を持たない消防本部には種別を、病院には県名を省いた所在地を添える", () => {
    expect(searchItems(index, "長野市消防局")[0]?.note).toBe("消防本部");
    expect(searchItems(index, "桔梗")[0]?.note).toBe("塩尻市宗賀");
  });

  it("全角と半角、「ヶ」と「ケ」、名前の中の空白の違いを無視する", () => {
    expect(names("ﾅｶｼﾞﾏ")).toEqual(["ナカジマ外科病院"]);
    expect(names("桔梗ヶ原")).toEqual(["桔梗ケ原病院"]);
    expect(names("佐久総合病院佐久医療")).toHaveLength(1);
  });

  it("一致するものがなければ、空を返す", () => {
    expect(names("名古屋")).toEqual([]);
  });
});
