import { authPersistentTokenRestartJourney } from './auth.persistent-token-restart.journey.ts'

export const ALL_JOURNEYS = [
  authPersistentTokenRestartJourney,
] as const

export {
  authPersistentTokenRestartJourney,
}