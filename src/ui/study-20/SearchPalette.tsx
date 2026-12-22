// 検討ページの検索。Ctrl（macOS では Command）+ K でパレットを開き、病院、消防の施設、二次医療圏を名前で探して、地図をそこへ動かす。

import { useCallback, useMemo, useState } from "react";
import { study, useStudyStore } from "../../app/study-20/instance";
import { FACILITY_MARK_URLS } from "../../core/study-20/marks";
import { buildSearchIndex, type SearchItem, searchItems } from "../../core/study-20/search";
import { CommandPalette } from "../CommandPalette";
import type { PaletteRow } from "../palette";
import { usePaletteShortcut } from "../use-palette-shortcut";

type Search = { readonly query: string; readonly activeIndex: number };

const EMPTY: Search = { query: "", activeIndex: -1 };

const rowOf = ({ focus, name, note }: SearchItem): PaletteRow =>
  focus.kind === "area"
    ? { key: `area:${focus.name}`, name, note }
    : {
        key: `${focus.kind}:${focus.idx}`,
        name,
        note,
        icon: FACILITY_MARK_URLS[focus.kind].normal,
      };

export const SearchPalette = () => {
  /** null なら閉じている */
  const [search, setSearch] = useState<Search | null>(null);
  const facilities = useStudyStore((s) => s.facilitiesByKind);
  const areas = useStudyStore((s) => s.medicalAreas);
  const loading = useStudyStore((s) => s.status.kind === "loading");
  const index = useMemo(() => buildSearchIndex({ facilities, areas }), [facilities, areas]);
  usePaletteShortcut(useCallback(() => setSearch((s) => s ?? EMPTY), []));
  if (search === null) return null;
  const items = searchItems(index, search.query);
  return (
    <CommandPalette
      label="病院、消防の施設、二次医療圏を探す"
      inputLabel="病院、消防の施設、二次医療圏の名前"
      hint="病院、消防の施設、二次医療圏の名前の一部を入れる"
      className="absolute inset-x-4 top-32 z-40"
      query={search.query}
      items={items.map(rowOf)}
      activeIndex={search.activeIndex}
      loading={loading}
      onQueryChange={(query) => setSearch({ query, activeIndex: -1 })}
      onActiveIndexChange={(activeIndex) => setSearch((s) => s && { ...s, activeIndex })}
      onSelect={(i) => {
        const item = items[i];
        if (item === undefined) return;
        setSearch(null);
        study.focusOn(item.focus);
      }}
      onClose={() => setSearch(null)}
    />
  );
};
