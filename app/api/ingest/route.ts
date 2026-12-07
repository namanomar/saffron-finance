/** Automation hook: a scheduler, email rule or (later) the bank API can push files here. */
import { bearerOk } from "@/lib/auth";
import { importFiles } from "@/lib/service";

export async function POST(req: Request) {
  if (!bearerOk(req, "INGEST_TOKEN")) return Response.json({ error: "Unauthorised" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const files = form?.getAll("files").filter((x): x is File => x instanceof File) ?? [];
  if (!files.length) return Response.json({ error: "Send multipart field 'files'" }, { status: 400 });
  const report = await importFiles(files, "automation");
  return Response.json({ report }, { status: report.every((r) => r.ok) ? 200 : 207 });
}
