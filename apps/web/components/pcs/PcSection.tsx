"use client";

import { useEffect, useState } from "react";
import { connection, isOpenedRemotely } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { isReachable, isThisPc, listPcs, switchTo, type Pc } from "@/lib/pcs";
import { CheckIcon, PcIcon, PcOffIcon, PlusIcon } from "../Icons";

/** Der Abschnitt „Deine PCs“ im Menü am Namen. Ein Klick wechselt zu den Bots von diesem PC. */
export function PcSection({ onAdd }: { onAdd: () => void }) {
  const { t } = useT();
  return (
    <section>
      <h2 className="px-2.5 py-2 text-lg font-semibold">{t("pcs.title")}</h2>
      <ul>
        {listPcs().map((pc) => (
          <PcRow key={pc.url} pc={pc} />
        ))}
      </ul>
      {!isOpenedRemotely() && <AddButton onClick={onAdd} />}
    </section>
  );
}

/** Öffnet den Dialog, mit dem ein weiterer PC dazukommt. */
function AddButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-12.5 w-full items-center gap-3 rounded-2xl px-2.5 text-left text-base font-medium hover:bg-hover"
    >
      <span className="flex w-10 justify-center">
        <PlusIcon className="h-5.5 w-5.5" />
      </span>
      {t("pcs.add")}
    </button>
  );
}

/** Ein PC mit Namen und ob er gerade erreichbar ist. Auch zu einem ausgeschalteten lässt sich wechseln. */
function PcRow({ pc }: { pc: Pc }) {
  const { t } = useT();
  const here = isThisPc(pc);
  const chosen = pc.url === connection().url;
  const [answering, setAnswering] = useState<boolean | null>(here || null);

  useEffect(() => {
    if (!here) void isReachable(pc.url).then(setAnswering);
  }, [here, pc.url]);

  const state = here
    ? "pcs.this.text"
    : answering === null
      ? "pcs.checking"
      : answering
        ? "pcs.reachable"
        : "pcs.unreachable";
  const away = answering === false;
  const Icon = away ? PcOffIcon : PcIcon;
  return (
    <li>
      <button
        type="button"
        aria-current={chosen || undefined}
        onClick={() => !chosen && switchTo(pc)}
        className="group flex h-15 w-full items-center gap-3 rounded-2xl pr-3.5 pl-2.5 text-left hover:bg-hover aria-[current]:bg-active"
      >
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-field group-aria-[current]:bg-raised ${away ? "text-fg-muted" : ""}`}
        >
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base leading-snug font-semibold">{pc.name || t("pcs.this")}</span>
          <span className={`block text-sm ${away ? "text-danger" : "text-fg-muted"}`}>{t(state)}</span>
        </span>
        {chosen && <CheckIcon className="h-5 w-5 shrink-0" />}
      </button>
    </li>
  );
}
