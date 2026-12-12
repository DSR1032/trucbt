export type AngleUnit = "DEG" | "RAD";

type Token =
  { kind: "num"; value: number } | { kind: "id"; value: string } | { kind: "op"; value: string };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error("Factorial requires an integer from 0 to 170");
  }
  let acc = 1;
  for (let i = 2; i <= n; i += 1) acc *= i;
  return acc;
}

function tokenize(raw: string): Token[] {
  const normalized = raw
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/π/g, "pi")
    .replace(/√/g, "sqrt");

  const tokens: Token[] = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i] ?? "";
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && /\d/.test(normalized[i + 1] ?? ""))) {
      const slice = normalized.slice(i);
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(slice);
      if (!match) throw new Error("Invalid number");
      const value = Number(match[0]);
      if (!Number.isFinite(value)) throw new Error("Number out of range");
      tokens.push({ kind: "num", value });
      i += match[0].length;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const slice = normalized.slice(i);
      const match = /^[a-zA-Z_]+/.exec(slice);
      if (!match) throw new Error("Invalid identifier");
      tokens.push({ kind: "id", value: match[0].toLowerCase() });
      i += match[0].length;
      continue;
    }
    if ("+-*/%^!()".includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }

  // Insert implicit multiplication between adjacent value/group tokens (e.g. 2pi, 2(3), (1)(2)).
  const withImplicit: Token[] = [];
  const endsValue = (t: Token) =>
    t.kind === "num" ||
    (t.kind === "op" && (t.value === ")" || t.value === "!")) ||
    (t.kind === "id" && (t.value in CONSTANTS || t.value === "ans"));
  const startsValue = (t: Token) =>
    t.kind === "num" || t.kind === "id" || (t.kind === "op" && t.value === "(");

  for (const token of tokens) {
    const prev = withImplicit[withImplicit.length - 1];
    if (prev && endsValue(prev) && startsValue(token)) {
      withImplicit.push({ kind: "op", value: "*" });
    }
    withImplicit.push(token);
  }
  return withImplicit;
}

/** Evaluates a scientific math expression safely without eval/Function. */
export function evaluateMathExpression(expr: string, angleUnit: AngleUnit, ans: number): number {
  const tokens = tokenize(expr);
  if (tokens.length === 0) throw new Error("Empty expression");
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => {
    const t = tokens[pos];
    pos += 1;
    return t;
  };
  const toRad = (v: number) => (angleUnit === "DEG" ? (v * Math.PI) / 180 : v);
  const fromRad = (v: number) => (angleUnit === "DEG" ? (v * 180) / Math.PI : v);

  function applyFn(name: string, arg: number): number {
    switch (name) {
      case "sin":
        return Math.sin(toRad(arg));
      case "cos":
        return Math.cos(toRad(arg));
      case "tan":
        return Math.tan(toRad(arg));
      case "asin":
        return fromRad(Math.asin(arg));
      case "acos":
        return fromRad(Math.acos(arg));
      case "atan":
        return fromRad(Math.atan(arg));
      case "sinh":
        return Math.sinh(arg);
      case "cosh":
        return Math.cosh(arg);
      case "tanh":
        return Math.tanh(arg);
      case "ln":
        return Math.log(arg);
      case "log":
        return Math.log10(arg);
      case "sqrt":
        return Math.sqrt(arg);
      case "abs":
        return Math.abs(arg);
      case "exp":
        return Math.exp(arg);
      default:
        throw new Error(`Unknown function "${name}"`);
    }
  }

  function parseExpr(): number {
    let left = parseTerm();
    for (;;) {
      const t = peek();
      if (t?.kind === "op" && (t.value === "+" || t.value === "-")) {
        consume();
        const right = parseTerm();
        left = t.value === "+" ? left + right : left - right;
      } else {
        return left;
      }
    }
  }

  function parseTerm(): number {
    let left = parseUnary();
    for (;;) {
      const t = peek();
      if (t?.kind === "op" && (t.value === "*" || t.value === "/" || t.value === "%")) {
        consume();
        const right = parseUnary();
        if ((t.value === "/" || t.value === "%") && right === 0) {
          throw new Error("Division by zero");
        }
        left = t.value === "*" ? left * right : t.value === "/" ? left / right : left % right;
      } else {
        return left;
      }
    }
  }

  function parseUnary(): number {
    const t = peek();
    if (t?.kind === "op" && (t.value === "+" || t.value === "-")) {
      consume();
      const val = parseUnary();
      return t.value === "-" ? -val : val;
    }
    return parsePower();
  }

  function parsePower(): number {
    const base = parsePostfix();
    const t = peek();
    if (t?.kind === "op" && t.value === "^") {
      consume();
      return Math.pow(base, parseUnary());
    }
    return base;
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek()?.kind === "op" && peek()?.value === "!") {
      consume();
      val = factorial(val);
    }
    return val;
  }

  function parsePrimary(): number {
    const t = consume();
    if (!t) throw new Error("Unexpected end of expression");
    if (t.kind === "num") return t.value;
    if (t.kind === "id") {
      if (t.value === "ans") return ans;
      const constant = CONSTANTS[t.value];
      if (constant !== undefined) return constant;
      const next = consume();
      if (next?.kind !== "op" || next.value !== "(") {
        throw new Error(`Expected "(" after ${t.value}`);
      }
      const arg = parseExpr();
      const close = consume();
      if (close?.kind !== "op" || close.value !== ")") {
        throw new Error('Missing closing ")"');
      }
      return applyFn(t.value, arg);
    }
    if (t.kind === "op" && t.value === "(") {
      const val = parseExpr();
      const close = consume();
      if (close?.kind !== "op" || close.value !== ")") {
        throw new Error('Missing closing ")"');
      }
      return val;
    }
    throw new Error(`Unexpected token "${t.value}"`);
  }

  const result = parseExpr();
  if (pos < tokens.length) throw new Error("Unexpected trailing input");
  if (!Number.isFinite(result)) throw new Error("Math error");
  return Object.is(result, -0) ? 0 : result;
}
