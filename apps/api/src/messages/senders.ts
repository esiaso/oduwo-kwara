import type { MessageChannel } from '@family/shared';
import { Inject, Injectable } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { ENV, type Env } from '../common/env.js';

export interface OutgoingMessage {
  to: string;
  subject: string;
  text: string;
}

/** To use another SMS or email company, write one of these for it. */
export interface MessageSender {
  /** False until its details are in the .env file */
  readonly isConnected: boolean;
  /** Throws a SendError if the message was not accepted. */
  send(message: OutgoingMessage): Promise<void>;
}

export class SendError extends Error {
  constructor(
    message: string,
    /** False when trying again could not help, or could send the message twice */
    readonly mayRetry: boolean,
  ) {
    super(message);
  }
}

/** Any email account that offers SMTP. */
@Injectable()
export class EmailSender implements MessageSender {
  private readonly transport: Transporter | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transport = env.email ? createTransport({ url: env.email.smtpUrl, connectionTimeout: 15_000, socketTimeout: 30_000 }) : null;
  }

  get isConnected() {
    return this.transport !== null;
  }

  async send({ to, subject, text }: OutgoingMessage) {
    try {
      await this.transport!.sendMail({ from: this.env.email!.from, to, subject, text });
    } catch (error) {
      const { responseCode, code } = error as { responseCode?: number; code?: string };
      if (responseCode && responseCode >= 500) throw new SendError(`The email service refused it (${responseCode})`, false);
      throw new SendError(`The email service could not be used (${responseCode ?? code ?? 'unknown reason'})`, true);
    }
  }
}

interface AfricasTalkingReply {
  SMSMessageData?: { Message?: string; Recipients?: { statusCode: number; status: string }[] };
}

/** SMS through Africa's Talking, which covers every Kenyan network. */
@Injectable()
export class SmsSender implements MessageSender {
  constructor(@Inject(ENV) private readonly env: Env) {}

  get isConnected() {
    return this.env.sms !== null;
  }

  async send({ to, text }: OutgoingMessage) {
    const { url, username, apiKey, senderId } = this.env.sms!;
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { apiKey, Accept: 'application/json' },
        body: new URLSearchParams({ username, to, message: text, ...(senderId && { from: senderId }) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      // After a timeout the message may already be on its way.
      if ((error as Error).name === 'TimeoutError') throw new SendError('The SMS service did not answer in time', false);
      throw new SendError('The SMS service could not be reached', true);
    }
    if (!response.ok) {
      throw new SendError(`The SMS service refused it (${response.status})`, response.status === 429 || response.status >= 500);
    }
    const reply = (await response.json().catch(() => ({}))) as AfricasTalkingReply;
    const recipient = reply.SMSMessageData?.Recipients?.[0];
    // 100 to 102 mean processed, sent and queued.
    if (!recipient) throw new SendError(`The SMS service did not accept it: ${reply.SMSMessageData?.Message ?? 'no reason given'}`, false);
    if (recipient.statusCode > 102) throw new SendError(`The SMS was not sent: ${recipient.status}`, recipient.statusCode >= 500);
  }
}

@Injectable()
export class Senders {
  constructor(
    private readonly sms: SmsSender,
    private readonly email: EmailSender,
  ) {}

  for(channel: MessageChannel): MessageSender {
    return channel === 'SMS' ? this.sms : this.email;
  }
}
