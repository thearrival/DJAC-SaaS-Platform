/**
 * Regulatory corpus integrity tests.
 *
 * Ensures the built-in compliance library is professionally complete: every
 * framework has at least one control, no control references an unknown
 * framework, and every supported jurisdiction has framework coverage.
 */
import { describe, it, expect } from "vitest";
import { GLOBAL_FRAMEWORK_PACKS } from "../../global-compliance-registry";
import { GLOBAL_JURISDICTIONS } from "../../../shared/jurisdictions";
import {
  complianceFrameworks,
  complianceControls,
} from "../../../scripts/compliance-reference-data.mjs";

const frameworks = complianceFrameworks as Array<{
  code: string;
  name: string;
  country: string;
}>;
const controls = complianceControls as Array<{
  frameworkCode: string;
  controlCode: string;
  controlName: string;
}>;

const REAL_JURISDICTIONS = GLOBAL_JURISDICTIONS.filter(
  j => !["Both", "Other", "Global"].includes(j)
);

describe("regulatory corpus integrity", () => {
  it("has a unique framework code for every framework", () => {
    const codes = frameworks.map(f => f.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("gives every framework at least one control", () => {
    const byFw = new Map<string, number>();
    for (const c of controls) {
      byFw.set(c.frameworkCode, (byFw.get(c.frameworkCode) ?? 0) + 1);
    }
    const missing = frameworks
      .filter(f => (byFw.get(f.code) ?? 0) === 0)
      .map(f => f.code);
    expect(missing).toEqual([]);
  });

  it("has no control pointing at an unknown framework", () => {
    const codes = new Set(frameworks.map(f => f.code));
    const orphans = controls.filter(c => !codes.has(c.frameworkCode));
    expect(orphans).toEqual([]);
  });

  it("has no duplicate control codes within a framework", () => {
    const seen = new Set<string>();
    const dups: string[] = [];
    for (const c of controls) {
      const key = `${c.frameworkCode}::${c.controlCode}`;
      if (seen.has(key)) dups.push(key);
      seen.add(key);
    }
    expect(dups).toEqual([]);
  });

  it("covers every supported jurisdiction with at least one framework", () => {
    const countries = new Set(frameworks.map(f => f.country));
    const missing = REAL_JURISDICTIONS.filter(j => !countries.has(j));
    expect(missing).toEqual([]);
  });

  it("has non-empty control names and requirements", () => {
    const incomplete = controls.filter(
      c =>
        !c.controlCode?.trim() ||
        !c.controlName?.trim() ||
        !(c as { requirement?: string }).requirement?.trim()
    );
    expect(incomplete).toEqual([]);
  });

  it("keeps the global framework pack registry non-empty", () => {
    expect(GLOBAL_FRAMEWORK_PACKS.length).toBeGreaterThan(100);
    for (const pack of GLOBAL_FRAMEWORK_PACKS) {
      expect(pack.jurisdiction.trim().length).toBeGreaterThan(0);
    }
  });
});
