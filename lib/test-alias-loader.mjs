// Test-only module loader: maps the app's "@/lib/..." import alias
// onto this directory so plain `node --test` can import lib modules
// that use the alias (lib/calculations.ts, lib/conditions.ts).
// Registered by lib/fixes-round-2.test.mjs before its dynamic
// imports; never loaded by the app itself.
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/lib/")) {
    const url = new URL(`./${specifier.slice("@/lib/".length)}.ts`, import.meta.url);
    return { url: url.href, shortCircuit: true };
  }
  // Lib modules also import each other extensionlessly ("./types");
  // node requires the explicit .ts.
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\.(ts|mts|js|mjs)$/.test(specifier) &&
    context.parentURL?.includes("/lib/")
  ) {
    const url = new URL(`${specifier}.ts`, context.parentURL);
    return { url: url.href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
