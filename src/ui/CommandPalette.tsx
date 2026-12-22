// コマンドパレット。Ctrl（macOS では Command）+ K で画面の上部に開く（D19、docs/design/ui.md の「コマンドパレット」）。
// 全国の画面（App.tsx）と検討ページ（study-20/SearchPalette.tsx）が使う。並べる行と、選んだときにすることは、使う側が決める。
// 入力欄は DADS の Input に、WAI-ARIA APG の Combobox（候補の一覧つき）の属性を付けて作る。
// 行を選ぶと onSelect、Esc か入力欄の外へ移ると onClose を呼ぶ。

import { useId } from "react";
import { Input } from "./dads/Input";
import { listboxAction } from "./keyboard";
import type { PaletteRow } from "./palette";

type CommandPaletteProps = {
  /** パレットの呼び名。読み上げに使う */
  label: string;
  /** 入力欄に何を入れるか。読み上げに使う */
  inputLabel: string;
  /** 入力が空のときに出す一言。なければ何も出さない */
  hint?: string;
  /** 置く場所のクラス */
  className?: string;
  query: string;
  items: readonly PaletteRow[];
  /** 選んでいる項目の番号。どれも選んでいなければ -1。入力が変わったら、使う側が -1 に戻す */
  activeIndex: number;
  /** 候補のもとになるデータを読み込んでいる途中か */
  loading: boolean;
  onQueryChange: (query: string) => void;
  onActiveIndexChange: (index: number) => void;
  onSelect: (index: number) => void;
  onClose: () => void;
};

/** 一覧の下に出す一言。項目があるときは出さない */
const statusText = (
  query: string,
  count: number,
  loading: boolean,
  hint: string | undefined,
): string | null => {
  if (loading) {
    return "読み込んでいます";
  }
  if (count > 0) {
    return null;
  }
  return query.trim() === "" ? (hint ?? null) : "一致するものがありません";
};

export const CommandPalette = ({
  label,
  inputLabel,
  hint,
  className = "fixed inset-x-4 top-6 z-40",
  query,
  items,
  activeIndex,
  loading,
  onQueryChange,
  onActiveIndexChange,
  onSelect,
  onClose,
}: CommandPaletteProps) => {
  const listboxId = useId();
  const optionId = (index: number): string => `${listboxId}-${index}`;
  const expanded = items.length > 0;
  const status = statusText(query, items.length, loading, hint);

  return (
    <div
      role="dialog"
      aria-label={label}
      className={`mx-auto flex w-140 max-w-[calc(100%-2rem)] flex-col gap-2 rounded-8 bg-white p-4 shadow-3 ${className}`}
      onBlur={(e) => {
        // 入力欄の外（地図など）へ移ったら閉じる。一覧の中を押したときは、押す前に入力欄に戻すので閉じない
        if (!e.currentTarget.contains(e.relatedTarget)) {
          onClose();
        }
      }}
    >
      <Input
        // この欄は利用者が Ctrl + K で開いたときだけ現れるので、開いたらすぐ打てるようにする
        autoFocus={true}
        type="text"
        role="combobox"
        aria-label={inputLabel}
        aria-expanded={expanded}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        blockSize="md"
        className="w-full"
        value={query}
        onChange={(e) => onQueryChange(e.currentTarget.value)}
        onKeyDown={(e) => {
          const action = listboxAction(
            {
              key: e.key,
              ctrlKey: e.ctrlKey,
              metaKey: e.metaKey,
              altKey: e.altKey,
              shiftKey: e.shiftKey,
              isComposing: e.nativeEvent.isComposing,
            },
            activeIndex,
            items.length,
          );
          if (action === null) {
            return;
          }
          e.preventDefault();
          switch (action.type) {
            case "move":
              onActiveIndexChange(action.index);
              // 一覧をスクロールしているとき、選んだ行を見えるところに出す
              document.getElementById(optionId(action.index))?.scrollIntoView({ block: "nearest" });
              return;
            case "select":
              onSelect(action.index);
              return;
            case "close":
              onClose();
              return;
            default: {
              const unreachable: never = action;
              return unreachable;
            }
          }
        }}
      />
      <div
        // 入力を変えたら、一覧の先頭から見せる
        key={query}
        id={listboxId}
        role="listbox"
        aria-label="候補"
        className="flex max-h-112 flex-col overflow-y-auto empty:hidden"
      >
        {items.map((item, index) => {
          const { key, name, note, icon } = item;
          return (
            // 候補の操作は入力欄のキーで受けるので、項目自体にはキーの処理を置かない（APG の Combobox）
            // biome-ignore lint/a11y/useKeyWithClickEvents: キーの操作は入力欄の onKeyDown が受ける
            <div
              key={key}
              id={optionId(index)}
              role="option"
              // 候補にはフォーカスを移さず、入力欄の aria-activedescendant で選んでいる候補を伝える
              tabIndex={-1}
              aria-selected={index === activeIndex}
              className={`flex shrink-0 cursor-pointer items-baseline gap-2 rounded-4 px-3 py-2 ${
                index === activeIndex ? "bg-key-50" : ""
              }`}
              // 押しても入力欄からフォーカスを外さない
              onMouseDown={(e) => e.preventDefault()}
              onPointerMove={() => {
                if (index !== activeIndex) {
                  onActiveIndexChange(index);
                }
              }}
              onClick={() => onSelect(index)}
            >
              {icon !== undefined && (
                <img className="size-4 shrink-0 self-center" src={icon} alt="" />
              )}
              <span className="text-dns-16N-120 text-solid-gray-800">{name}</span>
              {note !== null && (
                <span className="min-w-0 truncate text-oln-14N-100 text-solid-gray-600">
                  {note}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {status !== null && (
        <p role="status" className="px-3 text-oln-14N-100 text-solid-gray-600">
          {status}
        </p>
      )}
    </div>
  );
};
