import type { Access, FieldAccess } from 'payload'

export type AdminRole = 'owner' | 'manager' | 'atelier'

export interface AdminUser {
  id: string
  email: string
  name?: string
  role?: AdminRole
  active?: boolean
}

function getAdmin(user: unknown): AdminUser | null {
  if (!user || typeof user !== 'object') return null
  const candidate = user as Partial<AdminUser>
  if (candidate.active === false) return null
  if (!candidate.role) return null
  return candidate as AdminUser
}

export const isActiveAdmin: Access = ({ req }) => {
  return getAdmin(req.user) !== null
}

export const isOwner: Access = ({ req }) => {
  return getAdmin(req.user)?.role === 'owner'
}

export const isOwnerOrManager: Access = ({ req }) => {
  const role = getAdmin(req.user)?.role
  return role === 'owner' || role === 'manager'
}

export const isOwnerField: FieldAccess = ({ req }) => {
  return getAdmin(req.user)?.role === 'owner'
}

export const neverAllow: Access = () => false
