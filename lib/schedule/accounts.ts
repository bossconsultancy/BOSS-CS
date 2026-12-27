import type { CategoryId } from '@/lib/social/brand'

// Shared between the browser and the server: which BOSS Instagram account belongs to which department.
export const MAIN_ACCOUNT = 'bossconsultancy'

export const DEPARTMENT_ACCOUNT: Partial<Record<CategoryId, string>> = {
  immigration: 'immigrationboss',
  education: 'edubosscs',
  employment: 'jobsbosscs',
  accounting: 'taxbosscs',
  travel: 'travelbosscs',
  business: 'businessbosscs',
}

/** Every BOSS account, main one first. */
export const BOSS_ACCOUNTS = [MAIN_ACCOUNT, ...Object.values(DEPARTMENT_ACCOUNT)]

/** The department's colour, for the dot next to an account name. */
export const ACCOUNT_COLOUR: Record<string, string> = {
  bossconsultancy: '#2E6DA4',
  immigrationboss: '#AB1E11',
  edubosscs: '#234C8B',
  jobsbosscs: '#EE7124',
  taxbosscs: '#02763A',
  travelbosscs: '#2E4454',
  businessbosscs: '#F1BE2A',
}
