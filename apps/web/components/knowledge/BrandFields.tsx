"use client";

import { useState } from "react";
import type { BrandValues } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "../goals/GoalForm";
import { CloseIcon, PlusIcon } from "../Icons";

/** Eingabefelder der Markenseite. Sie zeigen einen Entwurf, gespeichert wird im Abschnitt. */

const field = "min-w-0 rounded-lg border border-transparent bg-field px-3 py-1.5 text-sm focus-field";

const COLOR_ROLES = ["primary", "secondary", "accent", "background", "text", "gradient"] as const;
const FONT_ROLES = ["headlines", "body"] as const;

/** A text of any length; the field grows with it. */
export function TextField({
  label,
  hideLabel,
  value,
  maxLength = 2000,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  const input = (
    <textarea
      value={value}
      onChange={(event) => onChange(event.target.value)}
      rows={1}
      maxLength={maxLength}
      aria-label={label}
      className={`${field} field-sizing-content w-full resize-none leading-relaxed`}
    />
  );
  return hideLabel ? input : <Field label={label}>{input}</Field>;
}

/** Eine Liste mit „Entfernen“ in jeder Zeile und „Hinzufügen“ darunter. */
function Rows<Item>({
  items,
  blank,
  onChange,
  children,
}: {
  items: Item[];
  blank: Item;
  onChange: (items: Item[]) => void;
  children: (item: Item, set: (item: Item) => void, add: () => void, isNew: boolean) => React.ReactNode;
}) {
  const { t } = useT();
  // Eine neue Zeile bekommt gleich den Fokus, damit man weiterschreiben kann.
  const [added, setAdded] = useState(-1);
  const add = () => {
    setAdded(items.length);
    onChange([...items, blank]);
  };
  return (
    <div className="space-y-2">
      {items.map((item, index) => (
        <div key={index} className="flex items-start gap-2">
          {children(
            item,
            (next) => onChange(items.map((old, at) => (at === index ? next : old))),
            add,
            index === added,
          )}
          <button
            type="button"
            onClick={() => onChange(items.filter((_, at) => at !== index))}
            aria-label={t("knowledge.brand.remove")}
            title={t("knowledge.brand.remove")}
            className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-danger"
          >
            <CloseIcon />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
      >
        <PlusIcon />
        {t("knowledge.brand.add")}
      </button>
    </div>
  );
}

/** Kurze Zeilen, zum Beispiel Regeln. Enter beginnt die nächste. */
export function LineFields({
  label,
  hideLabel,
  lines,
  maxLength = 300,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  lines: string[];
  maxLength?: number;
  onChange: (lines: string[]) => void;
}) {
  return (
    <div className="space-y-1.5">
      {!hideLabel && <p className="text-xs font-medium text-fg-muted">{label}</p>}
      <Rows items={lines} blank="" onChange={onChange}>
        {(line, set, add, isNew) => (
          <textarea
            value={line}
            onChange={(event) => set(event.target.value.replace(/\n/g, " "))}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (line.trim()) add();
            }}
            rows={1}
            maxLength={maxLength}
            autoFocus={isNew || (lines.length === 1 && !line)}
            aria-label={label}
            className={`${field} field-sizing-content flex-1 resize-none`}
          />
        )}
      </Rows>
    </div>
  );
}

/** Farbe mit Wert, Name und Rolle. Der Farbwähler und der getippte Wert zeigen immer dasselbe. */
export function ColorFields({
  colors,
  onChange,
}: {
  colors: BrandValues["colors"];
  onChange: (colors: BrandValues["colors"]) => void;
}) {
  const { t } = useT();
  return (
    <Rows items={colors} blank={{ hex: "#808080", name: "", role: null }} onChange={onChange}>
      {(color, set, _add, isNew) => (
        <div className="grid min-w-0 flex-1 grid-cols-[2.5rem_minmax(0,1fr)] gap-2 sm:grid-cols-[2.5rem_7rem_minmax(0,1fr)_10rem]">
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(color.hex) ? color.hex : "#808080"}
            onChange={(event) => set({ ...color, hex: event.target.value.toUpperCase() })}
            aria-label={t("knowledge.brand.colorPick")}
            className="h-8.5 w-10 cursor-pointer rounded-lg border border-transparent bg-field p-1"
          />
          <input
            value={color.hex}
            onChange={(event) => set({ ...color, hex: event.target.value.trim().toUpperCase() })}
            required
            pattern="#[0-9A-F]{6}"
            maxLength={7}
            title={t("knowledge.brand.colorHex")}
            aria-label={t("knowledge.brand.colorHex")}
            className={`${field} font-mono`}
          />
          <input
            value={color.name ?? ""}
            onChange={(event) => set({ ...color, name: event.target.value })}
            maxLength={80}
            autoFocus={isNew}
            placeholder={t("knowledge.brand.colorName")}
            aria-label={t("knowledge.brand.colorName")}
            className={`${field} col-start-2 sm:col-start-auto`}
          />
          <RoleSelect
            role={color.role}
            options={COLOR_ROLES.map((role) => t(`knowledge.brand.role.${role}`))}
            onChange={(role) => set({ ...color, role })}
          />
        </div>
      )}
    </Rows>
  );
}

/** Schrift mit Name und Rolle. */
export function FontFields({
  fonts,
  onChange,
}: {
  fonts: BrandValues["fonts"];
  onChange: (fonts: BrandValues["fonts"]) => void;
}) {
  const { t } = useT();
  return (
    <Rows items={fonts} blank={{ family: "", role: null }} onChange={onChange}>
      {(font, set, _add, isNew) => (
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <input
            value={font.family}
            onChange={(event) => set({ ...font, family: event.target.value })}
            required
            maxLength={100}
            autoFocus={isNew}
            placeholder={t("knowledge.brand.fontName")}
            aria-label={t("knowledge.brand.fontName")}
            className={field}
          />
          <RoleSelect
            role={font.role}
            options={FONT_ROLES.map((role) => t(`knowledge.brand.role.${role}`))}
            onChange={(role) => set({ ...font, role })}
          />
        </div>
      )}
    </Rows>
  );
}

/** Auswahl der Rolle. Eine Rolle aus dem Dokument, die nicht in der Liste steht, bleibt wählbar. */
function RoleSelect({
  role,
  options,
  onChange,
}: {
  role: string | null;
  options: string[];
  onChange: (role: string | null) => void;
}) {
  const { t } = useT();
  const all = role && !options.includes(role) ? [role, ...options] : options;
  return (
    <select
      value={role ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
      aria-label={t("knowledge.brand.roleField")}
      className={`${field} col-start-2 h-8.5 sm:col-start-auto`}
    >
      <option value="">{t("knowledge.brand.role.none")}</option>
      {all.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  );
}

/** Satzpaare: links, wie es nicht klingen soll, rechts die bessere Fassung. */
export function ExampleFields({
  examples,
  onChange,
}: {
  examples: BrandValues["examples"];
  onChange: (examples: BrandValues["examples"]) => void;
}) {
  const { t } = useT();
  return (
    <Rows items={examples} blank={{ bad: "", good: "" }} onChange={onChange}>
      {(example, set, _add, isNew) => (
        <div className="grid min-w-0 flex-1 gap-2 md:grid-cols-2">
          {(["bad", "good"] as const).map((side) => {
            const label = t(side === "bad" ? "knowledge.brand.instead" : "knowledge.brand.better");
            return (
              <textarea
                key={side}
                value={example[side]}
                onChange={(event) => set({ ...example, [side]: event.target.value })}
                required
                rows={2}
                maxLength={300}
                autoFocus={isNew && side === "bad"}
                placeholder={label}
                aria-label={label}
                className={`${field} field-sizing-content resize-none leading-relaxed`}
              />
            );
          })}
        </div>
      )}
    </Rows>
  );
}
