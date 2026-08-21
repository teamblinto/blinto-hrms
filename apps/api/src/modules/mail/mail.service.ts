import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Environment } from '../../config/environment';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

/**
 * Sends transactional email through Resend.
 *
 * When no API key is configured the message is logged instead of sent, and the method
 * still resolves. That keeps local development and the test suite working without a
 * network call or a shared secret, and it means a missing key can never be the reason an
 * administrator's action fails half-way through -- the invitation still exists and can be
 * resent once mail is configured.
 *
 * Resend's REST API is called directly rather than through its SDK: one POST with a JSON
 * body is the whole integration, and avoiding the dependency keeps the swap to another
 * provider a change to this file alone.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly apiKey: string | undefined;
  private readonly from: string;

  constructor(config: ConfigService<Environment, true>) {
    this.apiKey = config.get('RESEND_API_KEY', { infer: true });
    this.from = config.getOrThrow<string>('MAIL_FROM');
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  /** Resolves whether or not the message was actually delivered; never throws. */
  async send(email: OutgoingEmail): Promise<boolean> {
    if (!this.apiKey) {
      this.logger.warn(
        `RESEND_API_KEY is not set; email to ${email.to} was not sent. Subject: ${email.subject}`,
      );
      // Logged in full so a developer can follow the link without a mail provider.
      this.logger.debug(email.text);

      return false;
    }

    try {
      const response = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
      });

      if (!response.ok) {
        this.logger.error(
          `Resend rejected the message to ${email.to}: ${String(response.status)} ${await response.text()}`,
        );

        return false;
      }

      return true;
    } catch (error) {
      this.logger.error(`Could not reach Resend for ${email.to}`, error as Error);

      return false;
    }
  }
}
