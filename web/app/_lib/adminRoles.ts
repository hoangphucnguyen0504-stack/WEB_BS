export function isStaffRole(role: string) {
  return role.length > 0 && role !== 'customer';
}

export const adminDestinationPermissions = {
  dashboard: ['dashboard.read'], plates: ['plates.read'], consultations: ['consultations.read'],
  crm: ['customers.read'], transactions: ['transactions.read'], news: ['posts.read'], banners: ['banners.read'],
  'sold-plates': ['sold-plates.read'],
  'home-shelves': ['settings.manage'], cms: ['branches.manage', 'settings.manage'],
  catalog: ['categories.read', 'plates.read', 'settings.manage'], import: ['plates.import', 'plates.export'],
  rbac: ['users.read'], system: ['notifications.read', 'dashboard.read', 'settings.manage'],
} satisfies Record<string, string[]>;

export type AdminDestination = keyof typeof adminDestinationPermissions;

export function accessibleAdminDestinations(permissions: string[], isSuperAdmin: boolean) {
  return (Object.keys(adminDestinationPermissions) as AdminDestination[]).filter(destination =>
    isSuperAdmin || adminDestinationPermissions[destination].some(permission => permissions.includes(permission)),
  );
}
