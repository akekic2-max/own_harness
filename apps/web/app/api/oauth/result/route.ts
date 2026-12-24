import { takeResult } from "@/lib/oauthInbox";

/** The interface asks here whether the login with this state is finished; null means not yet. */
export function GET(request: Request) {
  const state = new URL(request.url).searchParams.get("state") ?? "";
  return Response.json(takeResult(state), { headers: { "Cache-Control": "no-store" } });
}
