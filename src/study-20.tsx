import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { study } from "./app/study-20/instance";
import { StudyPage } from "./ui/study-20/StudyPage";
import "./ui/styles.css";
import "./ui/charts/charts.css";
import "./ui/study-20/study.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("study-20/index.html に #root の要素がない");
}

// 描く前に、DuckDB の起動とデータの読み込みを始める。失敗は、画面に理由を出す
void study.boot();

createRoot(root).render(
  <StrictMode>
    <StudyPage />
  </StrictMode>,
);
