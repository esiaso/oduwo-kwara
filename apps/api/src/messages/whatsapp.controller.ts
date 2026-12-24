import { createHmac, timingSafeEqual } from 'node:crypto';
import { Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Post, Query, type RawBodyRequest, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { isUUID } from 'class-validator';
import { Public, Signed } from '../common/decorators.js';
import { ENV, type Env } from '../common/env.js';
import { MessagesService } from './messages.service.js';
import { whatsAppReason } from './senders.js';

interface WhatsAppReport {
  entry?: {
    changes?: {
      value?: { statuses?: { status: string; biz_opaque_callback_data?: string; errors?: { code?: number; title?: string }[] }[] };
    }[];
  }[];
}

/** WhatsApp's server calls these to say what became of each message. */
@ApiExcludeController()
@Controller('messages/whatsapp')
export class WhatsAppController {
  constructor(
    private readonly messages: MessagesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** WhatsApp asks this once, when the address is entered in its settings. */
  @Get()
  @Public()
  confirm(@Query('hub.verify_token') token: unknown, @Query('hub.challenge') challenge: unknown): string {
    const expected = this.settings().verifyToken;
    if (typeof token !== 'string' || !isSame(token, expected) || !/^\w{1,200}$/.test(String(challenge))) throw new ForbiddenException();
    return String(challenge);
  }

  @Post()
  @Signed()
  @HttpCode(200)
  async report(@Req() request: RawBodyRequest<Request>): Promise<void> {
    const signature = `sha256=${createHmac('sha256', this.settings().appSecret).update(request.rawBody ?? '').digest('hex')}`;
    if (!isSame(request.get('x-hub-signature-256') ?? '', signature)) throw new ForbiddenException();
    const report = request.body as WhatsAppReport;
    for (const { status, biz_opaque_callback_data: id, errors } of (report.entry ?? [])
      .flatMap((entry) => entry.changes ?? [])
      .flatMap((change) => change.value?.statuses ?? [])) {
      if (status !== 'failed' || !isUUID(id)) continue;
      await this.messages.whatsAppFailed(id!, whatsAppReason({ code: errors?.[0]?.code, message: errors?.[0]?.title }));
    }
  }

  private settings() {
    if (!this.env.whatsApp) throw new NotFoundException();
    return this.env.whatsApp;
  }
}

function isSame(given: string, expected: string): boolean {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}
