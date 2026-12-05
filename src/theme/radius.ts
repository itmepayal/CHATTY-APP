/** Shared corner geometry for the Chatty mobile design system. */
const GLOBAL_BORDER_RADIUS = 10;
const FULL_BORDER_RADIUS = 9999;

export const RADIUS = {
  global: GLOBAL_BORDER_RADIUS,
  none: 0,
  full: FULL_BORDER_RADIUS,
  // Compatibility aliases used by existing theme and UI components.
  sm: GLOBAL_BORDER_RADIUS,
  md: GLOBAL_BORDER_RADIUS,
  lg: GLOBAL_BORDER_RADIUS,
  xl: GLOBAL_BORDER_RADIUS,
  control: GLOBAL_BORDER_RADIUS,
  card: GLOBAL_BORDER_RADIUS,
  pill: FULL_BORDER_RADIUS,
  fab: FULL_BORDER_RADIUS,
  sheet: GLOBAL_BORDER_RADIUS,
} as const;

/** Legacy lowercase name, backed by the same shared token object. */
export const radius = RADIUS;
