// 左の列。タイトル、設定（年、メッシュの大きさ、見る時間、しきい値、グラフの縦軸）、いまの条件の一覧、例のボタンを置く。

import type { ReactNode } from "react";
import { study, useStudyStore } from "../../app/study-20/instance";
import { isWeight, NO_CLAUSES, WEIGHTS } from "../../core/study-20/crossfilter";
import {
  CONDITION_CHOICES,
  CONDITION_LABELS,
  FACILITY_KIND_NOUNS,
  isConditionChoice,
  kindsOf,
  MESH_SIZES,
  STUDY20_REGION,
  TIME_MODE_LABELS,
  TIME_MODES,
} from "../../core/study-20/data";
import { YEARS } from "../../core/study-20/sql";
import {
  clauseItems,
  EXAMPLES,
  exampleAvailable,
  type Settings,
  THRESHOLDS,
  withExample,
  withoutClause,
  withSettings,
} from "../../core/study-20/state";
import { Button } from "../dads/Button";
import { Checkbox } from "../dads/Checkbox";
import { Radio } from "../dads/Radio";
import { Select } from "../dads/Select";
import { candidateCount, WEIGHT_LABELS } from "./view";

const set = (patch: Partial<Settings>): void => study.update((s) => withSettings(s, patch));

type FieldProps = { readonly label: string; readonly children: ReactNode };

/** 見出しと入力を1行に並べる欄。列の高さを節約するために、短い入力で使う */
const InlineField = ({ label, children }: FieldProps) => (
  <div className="flex items-center justify-between gap-2">
    <p className="shrink-0 text-dns-14B-130 text-solid-gray-800">{label}</p>
    {children}
  </div>
);

const Field = ({ label, children }: FieldProps) => (
  <div className="flex flex-col gap-1">
    <p className="text-dns-14B-130 text-solid-gray-800">{label}</p>
    {children}
  </div>
);

const FIRST_YEAR = YEARS[0] ?? 2025;
const LAST_YEAR = YEARS[YEARS.length - 1] ?? 2070;

export const SettingsPanel = () => {
  const state = useStudyStore((s) => s.state);
  const facilities = useStudyStore((s) => s.facilitiesByKind);
  const data = useStudyStore((s) => s.data);
  const manifest = useStudyStore((s) => s.manifest);
  const busy = useStudyStore((s) => s.busy);
  const medicalAreasError = useStudyStore((s) => s.medicalAreasError);
  const { settings } = state;
  const items = clauseItems(state, facilities);
  const noTime = data !== null && !data.hasTime[settings.timeMode];

  return (
    <aside className="flex min-h-0 flex-col gap-2.5 overflow-y-auto bg-white p-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-std-20B-150 text-solid-gray-900">到達時間と人口の検討</h1>
        <p className="text-dns-14N-130 text-solid-gray-600">
          {STUDY20_REGION.name}。
          {kindsOf(settings.timeMode)
            .map(
              (kind) =>
                `${FACILITY_KIND_NOUNS[kind]} ${candidateCount(facilities[kind], settings.condition)} か所`,
            )
            .join("、")}
        </p>
      </header>

      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <p className="mr-auto text-dns-14B-130 text-solid-gray-800">推計人口の年</p>
          <p className="text-std-28B-150 text-solid-gray-900 tabular-nums">{settings.year}</p>
          <p className="text-dns-14N-130 text-solid-gray-600">{busy ? "読み込み中" : "年"}</p>
        </div>
        <input
          type="range"
          aria-label="推計人口の年"
          className="w-full accent-key-900"
          min={FIRST_YEAR}
          max={LAST_YEAR}
          step={5}
          value={settings.year}
          onChange={(e) => set({ year: Number(e.currentTarget.value) })}
        />
        <div className="flex justify-between text-oln-14N-100 text-solid-gray-600 tabular-nums">
          <span>{FIRST_YEAR}</span>
          <span>{LAST_YEAR}</span>
        </div>
      </div>

      <InlineField label="メッシュ">
        <div className="flex gap-4">
          {MESH_SIZES.map((size) => (
            <Radio
              key={size}
              name="mesh-size"
              checked={settings.meshSize === size}
              onChange={() => set({ meshSize: size })}
            >
              {size}
            </Radio>
          ))}
        </div>
      </InlineField>

      <Field label="見る時間">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {TIME_MODES.map((mode) => (
            <Radio
              key={mode}
              name="time-mode"
              checked={settings.timeMode === mode}
              onChange={() => set({ timeMode: mode })}
            >
              {TIME_MODE_LABELS[mode]}
            </Radio>
          ))}
        </div>
        {noTime && (
          <p className="text-dns-14N-130 text-solid-gray-600">
            このメッシュの大きさでは、この時間のデータがまだない。
          </p>
        )}
      </Field>

      {/* 傷病は、病院までの時間にだけ効く */}
      {kindsOf(settings.timeMode).includes("medical") && (
        <Field label="対応する病院を選ぶ傷病">
          <Select
            blockSize="sm"
            className="w-full"
            aria-label="対応する病院を選ぶ傷病"
            value={settings.condition}
            onChange={(e) => {
              const condition = e.currentTarget.value;
              if (isConditionChoice(condition)) set({ condition });
            }}
          >
            {CONDITION_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {CONDITION_LABELS[choice]}
              </option>
            ))}
          </Select>
        </Field>
      )}

      <InlineField label="時間のしきい値">
        <Select
          blockSize="sm"
          className="w-full"
          aria-label="時間のしきい値"
          value={settings.thresholdMin}
          onChange={(e) => set({ thresholdMin: Number(e.currentTarget.value) })}
        >
          {THRESHOLDS[settings.timeMode].options.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes} 分以上
            </option>
          ))}
        </Select>
      </InlineField>

      <InlineField label="数えるもの">
        <Select
          blockSize="sm"
          className="w-full"
          aria-label="グラフで数えるもの"
          value={settings.weight}
          onChange={(e) => {
            const weight = e.currentTarget.value;
            if (isWeight(weight)) set({ weight });
          }}
        >
          {WEIGHTS.map((weight) => (
            <option key={weight} value={weight}>
              {WEIGHT_LABELS[weight]}
            </option>
          ))}
        </Select>
      </InlineField>

      <div className="flex flex-col gap-1">
        <Checkbox
          checked={settings.showMedicalAreas}
          onChange={(e) => set({ showMedicalAreas: e.currentTarget.checked })}
        >
          二次医療圏の境界
        </Checkbox>
        {medicalAreasError !== null && (
          <p className="text-dns-14N-130 text-solid-gray-600">
            境界を読めなかった（{medicalAreasError}）
          </p>
        )}
      </div>

      <Field label="いまの条件">
        {items.length === 0 ? (
          <p className="text-dns-14N-130 text-solid-gray-600">
            条件はない。グラフか地図をドラッグして、範囲を選ぶ。
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-1">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start gap-1 rounded-4 bg-solid-gray-50 py-1 pr-1 pl-2"
                >
                  <p className="min-w-0 flex-1 text-dns-14N-130 text-solid-gray-800">
                    <span className="block text-solid-gray-600">{item.label}</span>
                    {item.text}
                  </p>
                  <button
                    type="button"
                    aria-label={`${item.label}の条件を外す`}
                    className="size-6 shrink-0 rounded-4 text-solid-gray-800 hover:bg-solid-gray-100 focus-visible:outline-2 focus-visible:outline-black"
                    onClick={() =>
                      study.update((s) => ({ ...s, clauses: withoutClause(s.clauses, item.id) }))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <Button
              size="xs"
              variant="outline"
              onClick={() => study.update((s) => ({ ...s, clauses: NO_CLAUSES }))}
            >
              すべての条件を外す
            </Button>
          </>
        )}
      </Field>

      <Field label="条件の例">
        <ul className="flex flex-col gap-1">
          {EXAMPLES.map((example) => (
            <li key={example.id}>
              <button
                type="button"
                className="w-full rounded-4 border border-solid-gray-420 px-2 py-1 text-left text-dns-14N-130 text-solid-gray-800 hover:bg-solid-gray-50 focus-visible:outline-2 focus-visible:outline-black disabled:border-solid-gray-200 disabled:text-solid-gray-420 disabled:hover:bg-white"
                disabled={
                  manifest !== null && !exampleAvailable(example, manifest, settings.meshSize)
                }
                onClick={() => study.update((s) => withExample(s, example))}
              >
                {example.label}
              </button>
            </li>
          ))}
        </ul>
      </Field>
    </aside>
  );
};
