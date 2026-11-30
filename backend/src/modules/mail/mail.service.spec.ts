import type { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';

function serviceWith(values: Record<string, string>): MailService {
  return new MailService({
    get: (key: string) => values[key],
  } as unknown as ConfigService);
}

describe('MailService attachments', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sends each attachment to the provider as base64, and none when there are none', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true } as Response);
    const service = serviceWith({ BREVO_API_KEY: 'key' });

    await service.send({
      to: 'a@example.com',
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
      attachments: [{ name: 'quote.pdf', content: Buffer.from('PDFDATA') }],
    });
    const withFile = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    ) as { attachment?: { name: string; content: string }[] };
    expect(withFile.attachment).toEqual([
      { name: 'quote.pdf', content: Buffer.from('PDFDATA').toString('base64') },
    ]);

    await service.send({
      to: 'a@example.com',
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    const without = JSON.parse(
      (fetchMock.mock.calls[1][1] as { body: string }).body,
    ) as { attachment?: unknown };
    expect(without.attachment).toBeUndefined();
  });
});
