/**
 * User role enum — RBAC
 * Rol de usuario — RBAC
 */

export const Role = {
  ADMIN: 'ADMIN',
  PRODUCER_OWNER: 'PRODUCER_OWNER',
  PRODUCER_STAFF: 'PRODUCER_STAFF',
  GASTRO_OWNER: 'GASTRO_OWNER',
  HOTEL_OWNER: 'HOTEL_OWNER',
  REFERRER: 'REFERRER',
  SCANNER: 'SCANNER',
  USER: 'USER',
  /** Internal Yo Te Invito marketing staff, provisioned by ADMIN / Personal interno de marketing, alta por ADMIN */
  MARKETING: 'MARKETING',
} as const;

export type Role = (typeof Role)[keyof typeof Role];
