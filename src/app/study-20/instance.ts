// 検討ページ（study-20）で1つだけ作る study。src/study-20.tsx で boot を呼び、ui の部品はここのフックで読む。

import { useStore } from "zustand";
import { createStudy, type StudyHoverState, type StudyStoreState } from "./study";

export const study = createStudy();

/** ストアの値を読む。selector は、ストアにある値をそのまま返す（呼ぶたびに新しいオブジェクトを作らない） */
export const useStudyStore = <T>(selector: (state: StudyStoreState) => T): T =>
  useStore(study.store, selector);

/** ポインタの下のものを読む。これを読む部品だけが、ポインタを動かすたびに描き直される */
export const useStudyHover = <T>(selector: (state: StudyHoverState) => T): T =>
  useStore(study.hover, selector);
