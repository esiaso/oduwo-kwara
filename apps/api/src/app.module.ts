import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BursariesModule } from './bursaries/bursaries.module.js';
import { CommonModule } from './common/common.module.js';
import { ContributionsModule } from './contributions/contributions.module.js';
import { DirectoryModule } from './directory/directory.module.js';
import { EducationModule } from './education/education.module.js';
import { EventsModule } from './events/events.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { FamilyModule } from './family/family.module.js';
import { HomeModule } from './home/home.module.js';
import { ImportsModule } from './imports/imports.module.js';
import { MarriagesModule } from './marriages/marriages.module.js';
import { MembershipsModule } from './memberships/memberships.module.js';
import { MessagesModule } from './messages/messages.module.js';
import { MoneyModule } from './money/money.module.js';
import { NoticesModule } from './notices/notices.module.js';
import { PeopleModule } from './people/people.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { TreeModule } from './tree/tree.module.js';
import { UsersModule } from './users/users.module.js';
import { WelfareModule } from './welfare/welfare.module.js';

@Module({
  imports: [
    CommonModule,
    ThrottlerModule.forRoot([{ limit: 600, ttl: 60_000 }]),
    AuditModule,
    SettingsModule,
    AuthModule,
    UsersModule,
    FamilyModule,
    MoneyModule,
    MembershipsModule,
    PeopleModule,
    MarriagesModule,
    ImportsModule,
    TreeModule,
    ContributionsModule,
    ExpensesModule,
    NoticesModule,
    EducationModule,
    BursariesModule,
    WelfareModule,
    DirectoryModule,
    MessagesModule,
    EventsModule,
    ReportsModule,
    HomeModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
