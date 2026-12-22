import { Global, Module } from '@nestjs/common';
import { CryptoService } from './crypto.service.js';
import { ENV, loadEnv } from './env.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: loadEnv }, PrismaService, CryptoService],
  exports: [ENV, PrismaService, CryptoService],
})
export class CommonModule {}
