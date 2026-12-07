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

/**
 * Further glyphs MathML carries as literal Unicode (operators, arrows,
 * relations, letter-like symbols, Greek variants). Used by `mathmlToLatex`
 * only, after GREEK_MAP and SYMBOL_MAP, so KaTeX reconstruction is unchanged.
 * Values carry no trailing space: the converter adds separators itself.
 */
export const MATHML_SYMBOL_MAP: Record<string, string> = {
    // relations
    "⊇": "\\supseteq", "⊃": "\\supset", "⊊": "\\subsetneq", "⊋": "\\supsetneq",
    "≅": "\\cong", "∼": "\\sim", "≃": "\\simeq", "∝": "\\propto", "≪": "\\ll", "≫": "\\gg",
    "⊥": "\\perp", "∥": "\\parallel", "∣": "\\mid", "∤": "\\nmid", "≺": "\\prec", "≻": "\\succ",
    "⪯": "\\preceq", "⪰": "\\succeq", "⊢": "\\vdash", "⊨": "\\models", "≐": "\\doteq",
    "≜": "\\triangleq", "≦": "\\leqq", "≧": "\\geqq", "⩽": "\\leqslant", "⩾": "\\geqslant",
    "≰": "\\nleq", "≱": "\\ngeq", "≢": "\\not\\equiv", "∋": "\\ni", "≔": ":=",
    // arrows
    "←": "\\leftarrow", "↔": "\\leftrightarrow", "⇐": "\\Leftarrow", "↑": "\\uparrow",
    "↓": "\\downarrow", "↦": "\\mapsto", "⟶": "\\longrightarrow", "⟵": "\\longleftarrow",
    "⟼": "\\longmapsto", "↪": "\\hookrightarrow", "⟹": "\\implies", "⟸": "\\impliedby",
    "⟺": "\\iff", "⇑": "\\Uparrow", "⇓": "\\Downarrow", "⇀": "\\rightharpoonup",
    // binary operators and big operators
    "∘": "\\circ", "∙": "\\bullet", "•": "\\bullet", "·": "\\cdot", "⊕": "\\oplus", "⊗": "\\otimes",
    "⊙": "\\odot", "⊖": "\\ominus", "†": "\\dagger", "‡": "\\ddagger", "∗": "\\ast", "⋆": "\\star",
    "∖": "\\setminus", "⨯": "\\times", "∮": "\\oint", "∬": "\\iint", "∭": "\\iiint",
    "⋂": "\\bigcap", "⋃": "\\bigcup", "⨁": "\\bigoplus", "⨂": "\\bigotimes", "⋁": "\\bigvee", "⋀": "\\bigwedge",
    "∐": "\\coprod",
    // logic, misc symbols
    "∀": "\\forall", "∃": "\\exists", "∄": "\\nexists", "∴": "\\therefore", "∵": "\\because",
    "√": "\\surd", "∠": "\\angle", "△": "\\triangle", "°": "^{\\circ}", "⋮": "\\vdots", "⋱": "\\ddots",
    "ℓ": "\\ell", "ℏ": "\\hbar", "ℵ": "\\aleph", "℘": "\\wp", "ı": "\\imath", "ȷ": "\\jmath",
    // delimiters
    "⌊": "\\lfloor", "⌋": "\\rfloor", "⌈": "\\lceil", "⌉": "\\rceil", "⟨": "\\langle", "⟩": "\\rangle",
    "〈": "\\langle", "〉": "\\rangle", "‖": "\\|",
    // Greek variants (MathJax writes \\epsilon as ϵ and \\phi as ϕ)
    "ϵ": "\\epsilon", "ϑ": "\\vartheta", "ϕ": "\\phi", "ϖ": "\\varpi", "ϱ": "\\varrho", "ς": "\\varsigma",
    // letter-like symbols
    "ℝ": "\\mathbb{R}", "ℕ": "\\mathbb{N}", "ℤ": "\\mathbb{Z}", "ℚ": "\\mathbb{Q}", "ℂ": "\\mathbb{C}",
    "ℙ": "\\mathbb{P}", "ℍ": "\\mathbb{H}",
    "ℒ": "\\mathcal{L}", "ℱ": "\\mathcal{F}", "ℋ": "\\mathcal{H}", "ℐ": "\\mathcal{I}", "ℳ": "\\mathcal{M}",
    "ℛ": "\\mathcal{R}", "ℬ": "\\mathcal{B}", "ℰ": "\\mathcal{E}",
    "ℭ": "\\mathfrak{C}", "ℌ": "\\mathfrak{H}", "ℑ": "\\Im", "ℜ": "\\Re", "ℨ": "\\mathfrak{Z}",
    // primes
    "′": "'", "″": "''", "‴": "'''",
};
