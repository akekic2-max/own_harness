/** The areas the tour explains. The names match the areas of the main screen. */
export type TourArea = "goals" | "approvals" | "knowledge";

/**
 * Die Schritte in ihrer Reihenfolge. Jeder hebt im Beispiel das Element mit demselben `data-tour`
 * hervor und hat unter seinem Namen einen Titel und einen Text.
 */
export const STEPS = [
  { name: "goal", area: "goals" },
  { name: "question", area: "goals" },
  { name: "newGoal", area: "goals" },
  { name: "approval", area: "approvals" },
  { name: "decision", area: "approvals" },
  { name: "brand", area: "knowledge" },
  { name: "rules", area: "knowledge" },
  { name: "documents", area: "knowledge" },
  { name: "learned", area: "knowledge" },
] as const satisfies readonly { name: string; area: TourArea }[];

export type TourStep = (typeof STEPS)[number];
