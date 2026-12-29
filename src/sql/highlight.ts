import type { SyntaxColors } from "../theme/syntaxThemes"
import {
  ALIAS_STOPWORDS,
  EXPRESSION_KEYWORDS,
  FUNCTIONS,
  HIGHLIGHT_KEYWORDS,
  JOIN_KEYWORDS,
  PREDICATE_KEYWORDS,
  RESERVED,
  STATEMENT_KEYWORDS,
  TYPES,
  VALUE_FUNCTIONS,
} from "./completion/keywords"
import { tokenize, type Token, type TokenType } from "./completion/tokenizer"

export type HighlightCategory = keyof SyntaxColors

/** A run of source text and how it is colored; `ws` is the whitespace between tokens. */
export interface HighlightSegment {
  category: HighlightCategory | "ws"
  text: string
}

const phraseWords = (phrases: string[]) => phrases.flatMap((phrase) => phrase.split(" "))

const KEYWORDS = new Set(
  [
    ...RESERVED,
    ...ALIAS_STOPWORDS,
    ...phraseWords([...STATEMENT_KEYWORDS, ...JOIN_KEYWORDS, ...PREDICATE_KEYWORDS, ...EXPRESSION_KEYWORDS]),
    ...HIGHLIGHT_KEYWORDS,
  ].filter((word) => !VALUE_FUNCTIONS.has(word)),
)
const FUNCTION_NAMES = new Set(FUNCTIONS.map((name) => name.toUpperCase()))
const TYPE_NAMES = new Set(TYPES.map((name) => name.toUpperCase()))

// Quoted identifiers keep the string color the highlighter always gave them
const CATEGORY_BY_TYPE: Partial<Record<TokenType, HighlightCategory>> = {
  quoted: "string",
  string: "string",
  number: "number",
  param: "number",
  comment: "comment",
}

// Many function names (age, position, format) are common column names, so they only count as functions when called
function wordCategory(upper: string, called: boolean): HighlightCategory {
  if (KEYWORDS.has(upper)) return "keyword"
  if (VALUE_FUNCTIONS.has(upper) || (called && FUNCTION_NAMES.has(upper))) return "function"
  if (TYPE_NAMES.has(upper)) return "type"
  return "ident"
}

/** How a token is colored; `next` is the token after it, which tells a function call from a column. */
export function tokenCategory(token: Token, next?: Token): HighlightCategory {
  if (token.type === "word") return wordCategory(token.upper, next?.type === "open")
  return CATEGORY_BY_TYPE[token.type] ?? "punct"
}

/** The source cut into colored runs that join back into exactly `sql`. */
export function highlightSql(sql: string): HighlightSegment[] {
  const segments: HighlightSegment[] = []
  let pos = 0
  const tokens = tokenize(sql)
  for (const [i, token] of tokens.entries()) {
    if (token.start > pos) segments.push({ category: "ws", text: sql.slice(pos, token.start) })
    segments.push({ category: tokenCategory(token, tokens[i + 1]), text: sql.slice(token.start, token.end) })
    pos = token.end
  }
  if (pos < sql.length) segments.push({ category: "ws", text: sql.slice(pos) })
  return segments
}
