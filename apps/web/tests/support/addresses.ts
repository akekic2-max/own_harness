/**
 * Eigene Ports für die Tests. So treffen sie nie eine Harness, die auf demselben Rechner schon läuft und
 * echte Bots und Chats enthält.
 */
export const WEB_PORT = 3123;
export const BACKEND_PORT = 8123;
export const MODEL_PORT = 8124;
// Steht auch in catalog.json, dort findet der Agent die Mail-App.
export const MAIL_PORT = 8125;
export const OPENAI_PORT = 8126;
// Der Agent auf dem zweiten PC.
export const OTHER_PC_PORT = 8127;
// Der feste Port, unter dem der Agent das Handy erwartet.
export const TAILNET_PORT = 8443;

export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;
export const OTHER_PC_URL = `http://localhost:${OTHER_PC_PORT}`;
export const MODEL_URL = `http://localhost:${MODEL_PORT}/v1`;
export const OPENAI_URL = `http://localhost:${OPENAI_PORT}`;
export const TAILNET_URL = `https://localhost:${TAILNET_PORT}`;
export const MAIL_URL = `http://localhost:${MAIL_PORT}`;
