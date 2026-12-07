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
    // U+03B5 ε / U+03C6 φ are the *variant* shapes (\varepsilon, \varphi);
    // U+03F5 ϵ / U+03D5 ϕ are \epsilon / \phi (Unicode/MathJax convention).
    "ε": "\\varepsilon", "ϵ": "\\epsilon", "ζ": "\\zeta", "η": "\\eta", "θ": "\\theta",
    "ι": "\\iota", "κ": "\\kappa", "λ": "\\lambda", "μ": "\\mu",
    "ν": "\\nu", "ξ": "\\xi", "ο": "o", "π": "\\pi", "ρ": "\\rho",
    "σ": "\\sigma", "τ": "\\tau", "υ": "\\upsilon", "φ": "\\varphi", "ϕ": "\\phi",
    "χ": "\\chi", "ψ": "\\psi", "ω": "\\omega",
    // Capitals that look like Latin letters have no LaTeX command (\Alpha
    // does not exist): use the upright Latin letter.
    "Α": "\\mathrm{A}", "Β": "\\mathrm{B}", "Γ": "\\Gamma", "Δ": "\\Delta",
    "Ε": "\\mathrm{E}", "Ζ": "\\mathrm{Z}", "Η": "\\mathrm{H}", "Θ": "\\Theta",
    "Ι": "\\mathrm{I}", "Κ": "\\mathrm{K}", "Λ": "\\Lambda", "Μ": "\\mathrm{M}",
    "Ν": "\\mathrm{N}", "Ξ": "\\Xi", "Ο": "\\mathrm{O}", "Π": "\\Pi", "Ρ": "\\mathrm{P}",
    "Σ": "\\Sigma", "Τ": "\\mathrm{T}", "Υ": "\\Upsilon", "Φ": "\\Phi",
    "Χ": "\\mathrm{X}", "Ψ": "\\Psi", "Ω": "\\Omega",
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
    // Greek variants (ϵ and ϕ live in GREEK_MAP)
    "ϑ": "\\vartheta", "ϖ": "\\varpi", "ϱ": "\\varrho", "ς": "\\varsigma",
    // letter-like symbols
    "ℝ": "\\mathbb{R}", "ℕ": "\\mathbb{N}", "ℤ": "\\mathbb{Z}", "ℚ": "\\mathbb{Q}", "ℂ": "\\mathbb{C}",
    "ℙ": "\\mathbb{P}", "ℍ": "\\mathbb{H}",
    "ℒ": "\\mathcal{L}", "ℱ": "\\mathcal{F}", "ℋ": "\\mathcal{H}", "ℐ": "\\mathcal{I}", "ℳ": "\\mathcal{M}",
    "ℛ": "\\mathcal{R}", "ℬ": "\\mathcal{B}", "ℰ": "\\mathcal{E}",
    "ℭ": "\\mathfrak{C}", "ℌ": "\\mathfrak{H}", "ℑ": "\\Im", "ℜ": "\\Re", "ℨ": "\\mathfrak{Z}",
    // primes
    "′": "'", "″": "''", "‴": "'''",
};
