import type { Metadata, Viewport } from "next";
import "@fontsource-variable/gabarito";
import "@fontsource-variable/jetbrains-mono";
import "./brand-fonts.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Marketing Harness",
  description: "Gemeinsam mit KI-Agents im Marketingteam arbeiten",
};

// Auf dem Handy reicht die App bis unter den Strich zum Wischen, und die Tastatur schiebt das Eingabefeld hoch.
export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

// Applies the saved display preferences before the first paint to avoid a flash.
// „data-app-window“ setzt das eigene Fenster der App selbst. Die Zeile hier ist für Fenster, die seit vor
// dem Update offen sind, siehe „--titlebar-height“ in globals.css.
const preferencesScript = `
try {
  const p = JSON.parse(localStorage.getItem("preferences") || "{}");
  const theme = p.theme || "system";
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.dataset.font = p.fontSize || "normal";
  root.dataset.width = p.width || "normal";
  root.toggleAttribute("data-app-window", Boolean(navigator.windowControlsOverlay?.visible));
  root.lang = p.language === "en" ? "en" : "de";
} catch {}
`;

/**
 * Rahmen um jede Seite: lädt Schriften und Stile und setzt Design und Sprache vor dem ersten Bild.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preferencesScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
