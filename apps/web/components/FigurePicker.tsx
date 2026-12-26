import {
  FACE_KEYS,
  SHAPE_KEYS,
  figureText,
  type FaceKey,
  type Figure,
  type ShapeKey,
} from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { Creature } from "./Creature";

type Props = { figure: Figure; color: string; onChange: (figure: Figure) => void };

/** Auswahl der Figur in zwei Reihen. Jeder Knopf zeigt den Bot so, wie er danach aussieht. */
export function FigurePicker({ figure, color, onChange }: Props) {
  const { t } = useT();
  const shapeName = (key: ShapeKey) => t(`agent.figure.shape.${key}`);
  const faceName = (key: FaceKey) => t(`agent.figure.face.${key}`);
  const shared = { selected: figure, color, onChange };
  return (
    <div className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
      <Row
        {...shared}
        label={t("agent.figure.shape")}
        options={SHAPE_KEYS.map((shape) => ({ figure: { ...figure, shape }, name: shapeName(shape) }))}
      />
      <Row
        {...shared}
        label={t("agent.figure.face")}
        options={FACE_KEYS.map((face) => ({ figure: { ...figure, face }, name: faceName(face) }))}
      />
    </div>
  );
}

/** Eine Reihe zum Auswählen, einmal für die Form und einmal für das Gesicht. */
function Row(props: {
  label: string;
  options: { figure: Figure; name: string }[];
  selected: Figure;
  color: string;
  onChange: (figure: Figure) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="min-w-0">
      <span className="block text-[0.8125rem] font-medium text-fg-muted">{props.label}</span>
      {/* Sechs gleich breite Plätze, damit die Reihe auch auf dem Handy nicht umbricht. */}
      <div className="-mx-1.5 mt-2 grid max-w-84 grid-cols-6 gap-0.5">
        {props.options.map(({ figure, name }) => (
          <button
            key={figureText(figure)}
            type="button"
            onClick={() => props.onChange(figure)}
            aria-label={name}
            title={name}
            aria-pressed={figureText(figure) === figureText(props.selected)}
            className="rounded-xl p-1.5 hover:bg-hover aria-pressed:bg-active aria-pressed:shadow-[inset_0_0_0_2px_var(--ink)]"
          >
            <Creature figure={figure} color={props.color} className="h-auto w-full" />
          </button>
        ))}
      </div>
    </div>
  );
}
