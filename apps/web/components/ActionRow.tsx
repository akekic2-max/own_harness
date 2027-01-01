import type { ReactNode } from "react";
import { iconBox, listRow } from "./ui";

type Props = {
  icon?: ReactNode;
  title: string;
  text?: ReactNode;
  className?: string;
  /** Die Knöpfe am Ende der Zeile. */
  children?: ReactNode;
};

/** Zeile mit Titel und einem Satz, am Ende das, was man damit tun kann. */
export function ActionRow({ icon, title, text, className = "", children }: Props) {
  return (
    <div role="group" aria-label={title} className={`max-sm:flex-wrap ${listRow} ${className}`}>
      {icon && <span className={iconBox}>{icon}</span>}
      <div className="min-w-0 flex-1 max-sm:basis-40">
        <p className="text-row font-semibold">{title}</p>
        {text && <div className="text-fg-muted">{text}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
