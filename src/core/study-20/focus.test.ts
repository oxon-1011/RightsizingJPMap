import { describe, expect, it } from "vitest";
import {
  destinationOf,
  type Focus,
  type FocusSources,
  formatFocusHash,
  fromBaseZoom,
  parseFocusHash,
  toBaseZoom,
} from "./focus";
import { fireFacility, hospital } from "./test-support";

const HASH_A = "ac3def800cdd3061475c0bb154ef9e31132b85027346b05e461bb9cc5b844973";
const HASH_B = "71acbb541dfa4aa1b08903e2177815897111fb67135e8db5a20a975b983a609a";

const sources: FocusSources = {
  facilities: {
    fire: [fireFacility(0), fireFacility(1, { ids: [HASH_A, HASH_B], lon: 138.1, lat: 36.4 })],
    medical: [hospital(0, { ids: ["2011202066038"] }), hospital(1, { ids: ["201120206603"] })],
  },
  areas: [{ name: "佐久", position: [138.4, 36.2], bounds: [138, 35.9, 138.7, 36.4], outline: [] }],
};

const parse = (hash: string) => parseFocusHash(hash, "at", sources);
const format = (hash: string, focus: Focus | null) =>
  formatFocusHash(hash, "at", focus, sources.facilities);

describe("parseFocusHash と formatFocusHash", () => {
  it("書いたものを読むと、同じものに戻る", () => {
    const all: readonly Focus[] = [
      { kind: "fire", idx: 1 },
      { kind: "medical", idx: 0 },
      { kind: "medical", idx: 1 },
      { kind: "area", name: "佐久" },
    ];
    for (const focus of all) expect(parse(format("#map=9/36/138", focus))).toEqual(focus);
  });

  it("番号でなく、データを書き出し直しても変わらない ID と名前を書く", () => {
    expect(format("", { kind: "medical", idx: 0 })).toBe("#at=medical:2011202066038");
    expect(format("", { kind: "fire", idx: 1 })).toBe("#at=fire:ac3def800cdd3");
    expect(format("", { kind: "area", name: "佐久" })).toBe("#at=area:%E4%BD%90%E4%B9%85");
  });

  it("同じ場所の施設をまとめた拠点は、どの施設の ID でも指せる", () => {
    expect(parse(`#at=fire:${HASH_B.slice(0, 13)}`)).toEqual({ kind: "fire", idx: 1 });
  });

  it("符号にしていない日本語の圏域の名前も読む", () => {
    expect(parse("#at=area:佐久")).toEqual({ kind: "area", name: "佐久" });
  });

  it("形が違うものと、データにないものは読まない", () => {
    for (const hash of [
      "",
      "#at=",
      "#at=medical",
      "#at=medical:",
      "#at=medical:9999999999999",
      "#at=medical:2011202",
      "#at=clinic:2011202066038",
      "#at=area:名古屋",
      "#at=area:%E4%BD",
    ]) {
      expect(parse(hash), hash).toBeNull();
    }
  });

  it("null なら取り除き、地図の位置は残す", () => {
    expect(format("#map=9/36/138&at=area:x", null)).toBe("#map=9/36/138");
  });
});

describe("destinationOf", () => {
  it("施設はその点、圏域はその範囲にする", () => {
    expect(destinationOf({ kind: "fire", idx: 1 }, sources)).toEqual({
      kind: "point",
      position: [138.1, 36.4],
    });
    expect(destinationOf({ kind: "area", name: "佐久" }, sources)).toEqual({
      kind: "bounds",
      bounds: [138, 35.9, 138.7, 36.4],
    });
    expect(destinationOf({ kind: "fire", idx: 9 }, sources)).toBeNull();
  });
});

describe("URL のズーム", () => {
  it("幅が半分の地図では、同じ範囲を映すズームが 1 小さい", () => {
    const at1920 = { zoom: 12, lat: 36, lon: 138, bearing: 0 };
    expect(fromBaseZoom(at1920, 1920).zoom).toBe(12);
    expect(fromBaseZoom(at1920, 960).zoom).toBe(11);
    expect(toBaseZoom({ ...at1920, zoom: 11 }, 960)).toEqual(at1920);
  });
});
