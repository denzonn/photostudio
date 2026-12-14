const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The active event's id (`NEXT_PUBLIC_EVENT_ID`), or null when missing/malformed. */
export function getEventId() {
  const eventId = process.env.NEXT_PUBLIC_EVENT_ID;
  return eventId && UUID_PATTERN.test(eventId) ? eventId : null;
}
