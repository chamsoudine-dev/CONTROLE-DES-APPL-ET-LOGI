import { describe, expect, it } from "vitest";
import { projectTone } from "./Integrations";

describe("statut des projets Supabase", () => {
  it("ne confond pas INACTIVE avec ACTIVE", () => {
    expect(projectTone("ACTIVE_HEALTHY")).toBe("success");
    expect(projectTone("INACTIVE")).toBe("muted");
    expect(projectTone("PAUSED")).toBe("muted");
    expect(projectTone("COMING_UP")).toBe("warning");
  });
});
