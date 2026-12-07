// Commands that "just work" in standard LaTeX math (with amsmath/amssymb and
// the usual companions) and in KaTeX/MathJax. A command outside this list
// and outside the page's own macro table is treated as site-specific: the
// equation is copied as-is but reported approximate ("uses site-specific
// `\name`"), because the paste may not compile elsewhere.
//
// Hand-maintained from KaTeX's "Supported Functions" page
// (https://katex.org/docs/supported) plus the AMS / MathJax extras commonly
// emitted by ChatGPT, Claude, Wikipedia, arXiv and Stack Exchange.
// Names are stored without the leading backslash. Missing a genuinely
// standard command only costs a false "approximated" warning, so err on the
// side of inclusion; standardCommands.test.ts runs every captured fixture
// through `unknownCommands` to keep this list honest.
//
// Deliberately absent: KaTeX's blackboard shorthands (\R \N \Z \Q \C \Reals
// \reals \natnums \Complex \cnums) — standard LaTeX has none of them, and
// they are exactly what sites define for themselves (ProofWiki's `\R`), so
// they must come from the page's macro table or be flagged. MathJax's
// `\unicode` is absent for the same reason (MathJax-only). `\and` and
// `\sfrac` are absent too: neither KaTeX nor MathJax supports them.

const words = (s: string): string[] => s.trim().split(/\s+/);

const GROUPS: string[] = [
    // ── Control symbols (backslash + one non-letter) ──
    '{', '}', '|', ',', ':', ';', '!', ' ', '\\', '#', '$', '%', '&', '_', '>', '<',
    "'", '`', '"', '^', '~', '=', '.', '-', '/', '(', ')', '[', ']', '@', '+', '*',
    '\t', '\n', '\r',

    // ── Greek ──
    ...words(`
        alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa
        lambda mu nu xi omicron pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
        Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma
        Tau Upsilon Phi Chi Psi Omega varGamma varDelta varTheta varLambda varXi varPi varSigma
        varUpsilon varPhi varPsi varOmega digamma
        upalpha upbeta upgamma updelta upepsilon upvarepsilon upzeta upeta uptheta upvartheta upiota
        upkappa uplambda upmu upnu upxi uppi upvarpi uprho upvarrho upsigma upvarsigma uptau upupsilon
        upphi upvarphi upchi uppsi upomega
    `),

    // ── Letter-like symbols ──
    ...words(`
        aleph beth gimel daleth eth hbar hslash ell wp Re Im partial nabla infty infin imath jmath
        Bbbk complement Finv Game mho backprime prime emptyset varnothing O o S P dag ddag
        dagger ddagger copyright circledR circledS pounds yen euro maltese checkmark degree
        flat natural sharp clubsuit diamondsuit heartsuit spadesuit clubs diamonds hearts spades
        angle measuredangle sphericalangle top bot forall exists nexists neg lnot
        Box square blacksquare Diamond lozenge blacklozenge triangle triangledown blacktriangle
        blacktriangledown bigstar star diagdown diagup surd cdots ldots dots dotsb dotsc dotsi dotsm
        dotso vdots ddots iddots mathellipsis mathsterling minuso
        KaTeX LaTeX TeX
        Alef alef alefsym Bbb real image isin notin
        weierp sub sube supe empty And bull text
    `),

    // ── Binary operators ──
    ...words(`
        pm mp times div cdot cdotp ldotp centerdot ast circ bullet diamond oplus ominus otimes oslash odot
        bigcirc setminus smallsetminus cap cup sqcap sqcup uplus wedge vee land lor amalg wr
        barwedge veebar doublebarwedge curlywedge curlyvee Cap Cup doublecap doublecup
        boxplus boxminus boxtimes boxdot circleddash circledast circledcirc divideontimes
        dotplus intercal leftthreetimes rightthreetimes ltimes rtimes lhd rhd unlhd unrhd
        bigtriangleup bigtriangledown triangleleft triangleright mod bmod pmod pod gtrdot lessdot
    `),

    // ── Relations ──
    ...words(`
        eq ne neq le leq ge geq ll gg lll ggg llless gggtr lt gt
        equiv approx approxeq sim simeq cong asymp propto varpropto doteq doteqdot Doteq
        fallingdotseq risingdotseq coloneqq Coloneqq coloneq Coloneq eqqcolon Eqqcolon eqcolon
        Eqcolon colonapprox Colonapprox colonsim Colonsim dblcolon vcentcolon ratio
        subset supset subseteq supseteq subseteqq supseteqq subsetneq supsetneq subsetneqq supsetneqq
        varsubsetneq varsupsetneq varsubsetneqq varsupsetneqq nsubseteq nsupseteq nsubseteqq nsupseteqq
        Subset Supset sqsubset sqsupset sqsubseteq sqsupseteq
        in ni owns notni nin mid nmid parallel nparallel shortmid nshortmid shortparallel nshortparallel
        perp vdash dashv Vdash vDash Vvdash VDash nvdash nvDash nVdash nVDash models
        smile frown smallsmile smallfrown bowtie Join
        prec succ preceq succeq precsim succsim precapprox succapprox preccurlyeq succcurlyeq
        curlyeqprec curlyeqsucc nprec nsucc npreceq nsucceq precneqq succneqq precnsim succnsim
        precnapprox succnapprox
        lessgtr gtrless lesseqgtr gtreqless lesseqqgtr gtreqqless lessapprox gtrapprox lesssim gtrsim
        leqq geqq leqslant geqslant eqslantless eqslantgtr lneq gneq lneqq gneqq lvertneqq gvertneqq
        lnsim gnsim lnapprox gnapprox nless ngtr nleq ngeq nleqq ngeqq nleqslant ngeqslant
        ncong nsim thicksim thickapprox backsim backsimeq eqsim bumpeq Bumpeq circeq triangleq
        between pitchfork therefore because vartriangle vartriangleleft vartriangleright
        trianglelefteq trianglerighteq ntriangleleft ntriangleright ntrianglelefteq ntrianglerighteq
        blacktriangleleft blacktriangleright multimap
        questeq measeq eqdef stareq
    `),

    // ── Arrows ──
    ...words(`
        to gets leftarrow rightarrow uparrow downarrow updownarrow leftrightarrow
        Leftarrow Rightarrow Uparrow Downarrow Updownarrow Leftrightarrow
        longleftarrow longrightarrow longleftrightarrow Longleftarrow Longrightarrow Longleftrightarrow
        mapsto longmapsto mapsfrom hookleftarrow hookrightarrow nearrow searrow swarrow nwarrow
        leftharpoonup leftharpoondown rightharpoonup rightharpoondown upharpoonleft upharpoonright
        downharpoonleft downharpoonright restriction leftrightharpoons rightleftharpoons
        leftleftarrows rightrightarrows upuparrows downdownarrows leftrightarrows rightleftarrows
        Lleftarrow Rrightarrow Lsh Rsh looparrowleft looparrowright circlearrowleft circlearrowright
        curvearrowleft curvearrowright twoheadleftarrow twoheadrightarrow leftarrowtail rightarrowtail
        leftrightsquigarrow rightsquigarrow leadsto dashleftarrow dashrightarrow
        nleftarrow nrightarrow nLeftarrow nRightarrow nleftrightarrow nLeftrightarrow
        impliedby implies iff Harr harr hArr Larr larr lArr Rarr rarr rArr lrarr Lrarr lrArr
        uarr Uarr uArr darr Darr dArr
        xleftarrow xrightarrow xLeftarrow xRightarrow xleftrightarrow xLeftrightarrow
        xhookleftarrow xhookrightarrow xmapsto xtwoheadleftarrow xtwoheadrightarrow
        xleftharpoonup xleftharpoondown xrightharpoonup xrightharpoondown xleftrightharpoons
        xrightleftharpoons xtofrom xlongequal
        longleftrightarrows
    `),

    // ── Big operators and integrals ──
    ...words(`
        sum prod coprod int iint iiint iiiint idotsint oint oiint oiiint intop smallint
        bigcap bigcup bigsqcup biguplus bigvee bigwedge bigodot bigoplus bigotimes
        sumop prodop
    `),

    // ── Named functions (log-like) ──
    ...words(`
        arcsin arccos arctan arccot arcsec arccsc arctg arcctg sin cos tan cot sec csc
        sinh cosh tanh coth sech csch ch sh th cth cotg ctg tg cosec
        arg deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min Pr sup
        injlim projlim varinjlim varprojlim varliminf varlimsup plim argmax argmin
        operatorname operatornamewithlimits
    `),

    // ── Delimiters and sizing ──
    ...words(`
        left right middle big Big bigg Bigg bigl Bigl biggl Biggl bigr Bigr biggr Biggr bigm Bigm biggm Biggm
        lbrace rbrace lbrack rbrack langle rangle lang rang lceil rceil lfloor rfloor lgroup rgroup
        lmoustache rmoustache vert Vert lvert rvert lVert rVert backslash ulcorner urcorner
        llcorner lrcorner llbracket rrbracket lBrace rBrace lparen rparen
    `),

    // ── Fractions, binomials, roots ──
    ...words(`
        frac dfrac tfrac cfrac genfrac over atop above choose brace brack binom dbinom tbinom
        sqrt root of
    `),

    // ── Accents ──
    ...words(`
        acute bar breve check ddot dddot ddddot dot grave hat widehat tilde widetilde utilde vec
        overline underline overbrace underbrace overgroup undergroup overleftarrow overrightarrow
        overleftrightarrow underleftarrow underrightarrow underleftrightarrow overlinesegment
        underlinesegment overleftharpoon overrightharpoon Overrightarrow mathring widecheck
        underbar
    `),

    // ── Fonts and styles ──
    ...words(`
        mathrm mathit mathbf mathsf mathtt mathcal mathscr mathbb mathfrak mathnormal mathbfit
        boldsymbol bm bold pmb Bbb frak cal mit
        rm it bf sf tt cal frak
        textrm textit textbf textsf texttt textnormal textup textmd textsl textsc emph textmd
        text mbox hbox fbox
        displaystyle textstyle scriptstyle scriptscriptstyle
        tiny Tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge
        mathop mathbin mathrel mathopen mathclose mathpunct mathinner mathord
        operatorname
    `),

    // ── Layout: scripts, stacking, boxes, spacing ──
    ...words(`
        limits nolimits displaylimits
        overset underset stackrel stackbin substack sideset prescript
        boxed colorbox fcolorbox framebox cancel bcancel xcancel cancelto sout not
        phantom hphantom vphantom smash mathllap mathrlap mathclap llap rlap clap raisebox
        quad qquad enspace enskip thinspace medspace thickspace negthinspace negmedspace
        negthickspace hspace hskip mskip kern mkern mspace space nobreakspace nobreak allowbreak
        hfill hfil vfill strut mathstrut
        newline cr crcr hline hdashline cline vline
        tag label nonumber notag ref eqref href url
        color textcolor bgcolor
        begin end
        hdots
        lim
        intertext shortintertext
        newcommand renewcommand providecommand def gdef edef xdef let DeclareMathOperator
        colon bra ket braket Bra Ket rule char mathchoice ce pu Dagger plusmn sect exist thetasym
        textdollar textdegree eqcirc backepsilon vcenter verb relax displaylines
    `),
];

/** Commands (without the backslash) that KaTeX/MathJax and standard LaTeX math accept. */
export const STANDARD_COMMANDS: ReadonlySet<string> = new Set(GROUPS);
