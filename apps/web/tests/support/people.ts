import { expect, type Browser, type Page } from "@playwright/test";
import { BACKEND_URL } from "./addresses";

/** Ruft den Agent als eine bestimmte Person auf. */
export async function call<T>(code: string, method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(`${BACKEND_URL}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${code}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  expect(response.ok, `${method} ${path}`).toBeTruthy();
  return (response.status === 204 ? null : await response.json()) as T;
}

/** Eine eingeladene Person mit einem eigenen Bot. */
export async function invite(admin: string, name: string, bot: string) {
  const person = await call<{ id: string; code: string }>(admin, "POST", "/people", { name });
  await call(person.code, "PUT", "/setup/finished");
  await call(person.code, "POST", "/agents", {
    name: bot,
    tagline: `${bot} von ${name}`,
    color: "#2f9e44",
    instructions: `Du bist ${bot} und hilfst im Marketing.`,
  });
  return person;
}

/** Öffnet die App in einem eigenen Browser, so wie die Person sie sieht. */
export async function openAs(browser: Browser, code: string): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(
    (connection) => localStorage.setItem("connection", JSON.stringify(connection)),
    { url: BACKEND_URL, code, fileToken: "" },
  );
  const page = await context.newPage();
  await page.goto("/");
  return page;
}
