import { Body, Controller, Get, HttpCode, Inject, Module, Post, Req, Res } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { Actor } from '../common/actor.js';
import { AllowPartialSession, CurrentActor, Public } from '../common/decorators.js';
import { ENV, type Env } from '../common/env.js';
import { ChangePasswordDto, CodeDto, LoginDto, SetupDto } from './auth.dto.js';
import { AuthGuard, SESSION_COOKIE } from './auth.guard.js';
import { AuthService } from './auth.service.js';

// Many phones can share one address on a mobile network, so this limit is
// loose. Each account also locks after five wrong passwords.
const SIGN_IN_LIMIT = { default: { limit: 40, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(204)
  @Throttle(SIGN_IN_LIMIT)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.setCookie(res, await this.auth.login(dto.identifier, dto.password, requestInfo(req)));
  }

  @Get('me')
  @AllowPartialSession()
  me(@CurrentActor() actor: Actor) {
    return this.auth.me(actor);
  }

  @Post('logout')
  @AllowPartialSession()
  @HttpCode(204)
  async logout(@CurrentActor() actor: Actor, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(actor);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @Post('two-factor/begin')
  @AllowPartialSession()
  @HttpCode(200)
  begin(@CurrentActor() actor: Actor) {
    return this.auth.beginTwoFactor(actor);
  }

  @Post('two-factor/code')
  @AllowPartialSession()
  @HttpCode(204)
  @Throttle(SIGN_IN_LIMIT)
  async code(
    @CurrentActor() actor: Actor,
    @Body() dto: CodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setCookie(res, await this.auth.submitCode(actor, dto.code, requestInfo(req)));
  }

  @Post('setup/check')
  @Public()
  @HttpCode(200)
  @Throttle(SIGN_IN_LIMIT)
  checkSetup(@Body('token') token: unknown) {
    return this.auth.checkSetupToken(String(token ?? ''));
  }

  @Post('setup')
  @Public()
  @HttpCode(204)
  @Throttle(SIGN_IN_LIMIT)
  async setup(@Body() dto: SetupDto, @Req() req: Request) {
    await this.auth.setPassword(dto.token, dto.password, req.ip ?? null);
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(@CurrentActor() actor: Actor, @Body() dto: ChangePasswordDto) {
    await this.auth.changePassword(actor, dto.currentPassword, dto.newPassword);
  }

  private setCookie(res: Response, token: string) {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.env.secureCookies,
      path: '/',
    });
  }
}

function requestInfo(req: Request) {
  return { ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null };
}

@Module({
  controllers: [AuthController],
  providers: [AuthService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}
