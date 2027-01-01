import { PencilIcon } from "../Icons";
import { iconButton } from "../ui";
import { Entry } from "./Entry";

// Eine kurze Regel steht groß da. Ein ganzer Absatz wäre in dieser Größe zu unruhig.
const SHORT_RULE = 110;

/** Die Regeln, eine je Zeile. Mit `edit` ändert ein Stift am Ende genau diese Regel. */
export function RuleList({
  rules,
  edit,
}: {
  rules: string[];
  edit?: {
    label: string;
    /** Fehlt, solange schon etwas geschrieben wird. */
    onEdit?: (index: number) => void;
    /** Die Regel, an der gerade geschrieben wird, und ihr Formular. */
    open: number | null;
    form: React.ReactNode;
  };
}) {
  return (
    <ul>
      {rules.map((rule, index) =>
        edit?.open === index ? (
          <li key={index} className="py-2.5">
            {edit.form}
          </li>
        ) : (
          <li key={index} className="flex min-h-16.5 items-center gap-4 py-2.5">
            <div
              className={`min-w-0 flex-1 ${
                rule.length <= SHORT_RULE
                  ? "[&_.prose]:text-[1.375rem]! [&_.prose]:font-medium"
                  : "[&_.prose]:text-row!"
              }`}
            >
              <Entry text={rule} />
            </div>
            {edit?.onEdit && (
              <button
                type="button"
                onClick={() => edit.onEdit?.(index)}
                aria-label={`${edit.label}: ${rule}`}
                title={edit.label}
                className={`text-fg-muted! ${iconButton}`}
              >
                <PencilIcon className="h-5.5 w-5.5" />
              </button>
            )}
          </li>
        ),
      )}
    </ul>
  );
}
