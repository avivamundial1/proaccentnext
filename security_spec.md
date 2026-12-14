# PROACCENT NEXT — Security Specification & Invariants

## 1. Data Invariants
1. **Strict RBAC & Anti-Escalation**: Users cannot self-assign `super_admin`, `admin_operativo`, `atencion_cliente`, `contabilidad`, or `recepcion_taller` roles during profile creation or update. Only the bootstrapped `super_admin` (`avivamundial1@gmail.com` verified) can elevate roles or modify `/platform_config`.
2. **PII Isolation**: User documents in `/users/{userId}` contain email/phone/documentId and are strictly readable only by the document owner or authorized internal PROACCENT staff. Public partner discovery uses `/public_directory/{partnerId}` with zero PII.
3. **External Technician Boundary**: External technicians (`tecnico`) cannot read or mutate `service_orders` with `modality == 'taller_cita'` or `modality == 'recogida'`. Those remain exclusively accessible to the client owner and internal PROACCENT staff (`admin_operativo`, `recepcion_taller`, `super_admin`, `atencion_cliente`).
4. **Immutable Ownership & Timestamps**: `createdAt`, `clientId`, `ownerId`, `buyerId`, and `supplierId` are immutable after creation, and `createdAt`/`updatedAt` must match `request.time`.
5. **Financial Integrity**: Only `super_admin` and `contabilidad` can mark ledger entries as `liquidado` or `reembolsado`. `atencion_cliente` cannot modify `/platform_config` or `/ledger_entries`.
6. **Terminal State Locking**: Completed/cancelled orders (`finalizado`, `entregado`, `rechazado`) cannot be reopened by non-admin roles.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Client attempts to create `/users/{uid}` with `role: "super_admin"`.
2. Client attempts to update own `/users/{uid}` to change `role` from `"cliente"` to `"tecnico"` or `"admin_operativo"`.
3. Client attempts `list` query on `/users` to scrape all emails and phones.
4. External Technician attempts `get` or `update` on a `service_orders` doc with `modality: "recogida"` or `"taller_cita"`.
5. Customer Support (`atencion_cliente`) attempts to update `/platform_config/default` commissions.
6. Client attempts to update `service_orders/{id}` with a ghost shadow field `isFreeOverride: true`.
7. Unverified email (`email_verified: false`) spoofing `avivamundial1@gmail.com` attempts admin write.
8. Client attempts to create `/equipment/{id}` with `ownerId` belonging to another user.
9. Supplier attempts to update another supplier's `/products/{id}`.
10. Rider (`motorizado`) attempts to modify `fee` on `/logistics_tasks/{id}` during status update.
11. Non-admin attempts to inject a 2KB oversized ID string in document path.
12. Technician attempts to delete an `/audit_logs/{id}` entry.
