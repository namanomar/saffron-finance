import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms";
import { openAccess } from "@/lib/auth";

export default function Login() {
  if (openAccess) redirect("/import");
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <div className="card w-full max-w-sm">
        <h1 className="text-xl font-semibold">Finance workflow</h1>
        <p className="mb-5 mt-1 text-sm text-slate-500">Sign in with your preparer or releaser password.</p>
        <LoginForm />
      </div>
    </main>
  );
}
