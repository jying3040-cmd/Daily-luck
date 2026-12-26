/** Accepts both a full date and the eight digits available on a numeric mobile keyboard. */
export function normalizeBirthDateInput(value: string): string {
  const input = value.trim()
  const digits = input.replace(/\D/g, '')

  if (/^\d{8}$/.test(input)) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  }

  const match = /^(\d{4})\s*(?:年|[-/.])\s*(\d{1,2})\s*(?:月|[-/.])\s*(\d{1,2})\s*日?$/.exec(input)
  if (!match) return input

  return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
}
