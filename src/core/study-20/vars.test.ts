import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isWellFormed } from "../classify/classify";
import {
  AXIS_TICKS,
  axisTicks,
  binColumn,
  binEdge,
  binRangeOf,
  formatBinRange,
  formatPeople,
  formatShare,
  formatValue,
  isTimeVar,
  toBin,
  VAR_KEYS,
  VARS,
  valuePosition,
  varLabel,
} from "./vars";

const keyArb = fc.constantFrom(...VAR_KEYS);

describe("VARS", () => {
  it("どの変数も、ビンの数が Int8Array に収まり、階級と配色の数が合う", () => {
    for (const key of VAR_KEYS) {
      const def = VARS[key];
      expect(def.key).toBe(key);
      expect(def.bins).toBeGreaterThan(0);
      expect(def.bins).toBeLessThanOrEqual(127);
      expect(def.hi).toBeGreaterThan(def.lo);
      expect(isWellFormed(def.classification)).toBe(true);
    }
  });

  it("時間の変数は、見る時間と同じ名前の3つである", () => {
    expect(VAR_KEYS).toEqual(["total", "fire", "medical", "pop", "change", "aging", "demand"]);
    expect(VAR_KEYS.filter(isTimeVar)).toEqual(["total", "fire", "medical"]);
  });

  it("消防からの時間と病院までの時間は、軸とビンが同じで、名前は時間の向きで書き分ける", () => {
    const { key: _fireKey, label: fireLabel, shortLabel: fireShort, ...fireAxis } = VARS.fire;
    const { key: _medicalKey, label, shortLabel, ...medicalAxis } = VARS.medical;
    expect(medicalAxis).toEqual(fireAxis);
    expect([fireLabel, fireShort]).toEqual(["最寄りの消防の施設からの時間", "消防からの時間"]);
    expect([label, shortLabel]).toEqual(["最寄りの病院までの時間", "病院までの時間"]);
  });

  it("総所要時間の軸は 20 分から始まり、90 分までの 35 ビンに、90 分以上の 1 ビンを足す", () => {
    expect(VARS.total).toMatchObject({
      label: "総所要時間",
      shortLabel: "総所要時間",
      unit: "分",
      lo: 20,
      hi: 92,
      bins: 36,
      overflow: { lo: false, hi: true },
    });
    expect(binEdge(VARS.total, 0)).toBe(20);
    expect(binEdge(VARS.total, 35)).toBe(90);
  });

  it("推計搬送人員は対数の軸で、0 人のメッシュは左端のビンに入る", () => {
    expect(VARS.demand).toMatchObject({ log: true, bins: 26, unit: "人/年" });
    expect(toBin(VARS.demand, 0)).toBe(0);
    expect(toBin(VARS.demand, 0.1)).toBe(1);
    expect(toBin(VARS.demand, 1)).toBe(7);
    expect(toBin(VARS.demand, 5000)).toBe(25);
    expect(toBin(VARS.demand, Number.NaN)).toBe(-1);
  });

  it("傷病の名前は、病院までの時間を含む変数にだけ添える", () => {
    expect(varLabel("medical", "stroke")).toBe("最寄りの病院までの時間（脳卒中疑い）");
    expect(varLabel("total", "child")).toBe("総所要時間（小児）");
    expect(varLabel("fire", "stroke")).toBe(VARS.fire.label);
    expect(varLabel("total", "any")).toBe(VARS.total.label);
  });

  it("高齢化率と変化率の階級の区切りは、% の単位である", () => {
    expect(VARS.aging.classification.breaks).toEqual([30, 40, 50, 60, 70]);
    expect(VARS.change.classification.breaks[0]).toBe(-75);
  });
});

describe("toBin", () => {
  it("時間は 2 分ごとのビンに入る", () => {
    expect(toBin(VARS.fire, 0)).toBe(0);
    expect(toBin(VARS.fire, 1.99)).toBe(0);
    expect(toBin(VARS.fire, 2)).toBe(1);
    expect(toBin(VARS.fire, 19.99)).toBe(9);
    expect(toBin(VARS.fire, 20)).toBe(10);
  });

  it("病院までの時間は、消防からの時間と同じビンに入る", () => {
    for (const value of [0, 1.99, 2, 19.99, 20, 59.99, 60, 94.2]) {
      expect(toBin(VARS.medical, value)).toBe(toBin(VARS.fire, value));
    }
  });

  it("総所要時間は、20 分から 2 分ごとのビンに入り、90 分以上は最後のビンに入る", () => {
    expect(toBin(VARS.total, 20)).toBe(0);
    expect(toBin(VARS.total, 21.99)).toBe(0);
    expect(toBin(VARS.total, 22)).toBe(1);
    expect(toBin(VARS.total, 59.9)).toBe(19);
    expect(toBin(VARS.total, 60)).toBe(20);
    expect(toBin(VARS.total, 89.99)).toBe(34);
    expect(toBin(VARS.total, 90)).toBe(35);
    expect(toBin(VARS.total, 200)).toBe(35);
    expect(VARS.total.bins - 1).toBe(35);
  });

  it("軸の外の値は、端のビンに入る", () => {
    expect(toBin(VARS.fire, 94.2)).toBe(VARS.fire.bins - 1);
    expect(toBin(VARS.change, 97)).toBe(VARS.change.bins - 1);
    expect(toBin(VARS.aging, 100)).toBe(VARS.aging.bins - 1);
  });

  it("人口は対数の軸で、1 人未満（0 人を含む）は最初のビン、1 万人以上は最後のビンに入る", () => {
    expect(toBin(VARS.pop, 0)).toBe(0);
    expect(toBin(VARS.pop, 0.4)).toBe(0);
    expect(toBin(VARS.pop, 0.99)).toBe(0);
    expect(toBin(VARS.pop, 1)).toBe(1);
    expect(toBin(VARS.pop, 10)).toBe(7);
    expect(toBin(VARS.pop, 1000)).toBe(19);
    expect(toBin(VARS.pop, 6881)).toBe(24);
    expect(toBin(VARS.pop, 9999)).toBe(24);
    expect(toBin(VARS.pop, 10000)).toBe(25);
    expect(toBin(VARS.pop, 30000)).toBe(25);
  });

  it("軸の外の値のためのビンには、軸の上端から先の値だけが入る", () => {
    expect(toBin(VARS.fire, 59.99)).toBe(29);
    expect(toBin(VARS.fire, 60)).toBe(30);
    expect(toBin(VARS.change, 19.9)).toBe(23);
    expect(toBin(VARS.change, 20)).toBe(24);
  });

  it("値なしは -1 になる", () => {
    for (const key of VAR_KEYS) {
      expect(toBin(VARS[key], Number.NaN)).toBe(-1);
    }
  });

  it("どの値も、0 からビンの数 - 1 までの番号になる", () => {
    fc.assert(
      fc.property(keyArb, fc.double({ noNaN: true }), (key, value) => {
        const bin = toBin(VARS[key], value);
        expect(bin).toBeGreaterThanOrEqual(0);
        expect(bin).toBeLessThan(VARS[key].bins);
      }),
    );
  });

  it("ビンの下端の値は、そのビンに入る", () => {
    for (const key of VAR_KEYS) {
      const def = VARS[key];
      for (let bin = 0; bin < def.bins; bin++) {
        // 対数の軸は、10 のべき乗の誤差で境界の下に落ちないよう、少し内側の値で確かめる
        const inside = (binEdge(def, bin) + binEdge(def, bin + 1)) / 2;
        expect(toBin(def, inside)).toBe(bin);
      }
    }
  });

  it("値が大きいほど、ビンの番号は小さくならない", () => {
    fc.assert(
      fc.property(keyArb, fc.double({ noNaN: true }), fc.double({ noNaN: true }), (key, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(toBin(VARS[key], lo)).toBeLessThanOrEqual(toBin(VARS[key], hi));
      }),
    );
  });
});

describe("binColumn", () => {
  it("列の値を、順にビンの番号にする", () => {
    expect(Array.from(binColumn(VARS.fire, Float32Array.of(0, 21, Number.NaN, 200)))).toEqual([
      0, 10, -1, 30,
    ]);
  });
});

describe("valuePosition", () => {
  it("軸の両端は 0 とビンの数になる", () => {
    expect(valuePosition(VARS.fire, 0)).toBe(0);
    expect(valuePosition(VARS.fire, 60)).toBe(30);
    expect(valuePosition(VARS.fire, 200)).toBe(VARS.fire.bins);
    expect(valuePosition(VARS.fire, 30)).toBe(15);
    expect(valuePosition(VARS.pop, 100)).toBeCloseTo(13, 10);
    expect(valuePosition(VARS.pop, 0)).toBe(0);
    expect(valuePosition(VARS.aging, Number.NaN)).toBeNaN();
  });
});

describe("binRangeOf", () => {
  it("値の範囲を、ビンの番号の範囲にする", () => {
    expect(binRangeOf(VARS.fire, 20, null)).toEqual([10, 30]);
    expect(binRangeOf(VARS.fire, null, 10)).toEqual([0, 4]);
    expect(binRangeOf(VARS.fire, 20, 54)).toEqual([10, 26]);
    expect(binRangeOf(VARS.change, null, -50)).toEqual([0, 9]);
    expect(binRangeOf(VARS.aging, 50, null)).toEqual([10, 19]);
    expect(binRangeOf(VARS.pop, 1000, null)).toEqual([19, 25]);
    expect(binRangeOf(VARS.total, 60, null)).toEqual([20, 35]);
    expect(binRangeOf(VARS.total, null, 40)).toEqual([0, 9]);
    expect(binRangeOf(VARS.medical, 30, null)).toEqual([15, 30]);
  });

  it("範囲に入る値のビンは、返した範囲に入る", () => {
    const [from, to] = binRangeOf(VARS.fire, 20, 54);
    for (const value of [20, 21.5, 53.99]) {
      const bin = toBin(VARS.fire, value);
      expect(bin >= from && bin <= to).toBe(true);
    }
    for (const value of [19.99, 54]) {
      const bin = toBin(VARS.fire, value);
      expect(bin >= from && bin <= to).toBe(false);
    }
  });
});

describe("書式", () => {
  it("ビンの範囲を、値の範囲の文にする", () => {
    expect(formatBinRange(VARS.fire, [10, 26])).toBe("20〜54 分");
    expect(formatBinRange(VARS.fire, [10, 30])).toBe("20 分以上");
    expect(formatBinRange(VARS.fire, [30, 30])).toBe("60 分以上");
    expect(formatBinRange(VARS.fire, [29, 29])).toBe("58〜60 分");
    expect(formatBinRange(VARS.pop, [0, 0])).toBe("1 人未満");
    expect(formatBinRange(VARS.pop, [0, 6])).toBe("10 人未満");
    expect(formatBinRange(VARS.pop, [1, 2])).toBe("1〜2.2 人");
    expect(formatBinRange(VARS.pop, [19, 24])).toBe("1,000〜1万 人");
    expect(formatBinRange(VARS.pop, [19, 25])).toBe("1,000 人以上");
    expect(formatBinRange(VARS.change, [0, 9])).toBe("-100〜-50 %");
    expect(formatBinRange(VARS.change, [20, 24])).toBe("0 %以上");
    expect(formatBinRange(VARS.change, [24, 24])).toBe("+20 %以上");
    expect(formatBinRange(VARS.aging, [10, 19])).toBe("50〜100 %");
  });

  it("総所要時間の範囲は、90 分以上のビンで終わるときに「以上」で書く", () => {
    expect(formatBinRange(VARS.total, [20, 35])).toBe("60 分以上");
    expect(formatBinRange(VARS.total, [35, 35])).toBe("90 分以上");
    expect(formatBinRange(VARS.total, [0, 35])).toBe("20 分以上");
    expect(formatBinRange(VARS.total, [0, 9])).toBe("20〜40 分");
    expect(formatBinRange(VARS.total, [34, 34])).toBe("88〜90 分");
  });

  it("軸の外の値のためのビンの左端の目盛りに、+ を付ける", () => {
    expect(axisTicks(VARS.fire).at(-1)).toEqual({ at: 30, label: "60+" });
    expect(axisTicks(VARS.change).at(-1)).toEqual({ at: 24, label: "+20+" });
    expect(axisTicks(VARS.aging).at(-1)).toEqual({ at: 20, label: "100" });
    expect(axisTicks(VARS.pop)).toEqual([
      { at: 1, label: "1" },
      { at: 7, label: "10" },
      { at: 13, label: "100" },
      { at: 19, label: "1,000" },
      { at: 25, label: "1万+" },
    ]);
    expect(AXIS_TICKS.fire).toEqual(axisTicks(VARS.fire));
    expect(AXIS_TICKS.medical).toEqual(AXIS_TICKS.fire);
  });

  it("総所要時間の目盛りは 20 分から 10 分ごとで、最後の目盛りは「90+」になる", () => {
    expect(AXIS_TICKS.total).toEqual(axisTicks(VARS.total));
    expect(AXIS_TICKS.total.map((t) => t.label)).toEqual([
      "20",
      "30",
      "40",
      "50",
      "60",
      "70",
      "80",
      "90+",
    ]);
    expect(AXIS_TICKS.total.at(0)).toEqual({ at: 0, label: "20" });
    expect(AXIS_TICKS.total.at(-1)).toEqual({ at: 35, label: "90+" });
  });

  it("人数、割合、値を書く", () => {
    expect(formatPeople(1582626)).toBe("158.3万");
    expect(formatPeople(9999.4)).toBe("9,999");
    expect(formatShare(0.5023)).toBe("50.2%");
    expect(formatShare(Number.NaN)).toBe("—");
    expect(formatValue(VARS.change, 12.4)).toBe("+12");
    expect(formatValue(VARS.change, -34.6)).toBe("-35");
    expect(formatValue(VARS.fire, Number.NaN)).toBe("—");
  });
});
