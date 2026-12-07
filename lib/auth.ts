import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "./types";

const COOKIE = "svf_session";
const dev = process.env.NODE_ENV !== "production";
/**
 * No password under `next dev` (bound to localhost). A deployment asks for one unless OPEN_ACCESS=true,
 * which lets ANYONE with the link read and change the data and use the OpenAI key.
 */
export const openAccess = dev || process.env.OPEN_ACCESS === "true";

function env(name: string, devDefault: string) {
  const v = process.env[name] || (openAccess ? devDefault : "");
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const sign = (s: string) => createHmac("sha256", env("AUTH_SECRET", "local-dev-secret")).update(s).digest("base64url");
const same = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export const bearerOk = (req: Request, secretName: string) => {
  const secret = process.env[secretName];
  return !!secret && same(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
};

export function roleForPassword(password: string): Role | null {
  const prep = env("PREPARER_PASSWORD", "prepare-dev"), rel = env("RELEASER_PASSWORD", "release-dev");
  if (prep === rel) throw new Error("Preparer and releaser passwords must differ");
  if (same(password, prep)) return "preparer";
  if (same(password, rel)) return "releaser";
  return null;
}

export async function startSession(role: Role) {
  const body = `${role}.${Date.now() + 12 * 3600_000}`;
  (await cookies()).set(COOKIE, `${body}.${sign(body)}`, { httpOnly: true, secure: !dev, sameSite: "lax", path: "/", maxAge: 12 * 3600 });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentRole(): Promise<Role | null> {
  return (await signedInRole()) ?? (openAccess ? "releaser" : null);
}

async function signedInRole(): Promise<Role | null> {
  const [role, exp, mac] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  if (!mac || !same(mac, sign(`${role}.${exp}`)) || Date.now() > Number(exp)) return null;
  return role === "preparer" || role === "releaser" ? role : null;
}

export async function requireRole(): Promise<Role> {
  return (await currentRole()) ?? redirect("/login");
}
