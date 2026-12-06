import { istDateString } from "@/lib/calculateStrategy";
import { isUpstoxGetError, upstoxErrorResponse } from "@/lib/upstox/api";
import { readSessionReport } from "@/lib/upstox/sessionReport";
import { getUpstoxAccessToken } from "@/lib/upstox/token";

export async function GET() {
  let token: string | null;
  try {
    token = await getUpstoxAccessToken();
  } catch {
    return Response.json({ error: "Couldn't read the Upstox connection." }, { status: 500 });
  }
  if (!token) return Response.json({ error: "token_expired" }, { status: 401 });
  const result = await readSessionReport(token, istDateString(Date.now()));
  return isUpstoxGetError(result) ? upstoxErrorResponse(result) : Response.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
