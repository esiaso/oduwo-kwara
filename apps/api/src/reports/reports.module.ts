import { REPORT_KINDS, type ReportKind } from '@family/shared';
import { Controller, Get, Module, Param, ParseEnumPipe, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { ContributionsModule } from '../contributions/contributions.module.js';
import { SettingsService } from '../settings/settings.service.js';
import { WelfareModule } from '../welfare/welfare.module.js';
import { DashboardService } from './dashboard.service.js';
import { reportToExcel } from './excel.js';
import { fileName, reportToPdf } from './pdf.js';
import { ReportFileQuery, ReportQuery } from './reports.dto.js';
import { ReportsService } from './reports.service.js';

const KINDS = Object.fromEntries(REPORT_KINDS.map((kind) => [kind, kind]));
const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The service checks each report against the roles it is meant for. */
@ApiTags('reports')
@Controller()
@Roles('ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR')
export class ReportsController {
  constructor(
    private readonly dashboards: DashboardService,
    private readonly reports: ReportsService,
    private readonly settings: SettingsService,
  ) {}

  @Get('dashboard')
  dashboard(@CurrentActor() actor: Actor, @Query() query: ReportQuery) {
    return this.dashboards.view(actor, query);
  }

  @Get('reports/:kind')
  report(@CurrentActor() actor: Actor, @Param('kind', new ParseEnumPipe(KINDS)) kind: ReportKind, @Query() query: ReportQuery) {
    return this.reports.build(actor, kind, query);
  }

  @Get('reports/:kind/file')
  async file(
    @CurrentActor() actor: Actor,
    @Param('kind', new ParseEnumPipe(KINDS)) kind: ReportKind,
    @Query() { format, ...query }: ReportFileQuery,
    @Res() res: Response,
  ) {
    const report = await this.reports.build(actor, kind, query);
    const familyName = String((await this.settings.values())['family.name']);
    const content = await (format === 'pdf' ? reportToPdf(report, familyName) : reportToExcel(report, familyName));
    await this.reports.recordExport(actor, report, format);
    res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : EXCEL);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(report, format)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(content);
  }
}

@Module({
  imports: [ContributionsModule, WelfareModule],
  controllers: [ReportsController],
  providers: [DashboardService, ReportsService],
})
export class ReportsModule {}
