/** Daily re-run (vercel.json): ageing, holds and due dates move even when no new file arrives. */
import { bearerOk } from "@/lib/auth";
import { snapshot } from "@/lib/service";

export async function GET(req: Request) {
  if (!bearerOk(req, "CRON_SECRET")) return Response.json({ error: "Unauthorised" }, { status: 401 });
  return Response.json(await snapshot("daily schedule"));
}
