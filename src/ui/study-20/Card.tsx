// 地図の上に重ねるカード（ポインタの下のメッシュの値と、施設の属性）。見るだけの表示なので、ポインタの操作を受けない。

import type { CardText } from "./view";

type CardProps = { readonly text: CardText };

export const Card = ({ text }: CardProps) => (
  <div className="pointer-events-none flex w-64 flex-col gap-1 rounded-8 bg-white px-3 py-2 shadow-2">
    <p className="text-dns-14B-130 text-solid-gray-800">{text.title}</p>
    {text.subtitle !== "" && (
      <p className="text-dns-14N-130 text-solid-gray-600">{text.subtitle}</p>
    )}
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 text-dns-14N-130 text-solid-gray-800">
      {text.rows.map((row, index) => (
        // 「うち、ほかの条件を満たす分」のように、同じ見出しの行があるので、順番もキーに入れる
        // biome-ignore lint/suspicious/noArrayIndexKey: 行は並べ替えない
        <div key={`${index}:${row.label}`} className="contents">
          <dt className={`min-w-0 text-solid-gray-600 ${row.stacked ? "col-span-2" : ""}`}>
            {row.label}
          </dt>
          <dd className={row.stacked ? "col-span-2 pl-3" : "text-right tabular-nums"}>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  </div>
);
