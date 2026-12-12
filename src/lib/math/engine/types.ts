export type EquivalenceMode = "exact" | "numeric" | "symbolic";
export type AnswerFormat = "plain" | "latex";

export interface AcceptedAnswerConfigItem {
  id?: string;
  expression: string;
  format?: AnswerFormat;
  equivalenceMode?: EquivalenceMode;
  tolerance?: number;
  toleranceType?: "absolute" | "percentage";
}

export interface MathematicalAnswerConfig {
  acceptedAnswers: AcceptedAnswerConfigItem[];
  allowEquivalentForms: boolean;
  allowEquivalentNotation: boolean;
  caseSensitive: boolean;
  ignoreWhitespace: boolean;
  requiredUnit?: string | null;
  allowMissingUnit?: boolean;
}

export type MathAstNode =
  | { kind: "number"; raw: string }
  | { kind: "variable"; name: string }
  | { kind: "constant"; name: "pi" | "e" }
  | { kind: "unary"; op: "-" | "+"; arg: MathAstNode }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "^"; left: MathAstNode; right: MathAstNode }
  | {
      kind: "func";
      name: "sqrt" | "nthroot" | "abs" | "sin" | "cos" | "tan" | "log" | "ln";
      args: MathAstNode[];
    };

export interface Rational {
  num: bigint;
  den: bigint;
}

export interface AnswerValidationDetail {
  isCorrect: boolean;
  matchedRuleId: string | null;
  matchedExpression: string | null;
  gradingMethod: EquivalenceMode | "mcq" | "multiple_select" | "numerical" | "none";
  normalizedStudentInput: string;
  originalStudentInput: string;
  reason?: string;
}
