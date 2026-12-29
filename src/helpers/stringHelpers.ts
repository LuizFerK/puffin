export function capitalize(text: string) {
  return text.slice(0, 1).toUpperCase() + text.slice(1)
}

// The word alone, for when the count is shown apart: plural(3, "row") is "rows"
export function pluralWord(count: number, word: string, many = `${word}s`) {
  return count === 1 ? word : many
}

// plural(3, "row") is "3 rows"
export function plural(count: number, word: string, many = `${word}s`) {
  return `${count} ${pluralWord(count, word, many)}`
}
