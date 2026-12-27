import type { ReactNode } from "react";

/**
 * Ganze Seite für die zwei besonderen Momente der Einrichtung: die Begrüßung am Anfang und den
 * fertigen Bot am Ende. Ohne Karte, damit sie sich von den Schritten zum Ausfüllen abheben.
 */
export function Hero(props: {
  picture: ReactNode;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <main className="tinted flex min-h-dvh flex-col items-center justify-center px-6 py-12 text-center">
      <div className="stagger flex flex-col items-center">
        <div className="flex items-end justify-center">{props.picture}</div>
        <h1 className="mt-10 max-w-[56rem] text-4xl leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-5xl sm:whitespace-pre-line">
          {props.title}
        </h1>
        <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-balance text-fg-muted">
          {props.text}
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">{props.children}</div>
      </div>
    </main>
  );
}

/** Größer als sonst, denn auf diesen Seiten gibt es nur diese eine Entscheidung. */
export const heroButton = "px-5! py-2.5! text-base!";
