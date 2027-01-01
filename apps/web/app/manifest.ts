import type { MetadataRoute } from "next";

/** Damit lässt sich die App auf dem Home-Bildschirm ablegen und öffnet sich dort ohne Browserleiste. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Marketing Harness",
    short_name: "Harness",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f4f2",
    theme_color: "#f4f4f2",
    icons: [
      { src: "/app-icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android schneidet den Rand je nach Gerät rund oder eckig ab. Die Figur liegt weit genug innen.
      { src: "/app-icon.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
