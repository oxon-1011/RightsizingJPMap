// Ctrl（macOS では Command）+ K で、パレットを開く（D19）。

import { useEffect } from "react";
import { isMacPlatform, isPlaceSearchShortcut } from "./keyboard";

/** キーを押すたびに onOpen を呼ぶ。onOpen が変わると聞き直すので、部品の外の関数か、useCallback で包んだ関数を渡す */
export const usePaletteShortcut = (onOpen: () => void): void => {
  useEffect(() => {
    const isMac = isMacPlatform(navigator.platform);
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isPlaceSearchShortcut(e, isMac)) {
        e.preventDefault();
        onOpen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpen]);
};
