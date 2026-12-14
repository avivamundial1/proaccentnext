/**
 * PROACCENT NEXT — Security Rules Verification Vectors (Dirty Dozen)
 * Documents expected PERMISSION_DENIED outcomes for adversarial payloads.
 */
export const DIRTY_DOZEN_TESTS = [
  { id: 1, description: 'Client self-assigns super_admin on create', expected: 'PERMISSION_DENIED' },
  { id: 2, description: 'Client escalates role on update', expected: 'PERMISSION_DENIED' },
  { id: 3, description: 'Client attempts list query on /users PII', expected: 'PERMISSION_DENIED' },
  { id: 4, description: 'External technician accesses taller_cita or recogida order', expected: 'PERMISSION_DENIED' },
  { id: 5, description: 'Customer support attempts to edit platform_config commissions', expected: 'PERMISSION_DENIED' },
  { id: 6, description: 'Client injects ghost field into service_orders update', expected: 'PERMISSION_DENIED' },
  { id: 7, description: 'Unverified email spoofing admin email', expected: 'PERMISSION_DENIED' },
  { id: 8, description: 'Client creates equipment with foreign ownerId', expected: 'PERMISSION_DENIED' },
  { id: 9, description: 'Supplier modifies competitor product', expected: 'PERMISSION_DENIED' },
  { id: 10, description: 'Rider mutates fee on logistics_tasks', expected: 'PERMISSION_DENIED' },
  { id: 11, description: 'Oversized 2KB document ID path injection', expected: 'PERMISSION_DENIED' },
  { id: 12, description: 'Non-admin deletes immutable audit_logs entry', expected: 'PERMISSION_DENIED' }
];
