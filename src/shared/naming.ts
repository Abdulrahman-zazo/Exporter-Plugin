/** Remove characters that are illegal in file names, collapse whitespace, limit length. */
export function sanitizeFileName(name: string, maxLength = 80): string {
  // eslint-disable-next-line no-control-regex
  let out = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
  out = out.replace(/\s+/g, ' ').trim()
  // Windows does not allow trailing dots/spaces.
  out = out.replace(/[. ]+$/, '')
  if (out.length > maxLength) out = out.slice(0, maxLength).trim()
  return out || 'export'
}

/**
 * Sanitise a list of base names and make them unique (case-insensitively)
 * by appending -2, -3, ... The extension is appended after de-duplication.
 */
export function uniqueFileNames(baseNames: string[], extension: string): string[] {
  const used = new Set<string>()
  const ext = extension ? (extension.startsWith('.') ? extension : '.' + extension) : ''
  return baseNames.map((raw) => {
    const base = sanitizeFileName(raw)
    let candidate = base
    let n = 2
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base}-${n}`
      n++
    }
    used.add(candidate.toLowerCase())
    return candidate + ext
  })
}
