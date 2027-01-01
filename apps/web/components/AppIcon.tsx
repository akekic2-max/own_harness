"use client";

import { useState } from "react";
import { iconBox } from "./ui";

/** Das Logo der App im grauen Feld. Lässt es sich nicht laden, steht der Anfangsbuchstabe da. */
export function AppIcon({ name, src }: { name: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span aria-hidden className={iconBox}>
      {src && !failed ? (
        // Viele Logos sind dunkel und durchsichtig. Im dunklen Design brauchen sie einen hellen Grund.
        <img
          src={src}
          alt=""
          onError={() => setFailed(true)}
          className="h-6.5 w-6.5 rounded-md object-contain dark:bg-white dark:p-0.5"
        />
      ) : (
        name.charAt(0)
      )}
    </span>
  );
}
