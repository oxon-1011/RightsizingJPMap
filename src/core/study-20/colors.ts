// 地図のメッシュの色。条件を満たすメッシュを、塗る変数の階級の色で、満たさないメッシュをグレーで塗る。

import { type Classification, classIndex, NO_CLASS } from "../classify/classify";
import { hex, type Rgba } from "../classify/color";
import { MESH_RING_VERTEX_COUNT } from "../mesh/geometry";

/** 条件を満たさないメッシュの色。DADS の SolidGray の 200。消さずに、薄いグレーで残す */
export const OFF_COLOR: Rgba = hex("#cccccc");

/** 条件を満たすが、塗る変数の値がないメッシュの色。DADS の SolidGray の 50 */
export const NO_VALUE_COLOR: Rgba = hex("#f2f2f2");

/**
 * 頂点ごとの RGBA を並べた配列を作る（deck.gl の SolidPolygonLayer に渡す形。src/core/render/mesh.ts と同じ）。
 * values はメッシュごとの値、fail はメッシュごとの「満たさなかった条件」で、0 なら満たす。
 */
export const meshFillColors = (
  values: ArrayLike<number>,
  classification: Classification,
  fail: ArrayLike<number>,
): Uint8Array => {
  const { breaks, colors } = classification;
  const stride = MESH_RING_VERTEX_COUNT * 4;
  const out = new Uint8Array(values.length * stride);
  for (let i = 0; i < values.length; i++) {
    const k = classIndex(values[i] ?? Number.NaN, breaks);
    const [r, g, b, a] =
      (fail[i] ?? 0) !== 0
        ? OFF_COLOR
        : k === NO_CLASS
          ? NO_VALUE_COLOR
          : (colors[k] ?? NO_VALUE_COLOR);
    for (let v = 0; v < MESH_RING_VERTEX_COUNT; v++) {
      const o = i * stride + v * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return out;
};
