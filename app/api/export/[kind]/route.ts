import { currentRole } from "@/lib/auth";
import { exportFile } from "@/lib/exports";
import { loadState } from "@/lib/service";

export async function GET(_: Request, { params }: { params: Promise<{ kind: string }> }) {
  if (!(await currentRole())) return new Response("Sign in first", { status: 401 });
  const file = exportFile((await params).kind, (await loadState()).result);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.body, {
    headers: { "content-type": file.type, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "no-store" },
  });
}
