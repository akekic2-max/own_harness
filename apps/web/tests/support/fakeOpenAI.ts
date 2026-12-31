import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { OPENAI_PORT, OPENAI_URL } from "./addresses";
import type { Reply } from "./fakeModel";

const ACCESS_TOKEN = "zugang";
const SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

type Item = { type?: string; role?: string; content?: unknown; output?: unknown; namespace?: string };
type PlanRequest = { store?: boolean; stream?: boolean; input: Item[]; tools?: { type: string }[] };

/**
 * Nachgestellte Anmeldung mit ChatGPT samt Antworten über das Abo, nach der Anleitung von OpenAI. Die echte
 * braucht ein Konto mit Abo. Was OpenAI dort ablehnt, lehnt auch sie ab.
 */
export class FakeOpenAI {
  signedOut = false;
  /** Das Konto, mit dem sich die Person anmeldet. OpenAI gibt dem Programm je Konto eine eigene Kennung. */
  account = { clientId: "oaiapp_test", refused: false };
  private replies: Reply[] = [];
  private nonce = "";
  private keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  private server = createServer((request, response) => void this.handle(request, response));

  async start() {
    this.server.listen(OPENAI_PORT);
    await once(this.server, "listening");
  }

  async stop() {
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, "close");
  }

  /** Legt die nächsten Antworten fest, eine je Anfrage. */
  willReply(...replies: Reply[]) {
    this.replies.push(...replies);
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", OPENAI_URL);
    let body = "";
    for await (const chunk of request) body += chunk;
    const json = (data: unknown, status = 200) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(data));
    };
    switch (url.pathname) {
      case "/.well-known/openid-configuration":
        return json({ jwks_uri: `${OPENAI_URL}/keys`, revocation_endpoint: `${OPENAI_URL}/revoke` });
      case "/keys":
        return json({ keys: [{ ...this.keys.publicKey.export({ format: "jwk" }), kid: "1", alg: "ES256" }] });
      case "/api/accounts/authorize":
        return this.agree(url.searchParams, response);
      case "/api/accounts/oauth/token":
        return json({
          access_token: ACCESS_TOKEN,
          refresh_token: "erneuern",
          id_token: this.idToken(),
          expires_in: 3600,
          scope: SCOPE,
        });
      case "/revoke":
        this.signedOut = true;
        return json({});
    }
    if (request.headers.authorization !== `Bearer ${ACCESS_TOKEN}`) return json({}, 401);
    if (url.pathname === "/v1/models") {
      if (this.account.refused) return json({}, 403);
      return json({ models: [{ slug: "gpt-6.2-sol", display_name: "GPT-6.2 Sol", visibility: "list" }] });
    }
    const chat = JSON.parse(body) as PlanRequest;
    const problem = refusal(chat);
    if (problem) return json({ error: { message: problem } }, 400);
    sendStream(response, this.replies.shift() ?? echo(chat));
  }

  /** Die Person stimmt sofort zu und landet wieder bei der Oberfläche. */
  private agree(query: URLSearchParams, response: ServerResponse) {
    this.nonce = query.get("nonce") ?? "";
    const back = new URL(query.get("redirect_uri") ?? "");
    back.search = new URLSearchParams({
      code: "code",
      state: query.get("state") ?? "",
      client_id: this.account.clientId,
    }).toString();
    response.writeHead(302, { Location: back.toString() });
    response.end();
  }

  private idToken(): string {
    const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString("base64url");
    const expires = Math.floor(Date.now() / 1000) + 600;
    const claims = { iss: OPENAI_URL, aud: this.account.clientId, sub: "person", nonce: this.nonce, exp: expires };
    const text = `${encode({ alg: "ES256", kid: "1" })}.${encode(claims)}`;
    const key = { key: this.keys.privateKey, dsaEncoding: "ieee-p1363" as const };
    return `${text}.${sign("sha256", Buffer.from(text), key).toString("base64url")}`;
  }
}

/** Was OpenAI über das Abo nicht annimmt. */
function refusal(chat: PlanRequest): string | null {
  if (chat.store !== false || chat.stream !== true) return "store must be false and stream true";
  if (chat.input.some((item) => item.role === "system")) return "System messages are not allowed";
  if (chat.tools?.some((tool) => tool.type === "function")) return "Group tools in namespaces";
  if (chat.input.some((item) => item.type === "function_call" && !item.namespace)) return "Unknown tool";
  return null;
}

/** Wiederholt das Letzte, was ankam: das Ergebnis eines Werkzeugs oder die Nachricht der Person. */
function echo(chat: PlanRequest): string {
  const last = chat.input.at(-1);
  if (last?.type === "function_call_output") {
    return `Werkzeug sagt: ${JSON.stringify(last.output).replaceAll("\\n", " ")}`;
  }
  return `Echo: ${JSON.stringify(last?.content)}`;
}

function sendStream(response: ServerResponse, reply: Reply) {
  const isText = typeof reply === "string";
  const item = isText
    ? {
        type: "message",
        id: `msg_${randomUUID()}`,
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: reply, annotations: [] }],
      }
    : {
        type: "function_call",
        id: `fc_${randomUUID()}`,
        call_id: `call_${randomUUID()}`,
        namespace: "harness",
        name: reply.tool,
        arguments: JSON.stringify(reply.args),
        status: "completed",
      };
  const answer = {
    id: `resp_${randomUUID()}`,
    object: "response",
    created_at: 0,
    model: "gpt-6.2-sol",
    status: "in_progress",
    output: [] as unknown[],
    parallel_tool_calls: true,
    tool_choice: "auto",
    tools: [],
  };
  const place = { output_index: 0, item_id: item.id };
  const events: ({ type: string } & Record<string, unknown>)[] = [
    { type: "response.created", response: answer },
    {
      type: "response.output_item.added",
      ...place,
      item: isText ? { ...item, content: [] } : { ...item, arguments: "" },
    },
    isText
      ? { type: "response.output_text.delta", ...place, content_index: 0, delta: reply, logprobs: [] }
      : { type: "response.function_call_arguments.delta", ...place, delta: JSON.stringify(reply.args) },
    { type: "response.output_item.done", ...place, item },
    { type: "response.completed", response: { ...answer, status: "completed", output: [item] } },
  ];
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  events.forEach((event, number) =>
    response.write(`event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number: number })}\n\n`),
  );
  response.end();
}
