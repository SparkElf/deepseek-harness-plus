import { authPersistentTokenRestartJourney } from './auth.persistent-token-restart.journey.ts'
import { knowledgeNavAndSmokeJourney } from './knowledge.nav-and-smoke.journey.ts'
import { sessionExportLifecycleJourney } from './session-export.lifecycle.journey.ts'
import { settingsProactiveAndResidentJourney } from './settings.proactive-and-resident.journey.ts'
import { sidebarRightDockingPersistenceJourney } from './sidebar-right.docking-persistence.journey.ts'
import { skillsPlazaBrowseAndToggleJourney } from './skills-plaza.browse-and-toggle.journey.ts'
import { workspaceChatLifecycleJourney } from './workspace-chat.lifecycle.journey.ts'

export const ALL_JOURNEYS = [
  authPersistentTokenRestartJourney,
  workspaceChatLifecycleJourney,
  sidebarRightDockingPersistenceJourney,
  settingsProactiveAndResidentJourney,
  sessionExportLifecycleJourney,
  skillsPlazaBrowseAndToggleJourney,
  knowledgeNavAndSmokeJourney,
] as const

export {
  authPersistentTokenRestartJourney,
  knowledgeNavAndSmokeJourney,
  sessionExportLifecycleJourney,
  settingsProactiveAndResidentJourney,
  sidebarRightDockingPersistenceJourney,
  skillsPlazaBrowseAndToggleJourney,
  workspaceChatLifecycleJourney,
}
