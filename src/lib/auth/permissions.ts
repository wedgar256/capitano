/**
 * Role-based permission model.
 *
 * The database table `roles` is the source of truth at runtime (administrators
 * can be given custom roles later); these constants define the built-in roles
 * that are seeded and used for authorisation checks.
 */

export const ALL_PERMISSIONS = [
  'dashboard:read',
  'dogs:write',
  'campaigns:write',
  'content:write',
  'settings:write',
  'donations:read',
  'donations:manage',
  'finance:read',
  'finance:write',
  'messages:manage',
  'users:manage',
  'audit:read',
] as const

export type Permission = (typeof ALL_PERMISSIONS)[number]

export const ROLE_PERMISSIONS: Record<string, { name: string; permissions: Permission[] }> = {
  super_admin: {
    name: 'Super administrator',
    permissions: [...ALL_PERMISSIONS],
  },
  admin: {
    name: 'Administrator',
    permissions: ALL_PERMISSIONS.filter((permission) => permission !== 'users:manage'),
  },
  editor: {
    name: 'Content editor',
    permissions: [
      'dashboard:read',
      'dogs:write',
      'campaigns:write',
      'content:write',
      'donations:read',
      'messages:manage',
    ],
  },
  viewer: {
    name: 'Read-only auditor',
    permissions: ['dashboard:read', 'donations:read', 'finance:read', 'audit:read'],
  },
}

export function hasPermission(permissions: readonly string[] | undefined, permission: Permission): boolean {
  if (!permissions) return false
  return permissions.includes(permission)
}

/** Permissions available to a role key (falls back to none). */
export function permissionsForRole(roleKey: string): Permission[] {
  return ROLE_PERMISSIONS[roleKey]?.permissions ?? []
}
