// The three user types from the project handout.
export const ROLES = {
  END_USER: 'end_user',
  DEVELOPER: 'developer',
  ADMINISTRATOR: 'administrator',
};

export const ROLE_LABELS = {
  [ROLES.END_USER]: 'End User',
  [ROLES.DEVELOPER]: 'Developer',
  [ROLES.ADMINISTRATOR]: 'Administrator',
};

export const isRole = (value) => Object.values(ROLES).includes(value);
