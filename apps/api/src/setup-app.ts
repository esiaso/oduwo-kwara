import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ErrorsFilter } from './common/errors.filter.js';

/** Shared by the server and the tests, so both behave the same. */
export function setupApp(app: NestExpressApplication) {
  app.setGlobalPrefix('api');
  // Only the web app on the same machine or private network sits in front of the API.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(helmet());
  app.use(compression());
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, stopAtFirstError: true }),
  );
  app.useGlobalFilters(new ErrorsFilter());
  app.enableShutdownHooks();
}
