/** Path conversions between WSL, Windows, and UNC forms for the dual-runtime verify kit. */

/** WSL distribution that hosts the repository; override per target when it differs. */
export const WSL_DISTRO = 'Ubuntu-24.04'

/**
 * Convert a WSL absolute path to the Windows UNC path that ego-browser's Node runtime can read.
 * @param path - WSL absolute path starting with `/`.
 * @param distro - WSL distribution name.
 * @returns `\\wsl.localhost\<distro>\...` path for `node:fs` on Windows.
 */
export function wslToUnc(path, distro = WSL_DISTRO) {
  return `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`
}

/**
 * Convert a WSL absolute path to the UNC file URL that ego-browser's Node runtime can import.
 * @param path - WSL absolute path starting with `/`.
 * @param distro - WSL distribution name.
 * @returns `file://wsl.localhost/<distro>/...` URL verified importable from ego nodejs.
 */
export function wslToFileUrl(path, distro = WSL_DISTRO) {
  return `file://wsl.localhost/${distro}${path}`
}

/**
 * Convert a Windows drive path to its WSL `/mnt/<drive>` mount.
 * @param path - `C:/...` or `C:\...` path; other inputs pass through unchanged.
 * @returns WSL-accessible path for the same file.
 */
export function winToWsl(path) {
  const match = path.replaceAll('\\', '/').match(/^([A-Za-z]):\/(.*)$/u)
  if (!match) return path
  return `/mnt/${match[1].toLowerCase()}/${match[2]}`
}

/**
 * Convert a WSL `/mnt/<drive>` mount back to the Windows drive path.
 * @param path - `/mnt/c/...` path; other inputs pass through unchanged.
 * @returns `C:/...` path for the same file.
 */
export function wslToWin(path) {
  const match = path.match(/^\/mnt\/([a-z])\/(.*)$/u)
  if (!match) return path
  return `${match[1].toUpperCase()}:/${match[2]}`
}

/**
 * Make a path readable by `node:fs` on the current runtime: WSL paths become UNC on Windows.
 * @param path - absolute path in either WSL or Windows form.
 * @param distro - WSL distribution name used when conversion is needed.
 * @returns path the local `node:fs` can open.
 */
export function readablePath(path, distro = WSL_DISTRO) {
  if (process.platform === 'win32' && path.startsWith('/')) return wslToUnc(path, distro)
  return path
}
