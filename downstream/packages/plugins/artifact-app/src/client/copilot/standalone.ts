/**
 * Standalone copilot bundle for the share shell: exposes the same core the React
 * client mounts, as a plain IIFE assigning window.__dshCockpitCopilot. No framework
 * and no platform imports, so the server-rendered share page can load it directly.
 *
 * @module client/copilot/standalone
 */

import { mountCockpitCopilot, type CopilotMountOptions } from './core.ts'

declare global {
  interface Window {
    __dshCockpitCopilot?: { mount(options: CopilotMountOptions): () => void }
  }
}

window.__dshCockpitCopilot = { mount: mountCockpitCopilot }