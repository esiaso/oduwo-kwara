import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { ENV, type Env } from './common/env.js';
import { MessagesService } from './messages/messages.service.js';
import { ChargesService } from './money/charges.service.js';
import { setupApp } from './setup-app.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
setupApp(app);

if (process.env.NODE_ENV !== 'production') {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('Family registry API').setVersion('1').addCookieAuth('family_session').build(),
  );
  SwaggerModule.setup('api/docs', app, document);
}

app.get(ChargesService).startTimer();
app.get(MessagesService).startTimer();

const env = app.get<Env>(ENV);
await app.listen(env.port, env.host);
console.log(`API running on port ${env.port}`);
