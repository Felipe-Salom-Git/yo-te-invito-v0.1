/** Personal fields of a consumer profile (no libphonenumber here: safe for the web bundle). */
export const CONSUMER_PROFILE_FIELD_NAMES = ['firstName', 'lastName', 'phone', 'city', 'dateOfBirth'] as const;
export type ConsumerProfileFieldName = (typeof CONSUMER_PROFILE_FIELD_NAMES)[number];

/** "Ahora no" postpones the profile reminder for seven days (M3 approval, §7). */
export const PROFILE_REMINDER_SNOOZE_DAYS = 7;
