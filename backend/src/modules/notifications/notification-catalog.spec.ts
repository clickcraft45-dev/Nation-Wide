import { NOTIFICATION_CATALOG, isSwitchable } from './notification-catalog';
import { NOTIFICATION_TEMPLATES as T } from './templates';
import { MESSAGE_BODY_TEMPLATES } from './message-bodies';

describe('NOTIFICATION_CATALOG', () => {
  it('lists only real templates, each once, each with a message body', () => {
    const known = new Set<string>(Object.values(T));
    const listed = NOTIFICATION_CATALOG.map((e) => e.template);
    expect(listed.filter((t) => !known.has(t))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed.filter((t) => !MESSAGE_BODY_TEMPLATES.includes(t))).toEqual(
      [],
    );
  });

  it('never offers a switch for messages an admin sends on purpose', () => {
    expect(isSwitchable(T.INVOICE_READY)).toBe(false);
    expect(isSwitchable(T.RECEIPT_READY)).toBe(false);
    expect(isSwitchable(T.CUSTOM_TEXT)).toBe(false);
  });
});
