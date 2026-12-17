export default function SetupNotice() {
  return (
    <div className="mx-auto mt-10 max-w-xl rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-900">
      <h2 className="text-lg font-semibold">Supabase is not configured yet</h2>
      <p className="mt-2 text-sm leading-6">
        This app needs <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
        <code className="font-mono">.env.local</code>. Create a Supabase project, run{" "}
        <code className="font-mono">supabase/schema.sql</code> in its SQL Editor, copy the keys
        from Project Settings, then restart the dev server. Full steps are in the README.
      </p>
    </div>
  );
}
