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
import { formLabel } from "./ui";

type Props = { figure: Figure; color: string; onChange: (figure: Figure) => void };

/** Auswahl der Figur in zwei Reihen. Jeder Knopf zeigt den Bot so, wie er danach aussieht. */
export function FigurePicker({ figure, color, onChange }: Props) {
  const { t } = useT();
  const shapeName = (key: ShapeKey) => t(`agent.figure.shape.${key}`);
  const faceName = (key: FaceKey) => t(`agent.figure.face.${key}`);
  const shared = { selected: figure, color, onChange };
  return (
    <div className="grid gap-4 xl:grid-cols-2">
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
      <span className={formLabel}>{props.label}</span>
      {/* Sechs gleich breite Plätze, damit die Reihe auch auf dem Handy nicht umbricht. */}
      <div className="grid max-w-105.5 grid-cols-6 gap-1 sm:gap-2.5">
        {props.options.map(({ figure, name }) => (
          <button
            key={figureText(figure)}
            type="button"
            onClick={() => props.onChange(figure)}
            aria-label={name}
            title={name}
            aria-pressed={figureText(figure) === figureText(props.selected)}
            className="rounded-[1.125rem] p-1.5 hover:bg-hover aria-pressed:bg-card aria-pressed:shadow-[inset_0_0_0_2px_var(--fg)] sm:p-2"
          >
            <Creature figure={figure} color={props.color} className="h-auto w-full" />
          </button>
        ))}
      </div>
    </div>
  );
}
