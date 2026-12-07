import { describe, expect, it } from "vitest";
import { diffLines, diffStats, withContext } from "./diff";

describe("diffLines", () => {
  it("détecte ajouts, suppressions et lignes inchangées", () => {
    const d = diffLines("a\nb\nc\nd", "a\nB\nc\nd\ne")!;
    expect(d.map((l) => `${l.kind}:${l.text}`)).toEqual(["same:a", "del:b", "add:B", "same:c", "same:d", "add:e"]);
    expect(diffStats(d, "", "")).toEqual({ added: 2, removed: 1 });
  });

  it("aucun changement → que des lignes identiques", () => {
    const d = diffLines("x\ny", "x\ny")!;
    expect(d.every((l) => l.kind === "same")).toBe(true);
  });

  it("ne garde que le contexte autour des changements", () => {
    const before = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n");
    const after = before.replace("l10", "L10");
    const c = withContext(diffLines(before, after)!, 1);
    expect(c.filter(Boolean).map((l) => l!.text)).toEqual(["l9", "l10", "L10", "l11"]);
    expect(c[0]).toBeNull();
  });
});
