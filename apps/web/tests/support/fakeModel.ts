import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { MODEL_PORT } from "./addresses";

/** Der einzige Schlüssel, den das Modell annimmt. */
export const MODEL_KEY = "test-schluessel";
export const MODEL_NAME = "test-modell";

/** Was das Modell antwortet: Text, oder es ruft ein Werkzeug auf. */
export type Reply = string | { tool: string; args: Record<string, unknown> };

/** Der Teil der Anfrage, den die Antwort braucht. */
type ChatRequest = {
  messages: { role: string; content: string | { text?: string }[] | null }[];
};

/**
 * Nachgestelltes KI-Modell mit derselben Schnittstelle wie OpenCode (OpenAI Chat Completions). Ein echtes
 * kostet Geld und antwortet jedes Mal anders. Ohne Vorgabe wiederholt es die letzte Nachricht, so sieht ein
 * Test, dass genau sie angekommen ist.
 */
export class FakeModel {
  private replies: Reply[] = [];
  private gate = Promise.resolve();
  private server = createServer((request, response) => void this.handle(request, response));

  async start() {
    this.server.listen(MODEL_PORT);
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

  /** Lässt das Modell nachdenken, bis die zurückgegebene Funktion aufgerufen wird. */
  pause(): () => void {
    let release = () => {};
    this.gate = new Promise((resolve) => (release = resolve));
    return release;
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    if (request.url === "/v1/models") {
      // Die Liste ist wie bei OpenCode öffentlich. Nur ein mitgeschickter Schlüssel wird geprüft.
      const key = request.headers.authorization;
      const rejected = key !== undefined && key !== `Bearer ${MODEL_KEY}`;
      response.writeHead(rejected ? 401 : 200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ data: [{ id: MODEL_NAME, name: "Testmodell" }] }));
      return;
    }
    let body = "";
    for await (const chunk of request) body += chunk;
    const chat = JSON.parse(body) as ChatRequest;
    const reply = this.replies.shift() ?? `Echo: ${lastUserText(chat)}`;
    await this.gate;
    if (response.destroyed) return;
    sendStream(response, reply);
  }
}

// Der Inhalt einer Nachricht ist Text oder eine Liste von Textstücken, je nachdem, wie der Agent sie baut.
function lastUserText({ messages }: ChatRequest): string {
  const content = messages.findLast((message) => message.role === "user")?.content ?? "";
  if (typeof content === "string") return content;
  return content.map((part) => part.text ?? "").join("");
}

// Der Agent fragt immer mit `stream: true`. Die Antwort kommt darum in Stücken, wie beim echten Modell.
function sendStream(response: ServerResponse, reply: Reply) {
  const isToolCall = typeof reply !== "string";
  const delta = isToolCall
    ? {
        tool_calls: [
          {
            index: 0,
            id: `call_${Date.now()}`,
            type: "function",
            function: { name: reply.tool, arguments: JSON.stringify(reply.args) },
          },
        ],
      }
    : { content: reply };
  const chunk = (part: object, finish: string | null = null) =>
    response.write(
      `data: ${JSON.stringify({
        id: "test",
        object: "chat.completion.chunk",
        created: 0,
        model: MODEL_NAME,
        choices: [{ index: 0, delta: part, finish_reason: finish }],
      })}\n\n`,
    );
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  chunk({ role: "assistant", content: "" });
  chunk(delta);
  chunk({}, isToolCall ? "tool_calls" : "stop");
  response.end("data: [DONE]\n\n");
}
