"use client";

import { useT } from "@/lib/i18n";
import { BotIcon, ChatIcon, PlusIcon } from "./Icons";
import { useFloatingMenu } from "./useFloatingMenu";

/** Runder Knopf mit Plus. Er fragt, ob ein Bot oder ein Gruppenchat dazukommen soll. */
export function AddMenu(props: { onNewAgent: () => void; onNewGroup: () => void }) {
  const { t } = useT();
  const { root, button, open, position, show, close } = useFloatingMenu("down");
  const entry =
    "flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium hover:bg-hover";

  return (
    <div
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        close();
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : show())}
        aria-label={t("common.sidebar.new")}
        aria-expanded={open}
        title={t("common.sidebar.new")}
        className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-fg hover:opacity-90 active:scale-95"
      >
        <PlusIcon className="h-5 w-5" />
      </button>
      {position && (
        <div
          style={position}
          className="fixed z-50 w-60 animate-pop rounded-2xl bg-raised p-1.5 shadow-pop"
        >
          <button
            type="button"
            autoFocus
            className={entry}
            onClick={() => {
              close();
              props.onNewAgent();
            }}
          >
            <BotIcon className="h-5 w-5" />
            {t("common.sidebar.newBot")}
          </button>
          <button
            type="button"
            className={entry}
            onClick={() => {
              close();
              props.onNewGroup();
            }}
          >
            <ChatIcon className="h-5 w-5" />
            {t("common.group.new")}
          </button>
        </div>
      )}
    </div>
  );
}
