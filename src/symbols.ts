// Unicode glyph and Greek letter → LaTeX command tables, shared by the
// KaTeX HTML and MathML → LaTeX converters.

export const SYMBOL_MAP: Record<string, string> = {
    // Common binary operators / relations KaTeX renders with a Unicode glyph
    // rather than the ASCII source character.
    "−": "-",       // minus sign
    "×": "\\times ",
    "÷": "\\div ",
    "⋅": "\\cdot ",
    "≤": "\\le ",
    "≥": "\\ge ",
    "≠": "\\neq ",
    "±": "\\pm ",
    "∓": "\\mp ",
    "≈": "\\approx ",
    "≡": "\\equiv ",
    "∞": "\\infty ",
    "∂": "\\partial ",
    "∇": "\\nabla ",
    "∫": "\\int ",
    "∑": "\\sum ",
    "∏": "\\prod ",
    "→": "\\to ",
    "⇒": "\\Rightarrow ",
    "⇔": "\\Leftrightarrow ",
    "∈": "\\in ",
    "∉": "\\notin ",
    "⊂": "\\subset ",
    "⊆": "\\subseteq ",
    "∪": "\\cup ",
    "∩": "\\cap ",
    "∅": "\\emptyset ",
    "¬": "\\neg ",
    "∧": "\\land ",
    "∨": "\\lor ",
    "…": "\\ldots ",
    "⋯": "\\cdots ",
    // Braces need escaping when they appear as literal delimiter glyphs.
    "{": "\\{",
    "}": "\\}",
};

export const GREEK_MAP: Record<string, string> = {
    "α": "\\alpha", "β": "\\beta", "γ": "\\gamma", "δ": "\\delta",
    "ε": "\\epsilon", "ζ": "\\zeta", "η": "\\eta", "θ": "\\theta",
    "ι": "\\iota", "κ": "\\kappa", "λ": "\\lambda", "μ": "\\mu",
    "ν": "\\nu", "ξ": "\\xi", "π": "\\pi", "ρ": "\\rho",
    "σ": "\\sigma", "τ": "\\tau", "υ": "\\upsilon", "φ": "\\phi",
    "χ": "\\chi", "ψ": "\\psi", "ω": "\\omega",
    "Α": "\\Alpha", "Β": "\\Beta", "Γ": "\\Gamma", "Δ": "\\Delta",
    "Ε": "\\Epsilon", "Ζ": "\\Zeta", "Η": "\\Eta", "Θ": "\\Theta",
    "Ι": "\\Iota", "Κ": "\\Kappa", "Λ": "\\Lambda", "Μ": "\\Mu",
    "Ν": "\\Nu", "Ξ": "\\Xi", "Π": "\\Pi", "Ρ": "\\Rho",
    "Σ": "\\Sigma", "Τ": "\\Tau", "Υ": "\\Upsilon", "Φ": "\\Phi",
    "Χ": "\\Chi", "Ψ": "\\Psi", "Ω": "\\Omega",
};
