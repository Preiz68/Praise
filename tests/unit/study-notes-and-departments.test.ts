import { describe, expect, it } from "vitest";
import { parseStructuredNotesText } from "@/modules/study-notes/note-parser";
import { formatChemicalNotation } from "@/components/study-notes/AcademicNoteRenderer";

describe("Structured Study Notes bulk parser", () => {
  it("parses numbered points with supporting chemical reactions and explanations", () => {
    const raw = `
1. Oxygen is the most abundant element in nature by mass in the Earth's crust.

2. Oxygen supports combustion but is not itself combustible.

3. Alkalis such as calcium hydroxide react with ammonium salts to liberate ammonia gas.
Reaction:
Ca(OH)2 + 2NH4Cl -> CaCl2 + 2NH3 + 2H2O
Explanation:
Ammonia is liberated and can be identified using damp red litmus paper, which turns blue.

4. Oxygen is relatively electronegative and commonly forms oxides with other elements.
`;

    const points = parseStructuredNotesText(raw);
    expect(points).toHaveLength(4);
    expect(points.map((p) => p.position)).toEqual([1, 2, 3, 4]);
    expect(points[0]?.statement).toContain("most abundant element");
    expect(points[0]?.blocks).toHaveLength(0);

    expect(points[2]?.statement).toContain("Alkalis such as calcium hydroxide");
    expect(points[2]?.blocks).toHaveLength(2);
    expect(points[2]?.blocks[0]?.type).toBe("REACTION");
    expect(points[2]?.blocks[0]?.content).toBe("Ca(OH)2 + 2NH4Cl -> CaCl2 + 2NH3 + 2H2O");
    expect(points[2]?.blocks[1]?.type).toBe("EXPLANATION");
    expect(points[2]?.blocks[1]?.content).toContain("damp red litmus paper");
  });

  it("parses equations, worked examples, subheadings, and bullet lists beneath points", () => {
    const raw = `
1. Chemical equilibrium is established when the forward and backward reaction rates become equal.
Equation: K_c = \\frac{[NH_3]^2}{[N_2][H_2]^3}
### Characteristics of Dynamic Equilibrium
- Forward rate equals reverse rate
- Macroscopic properties remain constant
Worked Example: Calculate Kc when [NH3] = 0.4 M, [N2] = 0.2 M, [H2] = 0.5 M.
`;

    const points = parseStructuredNotesText(raw);
    expect(points).toHaveLength(1);
    const blocks = points[0]!.blocks;
    expect(blocks.map((b) => b.type)).toEqual([
      "EQUATION",
      "SUBHEADING",
      "BULLET_LIST",
      "WORKED_EXAMPLE",
    ]);
    expect(blocks[2]?.metadata?.items).toEqual([
      "Forward rate equals reverse rate",
      "Macroscopic properties remain constant",
    ]);
  });
});

describe("Chemical formula and reaction formatting", () => {
  it("converts ASCII chemical formulas and reaction arrows to Unicode subscripts and arrows", () => {
    expect(formatChemicalNotation("Ca(OH)2 + 2NH4Cl -> CaCl2 + 2NH3 + 2H2O")).toBe(
      "Ca(OH)₂ + 2NH₄Cl → CaCl₂ + 2NH₃ + 2H₂O"
    );
    expect(formatChemicalNotation("N2 + 3H2 <=> 2NH3")).toBe("N₂ + 3H₂ ⇌ 2NH₃");
    expect(formatChemicalNotation("Fe^{3+} + 3OH^- -> Fe(OH)3")).toBe(
      "Fe³⁺ + 3OH⁻ → Fe(OH)₃"
    );
  });

  it("preserves explicit LaTeX expressions untouched for KaTeX rendering", () => {
    const latex = "$K_c = \\frac{[C]^2}{[A][B]}$";
    expect(formatChemicalNotation(latex)).toBe(latex);
  });
});
