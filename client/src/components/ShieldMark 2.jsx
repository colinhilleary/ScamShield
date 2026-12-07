/** The ScamShield mark: a shield with a check. Decorative, so screen readers skip it; it uses currentColor. */
export default function ShieldMark() {
  return (
    <svg viewBox="0 0 30 34" aria-hidden="true" focusable="false">
      <path d="M15 1.5 2.5 6v9.2c0 8 5.3 14.4 12.5 17.3 7.2-2.9 12.5-9.3 12.5-17.3V6L15 1.5Z" fill="currentColor" />
      <path d="m9.2 17.2 4 4 7.8-8.2" fill="none" stroke="var(--surface)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
