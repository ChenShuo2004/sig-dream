// ShipIt needs the 0.1.0 executable name, but Electron looks up Helpers by
// CFBundleName. Prefer the current Helper even when its legacy copy exists.
export function macHelperNames(executable: string): string[] {
  if (executable === 'OpenTV') return ['sig-dream Helper', 'OpenDesign TV Helper', 'OpenTV Helper', 'Electron Helper'];
  if (executable === 'Electron') return ['Electron Helper'];
  return [`${executable} Helper`, 'Electron Helper'];
}
