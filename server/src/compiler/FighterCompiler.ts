import esbuild from "esbuild";
import { auditFighterSource, type FighterCompiledSummary } from "@arena/shared";
import { SandboxRunner } from "./SandboxRunner.js";

export type CompileResult =
  | { ok: true; compiledJs: string; summary: FighterCompiledSummary }
  | { ok: false; errors: string[] };

export class FighterCompiler {
  public async compile(code: string): Promise<CompileResult> {
    // 1. Static security audit
    const audit = auditFighterSource(code, "@arena/sdk");
    if (!audit.ok) {
      return { ok: false, errors: audit.errors };
    }

    // 2. Compile TypeScript -> CommonJS JS purely in RAM
    let compiledJs: string;
    try {
      const transformed = await esbuild.transform(code, {
        loader: "ts",
        format: "cjs",
        target: "es2022",
      });
      compiledJs = transformed.code;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, errors: [`Lỗi biên dịch TypeScript: ${message}`] };
    }

    // 3 & 4. Load inside isolated worker vm.Context and verify SDK signature
    const validator = new SandboxRunner(compiledJs);
    try {
      const initResult = await validator.init();
      if (!initResult.ok) {
        return { ok: false, errors: initResult.errors };
      }
      return {
        ok: true,
        compiledJs,
        summary: initResult.summary,
      };
    } finally {
      await validator.dispose();
    }
  }
}
